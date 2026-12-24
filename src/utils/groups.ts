import { invoke } from "@tauri-apps/api/core";
import {
    useConfigStore,
    useGroupStore,
    useModalStore,
    useStore,
} from "../store";
import type { IGroup } from "../types/group";
import type { IProfile } from "../types/profile";
import type { ILaunchTarget } from "../types/state";
import { startProfile, stopClient } from "./clients";
import { resolveJoinTarget, resolveRejoinTarget } from "./join";
import { showConfirmationModal, showErrorModal } from "./modal";
import {
    noteGroupLaunch,
    registerGroupRelauncher,
    stopGroupTimer,
    updateGroupTimer,
} from "./relaunch";

/**
 * Reads groups from storage and updates the group store.
 * @returns True if successful, false otherwise
 */
export async function readGroups() {
    const groups = await invoke<IGroup[]>("read_groups").catch(
        (err) => new Error(err),
    );

    if (groups instanceof Error) {
        showConfirmationModal(
            "Failed to read groups",
            `${groups.message} Would you like to reset groups?`,
            () => {
                void writeGroups([]);
            },
        );
        return false;
    }

    useGroupStore.getState().setGroups(groups);
    return true;
}

/**
 * Writes groups to storage and updates the group store.
 * @param groups - The groups to write
 * @returns True if successful, false otherwise
 */
export async function writeGroups(groups: IGroup[]) {
    const written = await invoke<void>("write_groups", { groups }).catch(
        (err) => new Error(err),
    );

    if (written instanceof Error) {
        showErrorModal("Failed to write groups", written.message);
        return false;
    }

    useGroupStore.getState().setGroups(groups);
    return true;
}

/**
 * Creates or updates a group.
 * @param group - The group to save
 * @returns True if successful, false otherwise
 */
export async function saveGroup(group: IGroup) {
    const groups = useGroupStore.getState().groups;
    const exists = groups.some((g) => g.id === group.id);
    const saved = await writeGroups(
        exists
            ? groups.map((g) => (g.id === group.id ? group : g))
            : [...groups, group],
    );
    if (saved) updateGroupTimer(group);
    return saved;
}

/**
 * Deletes a group.
 * @param id - The ID of the group to delete
 * @returns True if successful, false otherwise
 */
export async function deleteGroup(id: string) {
    stopGroupTimer(id);
    return writeGroups(
        useGroupStore.getState().groups.filter((group) => group.id !== id),
    );
}

/** Resolves the client a group should launch with. */
function resolveGroupClient(group: IGroup, quiet = false) {
    const config = useConfigStore.getState().config;
    if (group.client) {
        if (!config.clients.some((client) => client.name === group.client)) {
            if (!quiet) {
                showErrorModal(
                    "Client not installed",
                    `'${group.client}' is not installed. Install it or pick another client in the group settings.`,
                );
            }
            return null;
        }
        return group.client;
    }

    const client = config.client ?? config.clients[0]?.name ?? null;
    if (!client) {
        if (!quiet) {
            showErrorModal(
                "No client installation found",
                "Please install a client from the settings tab (top right) before launching a group!",
            );
        }
        return null;
    }
    return client;
}

/** Group join target, or undefined when the group has no override. */
function groupJoinTarget(group: IGroup): ILaunchTarget | undefined {
    const target = resolveJoinTarget(group);
    if (
        target.placeId === null &&
        target.jobId === null &&
        target.privateServerLink === null
    ) {
        return undefined;
    }
    return target;
}

/** Group rejoin target, or undefined to reuse the join target. */
function groupRejoinTarget(group: IGroup): ILaunchTarget | undefined {
    if (!group.rejoin || group.rejoin.method === "same") return undefined;
    return resolveRejoinTarget(group);
}

/**
 * Launches every account in a group, serialized like normal launches.
 * A group with a place id overrides each member's own place/job for this
 * launch; without one, members use their own launch settings.
 * @param group - The group to launch
 */
export async function launchGroup(group: IGroup) {
    const store = useStore.getState();
    const profiles = group.profileIds
        .map((id) => store.profiles.find((profile) => profile.id === id))
        .filter((profile): profile is IProfile => profile !== undefined);

    if (profiles.length === 0) {
        showErrorModal(
            "Cannot launch group",
            "This group has no accounts. Edit the group to add some.",
        );
        return;
    }

    const client = resolveGroupClient(group);
    if (!client) return;

    const target = groupJoinTarget(group);
    const rejoinTarget = groupRejoinTarget(group);

    const modal = useModalStore.getState();
    const progressId = crypto.randomUUID();
    modal.add({
        id: progressId,
        title: `Launching ${group.name}`,
        text: `Launching ${profiles.length} account${profiles.length === 1 ? "" : "s"}.`,
        progress: 0,
        progressText: "Starting...",
        buttons: [],
    });

    const errors: string[] = [];
    for (let i = 0; i < profiles.length; i++) {
        const profile = profiles[i];
        const state = useStore
            .getState()
            .states.find((state) => state.profileId === profile.id);

        // Already running or still launching
        if (!state || state.connected || state.pid) continue;

        modal.update(progressId, {
            progress: Math.round((i / profiles.length) * 100),
            progressText: `Launching ${profile.name ?? profile.username} (${i + 1}/${profiles.length})`,
        });

        const launched = await startProfile(profile.id, client, target, {
            rejoinTarget,
        })
            .then(() => null)
            .catch((err) =>
                err instanceof Error ? err : new Error(String(err)),
            );
        if (launched) {
            errors.push(
                `${profile.name ?? profile.username}: ${launched.message}`,
            );
        }
    }

    modal.remove(progressId);

    if (errors.length > 0) {
        showErrorModal("Some accounts failed to launch", errors.join("\n"));
    }

    // Start (or restart) the group's force-relaunch timer.
    noteGroupLaunch(group);
}

const GROUP_RELAUNCH_DELAY_MS = 5_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Stops every running account in a group, then starts them all again.
 * Runs when the group's force-relaunch timer fires.
 * @param group - The group to relaunch
 * @param shouldContinue - False when the timer was stopped or replaced
 */
async function relaunchGroup(group: IGroup, shouldContinue: () => boolean) {
    const store = useStore.getState();
    const profiles = group.profileIds
        .map((id) => store.profiles.find((profile) => profile.id === id))
        .filter((profile): profile is IProfile => profile !== undefined);

    if (profiles.length === 0) return;

    const client = resolveGroupClient(group, true);
    if (!client) {
        console.error(
            `Group relaunch skipped for ${group.name}: client is unavailable.`,
        );
        return;
    }

    const target = groupJoinTarget(group);
    const rejoinTarget = groupRejoinTarget(group);
    // The timer is an automatic relaunch, so prefer the rejoin target and fall
    // back to each member's own rejoin settings when the group has none.
    const launchTarget = rejoinTarget ?? target;

    // Stop every running account before starting any of them again.
    for (const profile of profiles) {
        if (!shouldContinue()) return;
        const state = useStore
            .getState()
            .states.find((s) => s.profileId === profile.id);
        if (!state || state.pid === null) continue;
        await stopClient(state.pid).catch(() => {});
    }

    await sleep(GROUP_RELAUNCH_DELAY_MS);
    if (!shouldContinue()) return;

    for (const profile of profiles) {
        if (!shouldContinue()) return;
        const state = useStore
            .getState()
            .states.find((s) => s.profileId === profile.id);
        // A failed stop (or a manual launch) leaves the client running;
        // don't spawn a second instance for it.
        if (state?.pid) continue;

        await startProfile(profile.id, client, launchTarget, {
            rejoin: true,
            rejoinTarget,
        }).catch((err) => {
            const message = err instanceof Error ? err.message : String(err);
            console.error(
                `Group relaunch failed for ${profile.username}:`,
                message,
            );
        });
    }
}

registerGroupRelauncher(relaunchGroup);

/**
 * Stops every running account in a group.
 * @param group - The group to stop
 */
export async function stopGroup(group: IGroup) {
    // An explicit stop cancels the group's force-relaunch timer.
    stopGroupTimer(group.id);

    const errors: string[] = [];

    for (const profileId of group.profileIds) {
        const store = useStore.getState();
        const profile = store.profiles.find((p) => p.id === profileId);
        const name = profile?.name ?? profile?.username ?? profileId;
        const state = store.states.find(
            (state) => state.profileId === profileId,
        );
        if (!state || state.pid === null) continue;

        const stopped = await stopClient(state.pid)
            .then(() => null)
            .catch((err) =>
                err instanceof Error ? err : new Error(String(err)),
            );
        if (stopped) errors.push(`${name}: ${stopped.message}`);
    }

    if (errors.length > 0) {
        showErrorModal("Some accounts failed to stop", errors.join("\n"));
    }
}

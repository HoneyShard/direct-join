import { useEffect, useState } from "react";
import { useConfigStore, useModalStore, useStore } from "../store";
import type { IProfile } from "../types/profile";
import type { IState } from "../types/state";
import { startProfile, stopClient, updateProfile } from "../utils";
import {
    inferJoinMethod,
    inspectPrivateServerInput,
    looksLikePrivateServerLink,
} from "../utils/join";
import { showErrorModal } from "../utils/modal";

/** What the quick join field should show for the profile's current target. */
function quickJoinValue(profile: IProfile | null): string {
    if (!profile) return "";
    if (inferJoinMethod(profile) === "private" && profile.privateServerLink) {
        return profile.privateServerLink;
    }
    return profile.placeId?.toString() ?? "";
}

/**
 * Shared place-id editing and launch/stop behavior for a single profile.
 * Used by the account card and the compact view's bottom launch bar.
 */
export default function useProfileLaunch(
    profile: IProfile | null,
    state: IState | null,
) {
    const modal = useModalStore();
    const config = useConfigStore();

    const [placeId, setPlaceId] = useState(() => quickJoinValue(profile));

    // Keep the field in sync when the target is changed from the relaunch settings
    useEffect(() => {
        setPlaceId(quickJoinValue(profile));
    }, [profile]);

    /** Saves the quick join field. Accepts a place id or a private server link. */
    async function commitPlaceId() {
        if (!profile) return true;
        const text = placeId.trim();
        const info = inspectPrivateServerInput(text);

        // Full private-server links are handled here too; the profile is
        // switched to the private joiner so the link is actually used.
        if (text && looksLikePrivateServerLink(text)) {
            const nextPlaceId = info.placeId ?? profile.placeId ?? null;
            if (!info.isShareLink && !nextPlaceId) {
                showErrorModal(
                    "Invalid Private Server Link",
                    "This private server link has no Place ID. Add a Place ID first.",
                );
                return false;
            }
            await updateProfile({
                ...profile,
                placeId: nextPlaceId,
                privateServerLink: text,
                joinMethod: "private",
            });
            setPlaceId(text);
            return true;
        }

        if (text && !/^\d+$/.test(text)) {
            showErrorModal(
                "Invalid Place ID",
                "Enter a numeric Place ID or paste a full private server link.",
            );
            return false;
        }
        const next = text ? Number(text) : null;
        const wasPrivate = inferJoinMethod(profile) === "private";
        if (next !== (profile.placeId ?? null) || wasPrivate) {
            await updateProfile({
                ...profile,
                placeId: next,
                // A numeric/empty value replaces a private link, but job-id
                // targets keep their job as before.
                joinMethod: wasPrivate ? "place" : profile.joinMethod,
                privateServerLink: wasPrivate
                    ? null
                    : profile.privateServerLink,
            });
        }
        return true;
    }

    async function launch(client: string | null = config.config.client) {
        if (!profile || !state) return;

        // launching the instance
        if (!state.connected && state.pid) return;

        if (state.connected) {
            if (state.pid === null) {
                const id = crypto.randomUUID();
                modal.add({
                    id,
                    title: "Cannot stop client",
                    text: "PID is null, unable to stop the client.",
                    buttons: [
                        {
                            text: "Okay",
                            onClick: () => modal.remove(id),
                        },
                    ],
                });
                return;
            }

            const stopped = await stopClient(state.pid).catch(
                (err) => new Error(err),
            );
            if (stopped instanceof Error) {
                const id = crypto.randomUUID();
                modal.add({
                    id,
                    title: "Failed to stop client",
                    text: stopped.message,
                    buttons: [
                        {
                            text: "Okay",
                            onClick: () => modal.remove(id),
                        },
                    ],
                });
            } else {
                useStore.getState().updateState({
                    profileId: profile.id,
                    connected: false,
                    pid: null,
                    client: null,
                    port: null,
                });
            }
        } else {
            if (config.config.clients.length === 0) {
                const id = crypto.randomUUID();
                modal.add({
                    id,
                    title: "No client installation found",
                    text: "Please install a client from the settings tab (top right) before selecting one!",
                    buttons: [
                        {
                            text: "Okay",
                            onClick: () => modal.remove(id),
                        },
                    ],
                });
                return;
            } else if (!client) {
                const id = crypto.randomUUID();
                modal.add({
                    id,
                    title: "Client Selection",
                    text: "Please select a client to run!",
                    buttons: [
                        {
                            text: "Cancel",
                            onClick: () => modal.remove(id),
                        },
                        ...config.config.clients.map((client) => ({
                            text: client.name,
                            onClick: () =>
                                modal.remove(id) ?? launch(client.name),
                        })),
                    ],
                });
                return;
            }

            if (!(await commitPlaceId())) return;

            const started = await startProfile(profile.id, client).catch(
                (err: Error) => err,
            );
            if (started instanceof Error) {
                const id = crypto.randomUUID();
                modal.add({
                    id,
                    title: "Failed to launch client",
                    text: started.message,
                    buttons: [
                        {
                            text: "Okay",
                            onClick: () => modal.remove(id),
                        },
                    ],
                });
            }
        }
    }

    return { placeId, setPlaceId, commitPlaceId, launch };
}

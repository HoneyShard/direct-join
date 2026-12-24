import { invoke } from "@tauri-apps/api/core";
import { useGroupStore, useStore } from "../store";
import type { IGroup } from "../types/group";
import type { IProfile } from "../types/profile";
import { DEFAULT_AUTO_RELAUNCH } from "../types/profile";
import type { ILaunchTarget } from "../types/state";
import { showErrorModal } from "./modal";

const RELAUNCH_DELAY_MS = 5_000;
const WATCH_INTERVAL_MS = 15_000;
const PRESENCE_INTERVAL_MS = 30_000;
// How often to re-check the workspace flag file while relaunching is paused
const FLAG_POLL_MS = 2_000;
// Accounts without a running client are polled less often
const IDLE_PRESENCE_INTERVAL_MS = 120_000;
// Presence lags behind a fresh launch, don't judge a client before this
const PRESENCE_GRACE_MS = 2 * 60_000;
const OFFLINE_STRIKES = 3;
// Give up after this many failed relaunches in a row (banned, bad cookie, ...)
const MAX_ATTEMPTS = 3;
// A launch that survives this long counts as healthy and resets the attempts
const HEALTHY_MS = 5 * 60_000;

interface Watch {
    client: string;
    launchedAt: number;
    attempts: number;
    offlineStrikes: number;
    lastPresenceAt: number;
    busy: boolean;
    /** True while a relaunch is waiting for the workspace flag to clear. */
    waitingForFlag: boolean;
    /** Set when a group timer takes over this account's relaunch. */
    preempted: boolean;
    /** Group launch target, replayed on relaunch. Undefined uses profile settings. */
    target?: ILaunchTarget;
    /** Group rejoin target, replayed instead of target on relaunch. */
    rejoinTarget?: ILaunchTarget;
}

interface PresenceSample {
    value: number | null;
    at: number;
}

interface GroupWatch {
    startedAt: number;
    minutes: number;
    busy: boolean;
}

// Only profiles launched during this session are ever watched
const watched = new Map<string, Watch>();
const presenceSamples = new Map<string, PresenceSample>();
const presenceRequests = new Map<string, Promise<number | null>>();

// Group force-relaunch timers. These are session-only, like profile watches.
const groupWatches = new Map<string, GroupWatch>();
// Profiles currently being relaunched by a group timer. Per-account timers
// skip these so the group gets priority over their own timers.
const groupRelaunching = new Set<string>();
let groupRelauncher:
    | ((group: IGroup, shouldContinue: () => boolean) => Promise<void>)
    | null = null;
let groupQueue: Promise<unknown> = Promise.resolve();

/** Registers the group relaunch implementation (avoids an import cycle). */
export function registerGroupRelauncher(
    handler: (group: IGroup, shouldContinue: () => boolean) => Promise<void>,
) {
    groupRelauncher = handler;
}

/** Starts or resets a group's force-relaunch timer after a group launch. */
export function noteGroupLaunch(group: IGroup) {
    const minutes = group.forceRestartMinutes ?? 0;
    if (minutes <= 0) {
        groupWatches.delete(group.id);
        return;
    }
    groupWatches.set(group.id, {
        startedAt: Date.now(),
        minutes,
        busy: false,
    });
}

/** Stops a group's force-relaunch timer. */
export function stopGroupTimer(groupId: string) {
    groupWatches.delete(groupId);
}

/** Applies a changed interval to an already running group timer. */
export function updateGroupTimer(group: IGroup) {
    const watch = groupWatches.get(group.id);
    if (!watch) return;

    const minutes = group.forceRestartMinutes ?? 0;
    if (minutes <= 0) {
        groupWatches.delete(group.id);
        return;
    }
    if (watch.minutes !== minutes) {
        watch.minutes = minutes;
        watch.startedAt = Date.now();
    }
}

/** Start time of a group's force-relaunch timer, used by the countdown. */
export function getGroupTimerStartedAt(groupId: string): number | null {
    return groupWatches.get(groupId)?.startedAt ?? null;
}

/** Records a successful launch so the watchdog can replay it. */
export function noteLaunch(
    profileId: string,
    client: string,
    target?: ILaunchTarget,
    rejoinTarget?: ILaunchTarget,
) {
    const previous = watched.get(profileId);
    watched.set(profileId, {
        client,
        launchedAt: Date.now(),
        attempts: previous?.attempts ?? 0,
        offlineStrikes: 0,
        lastPresenceAt: Date.now(),
        busy: false,
        waitingForFlag: false,
        preempted: false,
        target,
        rejoinTarget,
    });
    // A launched client is at least online; refresh presence on the next tick
    presenceSamples.delete(profileId);
    useStore.getState().setPresence(profileId, 1);
}

/** Launch time of the currently watched client, used by the restart timer. */
export function getWatchStartedAt(profileId: string): number | null {
    return watched.get(profileId)?.launchedAt ?? null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fetchPresence(profile: IProfile): Promise<number | null> {
    const pending = presenceRequests.get(profile.id);
    if (pending) return pending;

    const request = invoke<number>("get_roblox_presence", {
        cookie: profile.cookie,
        userId: profile.userId,
    })
        .then((presence) => {
            presenceSamples.set(profile.id, {
                value: presence,
                at: Date.now(),
            });
            useStore.getState().setPresence(profile.id, presence);
            return presence;
        })
        .catch(() => {
            // Network/API errors say nothing about the account, keep the
            // previous value and retry after the normal interval
            presenceSamples.set(profile.id, { value: null, at: Date.now() });
            return null;
        })
        .finally(() => {
            presenceRequests.delete(profile.id);
        });

    presenceRequests.set(profile.id, request);
    return request;
}

async function samplePresence(
    profile: IProfile,
    maxAge: number,
): Promise<number | null> {
    const sample = presenceSamples.get(profile.id);
    if (sample && Date.now() - sample.at < maxAge) return sample.value;
    return fetchPresence(profile);
}

async function relaunchFlagged(profileId: string, client: string) {
    try {
        return await invoke<boolean>("workspace_flag_exists", {
            id: profileId,
            client,
        });
    } catch {
        // A missing environment or backend error must not block relaunching
        return false;
    }
}

/**
 * Waits while a script has the relaunch flag file in the instance workspace.
 * Returns false when the watch was replaced or removed in the meantime.
 */
async function waitForFlagClear(
    profileId: string,
    client: string,
    watch: Watch,
) {
    while (watched.get(profileId) === watch && !watch.preempted) {
        if (!(await relaunchFlagged(profileId, client))) break;
        await sleep(FLAG_POLL_MS);
    }
    return watched.get(profileId) === watch && !watch.preempted;
}

async function relaunch(profileId: string, reason: string) {
    const watch = watched.get(profileId);
    if (!watch || watch.busy || watch.waitingForFlag || watch.preempted) return;
    // A group timer has priority over this account's own relaunch.
    if (groupRelaunching.has(profileId)) return;
    watch.waitingForFlag = true;

    try {
        // A script can create the flag file in the instance workspace to hold
        // off auto relaunch until it is done and removes the file.
        if (!(await waitForFlagClear(profileId, watch.client, watch))) return;
        watch.waitingForFlag = false;
        if (watch.preempted || groupRelaunching.has(profileId)) return;

        if (watch.attempts >= MAX_ATTEMPTS) {
            watched.delete(profileId);
            const profile = useStore
                .getState()
                .profiles.find((p) => p.id === profileId);
            showErrorModal(
                "Auto relaunch stopped",
                `${profile?.name ?? profile?.username ?? profileId} failed to stay up after ${MAX_ATTEMPTS} relaunches (${reason}).`,
            );
            return;
        }
        watch.busy = true;
        watch.attempts += 1;

        const state = () =>
            useStore.getState().states.find((s) => s.profileId === profileId);

        // Force kill whatever is left (hung / offline client)
        const pid = state()?.pid;
        if (pid) await invoke("stop_client", { pid }).catch(() => {});
        await sleep(RELAUNCH_DELAY_MS);

        // The user may have removed or launched the profile in the meantime,
        // or a group timer may have taken over while we were waiting.
        if (
            watched.get(profileId) !== watch ||
            state()?.pid ||
            watch.preempted ||
            groupRelaunching.has(profileId)
        ) {
            return;
        }

        const { startProfile } = await import("./clients");
        // Undefined targets are resolved at relaunch time so edits made while
        // the client is running take effect on the next auto relaunch.
        await startProfile(
            profileId,
            watch.client,
            watch.rejoinTarget ?? watch.target,
            { rejoin: true, rejoinTarget: watch.rejoinTarget },
        );
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Auto relaunch failed for ${profileId}:`, message);
    } finally {
        const current = watched.get(profileId);
        if (current === watch) {
            current.busy = false;
            current.waitingForFlag = false;
        }
    }
}

/** Called when a client process exits. Relaunches after a crash if enabled. */
export function onClientClosed(profileId: string, exitCode: number) {
    const profile = useStore
        .getState()
        .profiles.find((p) => p.id === profileId);
    const watch = watched.get(profileId);
    if (!profile || !watch) return;

    // While a relaunch waits for the workspace flag, still let the user stop
    // the client; only the relaunch's own kill is ignored below.
    if (watch.waitingForFlag) {
        if (exitCode === 0 || exitCode === 9) watched.delete(profileId);
        return;
    }
    if (watch.busy) return;

    // 0 = closed by the user, 9 = killed by us (stop button / force restart)
    const crashed = exitCode !== 0 && exitCode !== 9;
    if (!crashed || !profile.autoRelaunch?.onCrash) {
        if (exitCode === 0 || exitCode === 9) watched.delete(profileId);
        return;
    }
    relaunch(profileId, `exit code ${exitCode}`);
}

let ticking = false;

async function runGroupRelaunch(group: IGroup, watch: GroupWatch) {
    const members = group.profileIds;
    // The timer was stopped or replaced (group launched again, edited, or
    // deleted) if this watch is no longer the group's current one.
    const shouldContinue = () => groupWatches.get(group.id) === watch;

    for (const profileId of members) {
        groupRelaunching.add(profileId);
        const memberWatch = watched.get(profileId);
        if (memberWatch) memberWatch.preempted = true;
    }

    try {
        if (groupRelauncher) await groupRelauncher(group, shouldContinue);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Group relaunch failed for ${group.name}:`, message);
    } finally {
        for (const profileId of members) {
            groupRelaunching.delete(profileId);
            const memberWatch = watched.get(profileId);
            if (memberWatch) memberWatch.preempted = false;
        }
        watch.busy = false;
        // Give the accounts a full interval of uptime after the relaunch.
        watch.startedAt = Date.now();
    }
}

/** Queues due group timers. Groups relaunch one at a time to avoid overlap. */
function processGroupTimers(now: number) {
    if (groupWatches.size === 0) return;

    const groups = useGroupStore.getState().groups;
    for (const [groupId, watch] of groupWatches) {
        if (watch.busy) continue;

        const group = groups.find((g) => g.id === groupId);
        const minutes = group?.forceRestartMinutes ?? 0;
        if (!group || minutes <= 0) {
            groupWatches.delete(groupId);
            continue;
        }
        if (watch.minutes !== minutes) {
            watch.minutes = minutes;
            watch.startedAt = now;
            continue;
        }
        if (now - watch.startedAt < minutes * 60_000) continue;

        watch.busy = true;
        groupQueue = groupQueue
            .then(() => runGroupRelaunch(group, watch))
            .catch(() => {});
    }
}

async function tick() {
    if (ticking) return;
    ticking = true;

    try {
        // Group timers run first: when both are due, the group stops the
        // account before its own timer gets a chance to relaunch it.
        processGroupTimers(Date.now());

        const { profiles, states } = useStore.getState();
        const now = Date.now();

        for (const profile of profiles) {
            if (groupRelaunching.has(profile.id)) continue;

            const state = states.find((s) => s.profileId === profile.id);

            // Keep the manager's status up to date even when the client is
            // running elsewhere. Idle accounts are polled less often.
            const presenceInterval = state?.connected
                ? PRESENCE_INTERVAL_MS
                : IDLE_PRESENCE_INTERVAL_MS;
            const sample = presenceSamples.get(profile.id);
            if (!sample || now - sample.at >= presenceInterval) {
                void samplePresence(profile, presenceInterval);
            }

            const watch = watched.get(profile.id);
            if (!watch || watch.busy || watch.waitingForFlag || !state?.pid) {
                continue;
            }

            const options = profile.autoRelaunch ?? DEFAULT_AUTO_RELAUNCH;

            if (now - watch.launchedAt > HEALTHY_MS) watch.attempts = 0;

            if (
                options.forceRestartMinutes > 0 &&
                now - watch.launchedAt >= options.forceRestartMinutes * 60_000
            ) {
                watch.attempts = 0;
                relaunch(profile.id, "scheduled restart");
                continue;
            }

            if (
                options.onOffline &&
                state.connected &&
                now - watch.launchedAt >= PRESENCE_GRACE_MS &&
                now - watch.lastPresenceAt >= PRESENCE_INTERVAL_MS
            ) {
                watch.lastPresenceAt = now;
                const presence = await samplePresence(
                    profile,
                    PRESENCE_INTERVAL_MS,
                );
                // Network/API errors say nothing about the client, ignore them
                if (presence === null) continue;

                watch.offlineStrikes =
                    presence === 0 ? watch.offlineStrikes + 1 : 0;
                if (watch.offlineStrikes >= OFFLINE_STRIKES) {
                    watch.offlineStrikes = 0;
                    relaunch(profile.id, "offline presence");
                }
            }
        }
    } finally {
        ticking = false;
    }
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Starts the background loop. Returns a function that stops it. */
export function startWatchdog() {
    if (!timer) {
        void tick();
        timer = setInterval(() => void tick(), WATCH_INTERVAL_MS);
    }
    return () => {
        if (timer) clearInterval(timer);
        timer = null;
    };
}

import { useEffect, useState } from "react";
import type { IGroup } from "../types/group";
import type { IProfile } from "../types/profile";
import type { IState } from "../types/state";
import { getGroupTimerStartedAt, getWatchStartedAt } from "../utils/relaunch";

export interface IForceRestartCountdown {
    remainingMs: number;
}

/**
 * Counts down to the next forced restart for a running profile.
 * Returns null when force restart is disabled or the profile is not running.
 */
export function useForceRestartCountdown(
    profile: IProfile | null,
    state: IState | null | undefined,
): IForceRestartCountdown | null {
    const minutes = profile?.autoRelaunch?.forceRestartMinutes ?? 0;
    const active = minutes > 0 && !!state?.pid;
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!active) return;
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [active]);

    if (!profile || !active) return null;

    const launchedAt = getWatchStartedAt(profile.id);
    if (launchedAt === null) return null;

    return { remainingMs: launchedAt + minutes * 60_000 - now };
}

/**
 * Counts down to the next force relaunch for a group whose timer is running.
 * Returns null when the group has no interval or has not been launched.
 */
export function useGroupForceRestartCountdown(
    group: IGroup | null,
): IForceRestartCountdown | null {
    const minutes = group?.forceRestartMinutes ?? 0;
    const groupId = group?.id;
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!groupId || minutes <= 0) return;
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [groupId, minutes]);

    if (!group || minutes <= 0) return null;

    const startedAt = getGroupTimerStartedAt(group.id);
    if (startedAt === null) return null;

    return { remainingMs: startedAt + minutes * 60_000 - now };
}

export function formatCountdown(ms: number): string {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const ss = seconds.toString().padStart(2, "0");

    if (hours > 0) {
        const mm = minutes.toString().padStart(2, "0");
        return `${hours}:${mm}:${ss}`;
    }
    return `${minutes}:${ss}`;
}

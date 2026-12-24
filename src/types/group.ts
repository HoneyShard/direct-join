import type { IRejoinSettings, JoinMethod } from "./join";

export interface IGroup {
    id: string;
    name: string;
    profileIds: string[];
    placeId?: number | null;
    jobId?: string | null;
    privateServerLink?: string | null;
    joinMethod?: JoinMethod | null;
    /** Rejoiner target for the group's force-relaunch timer. */
    rejoin?: IRejoinSettings | null;
    /** Client to launch with, null uses the active client */
    client?: string | null;
    /** Restart every account in the group every N minutes, 0 disables */
    forceRestartMinutes?: number;
}

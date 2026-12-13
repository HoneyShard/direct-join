export interface IGroup {
    id: string;
    name: string;
    profileIds: string[];
    placeId?: number | null;
    jobId?: string | null;
    /** Client to launch with, null uses the active client */
    client?: string | null;
    /** Restart every account in the group every N minutes, 0 disables */
    forceRestartMinutes?: number;
}

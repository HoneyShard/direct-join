/** How a launch target is resolved. */
export type JoinMethod = "place" | "job" | "private";

/** Rejoiner can also reuse whatever the joiner is configured with. */
export type RejoinMethod = JoinMethod | "same";

export interface IJoinSettings {
    method: JoinMethod;
    placeId: number | null;
    jobId: string | null;
    privateServerLink: string | null;
}

export interface IRejoinSettings {
    method: RejoinMethod;
    placeId: number | null;
    jobId: string | null;
    privateServerLink: string | null;
}

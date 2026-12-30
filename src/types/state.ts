export type ClientName =
    | "Vanilla"
    | "MacSploit"
    | "Opiumware"
    | `iOS ${string}`;

export interface IState {
    profileId: string;
    connected: boolean;
    pid: number | null;
    client: ClientName | null;
    port: number | null;
}

export interface ICloseState {
    profileId: string;
    pid: number;
    exitCode: number;
}

/** Overrides the profile's own join settings when launching (used by groups). */
export interface ILaunchTarget {
    placeId: number | null;
    jobId: string | null;
    privateServerLink: string | null;
}

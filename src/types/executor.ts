export type ExecutorClient = "MacSploit" | "Opiumware";

export interface IExecutorTarget {
    port: number;
    client: ExecutorClient;
    profileId: string;
    profileName: string;
}

export interface IExecutionResult {
    client: ExecutorClient;
    port: number;
    bytes: number;
}

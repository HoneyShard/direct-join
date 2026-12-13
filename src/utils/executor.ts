import { invoke } from "@tauri-apps/api/core";
import type { ExecutorClient, IExecutionResult } from "../types/executor";

export function isExecutorClient(client: string): client is ExecutorClient {
    return client === "MacSploit" || client === "Opiumware";
}

export function executeScript(
    client: ExecutorClient,
    port: number,
    script: string,
) {
    return invoke<IExecutionResult>("executor_execute", {
        client,
        port,
        script,
    });
}

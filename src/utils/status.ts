import type { STATUS_COLORS } from "../constants/ui";
import type { IState } from "../types/state";

export type AccountStatusKey =
    | "offline"
    | "online"
    | "ingame"
    | "studio"
    | "launching";

export interface IAccountStatus {
    key: AccountStatusKey;
    label: string;
    color: keyof typeof STATUS_COLORS;
}

/**
 * Resolves the manager label from the local client state and the account's
 * Roblox presence (0 = offline, 1 = online, 2 = in game, 3 = in studio).
 */
export function getAccountStatus(
    state: IState | null | undefined,
    presence: number | undefined,
): IAccountStatus {
    if (state?.pid && !state.connected) {
        return { key: "launching", label: "Launching", color: "orange" };
    }

    switch (presence) {
        case 1:
            return { key: "online", label: "Online", color: "green" };
        case 2:
            return { key: "ingame", label: "In Game", color: "orange" };
        case 3:
            return { key: "studio", label: "In Studio", color: "orange" };
        default:
            // A connected client is at least online while its first presence
            // sample is still pending.
            if (state?.connected) {
                return { key: "online", label: "Online", color: "green" };
            }
            return { key: "offline", label: "Offline", color: "gray" };
    }
}

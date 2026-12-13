import { useEffect, useState } from "react";
import { useConfigStore, useModalStore, useStore } from "../store";
import type { IProfile } from "../types/profile";
import type { IState } from "../types/state";
import { startProfile, stopClient, updateProfile } from "../utils";
import { showErrorModal } from "../utils/modal";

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

    const [placeId, setPlaceId] = useState(profile?.placeId?.toString() ?? "");

    // Keep the field in sync when the place id is changed from the relaunch settings
    useEffect(() => {
        setPlaceId(profile?.placeId?.toString() ?? "");
    }, [profile?.placeId]);

    /** Saves the place id field to the profile. Returns false if it is invalid. */
    async function commitPlaceId() {
        if (!profile) return true;
        const text = placeId.trim();
        if (text && !/^\d+$/.test(text)) {
            showErrorModal("Invalid Place ID", "Place ID must be a number.");
            return false;
        }
        const next = text ? Number(text) : null;
        if (next !== (profile.placeId ?? null)) {
            await updateProfile({ ...profile, placeId: next });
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

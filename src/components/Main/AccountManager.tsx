import { AnimatePresence } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { CLIENT_NAME_VANILLA, FILTERS } from "../../constants";
import {
    useConfigStore,
    useExecutorStore,
    useFilterStore,
    useModalStore,
    useStore,
} from "../../store";
import type { IProfile, IState } from "../../types";
import { launchClient, removeProfile, stopClient } from "../../utils";
import { noteLaunch } from "../../utils/relaunch";
import { openWorkspaceWindow } from "../../utils/workspace";
import { FileIcon, LaunchIcon, StopIcon } from "../icons";
import ExecutorIcon from "../icons/ExecutorIcon";
import FunnelIcon from "../icons/FunnelIcon";
import MinusIcon from "../icons/MinusIcon";
import PlusIcon from "../icons/PlusIcon";
import ProfileModal from "../ProfileModal";
import ManagerButton from "./ManagerButton";

interface Props {
    children?: React.ReactNode;
}

export default function AccountManager(_props: Props) {
    const store = useStore();
    const modal = useModalStore();
    const config = useConfigStore();
    const filter = useFilterStore();
    const executor = useExecutorStore();
    const [profileModal, setProfileModal] = useState<React.ReactNode | null>(
        null,
    );
    const [labelsCollapsed, setLabelsCollapsed] = useState(false);
    const barRef = useRef<HTMLDivElement>(null);
    const measureRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const bar = barRef.current;
        const measure = measureRef.current;
        if (!bar || !measure) return;

        const update = () => {
            setLabelsCollapsed(
                bar.clientWidth < measure.getBoundingClientRect().width,
            );
        };

        update();
        const observer = new ResizeObserver(update);
        observer.observe(bar);
        observer.observe(measure);
        return () => observer.disconnect();
    }, []);

    function onCreate() {
        const destruct = () => setProfileModal(null);
        setProfileModal(<ProfileModal destruct={destruct} />);
    }

    function onRemove() {
        if (store.selectedIndex === null) return;

        const profile = store.profiles[store.selectedIndex];
        const id = crypto.randomUUID();
        modal.add({
            id,
            title: "Remove Profile",
            text: `Are you sure you want to delete '${profile.name ?? `Profile: ${profile.id}`}'?`,
            buttons: [
                {
                    text: "No",
                    onClick: () => modal.remove(id),
                },
                {
                    text: "Yes",
                    onClick: () =>
                        modal.remove(id) ?? removeProfile(profile.id),
                },
            ],
        });
    }

    async function onLaunch(
        client: string | null = config.config.client,
        profile: IProfile | null = null,
    ) {
        if (!client) {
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
            }

            if (config.config.client) {
                client = config.config.client;
            } else {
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
                        ...config.config.clients.map((c) => ({
                            text: c.name,
                            onClick: () =>
                                modal.remove(id) ?? onLaunch(c.name, profile),
                        })),
                    ],
                });
                return;
            }
        }

        // launch all
        if (!profile) {
            for (const profile of store.profiles) {
                await onLaunch(client, profile);
            }
            return;
        }

        const state =
            store.states.find((s) => s.profileId === profile.id) ?? null;
        if (!state) return;

        // launching the instance or already launched
        if (state.connected || state.pid) return;

        const launched = await launchClient(
            client,
            profile.id,
            profile.cookie,
        ).catch((err: Error) => err);
        if (launched instanceof Error) {
            const id = crypto.randomUUID();
            modal.add({
                id,
                title: "Failed to launch client",
                text: launched.message,
                buttons: [
                    {
                        text: "Okay",
                        onClick: () => modal.remove(id),
                    },
                ],
            });
            return;
        }

        if (client === CLIENT_NAME_VANILLA) {
            (launched as IState).connected = true;
            (launched as IState).client = CLIENT_NAME_VANILLA;
        }
        store.updateState(launched);
        noteLaunch(profile.id, client);
    }

    async function onStop(profile: IProfile | null = null) {
        // stop all
        if (!profile) {
            for (const profile of store.profiles) {
                await onStop(profile);
            }
            return;
        }

        const state =
            store.states.find((s) => s.profileId === profile.id) ?? null;
        if (!state || state.pid === null) return;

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
            return;
        }

        // The client_close event normally does this, but update immediately so
        // the button cannot stay stuck if the event is missed.
        store.updateState({
            profileId: profile.id,
            connected: false,
            pid: null,
            client: null,
            port: null,
        });
    }

    function onFilter() {
        filter.setFilter((filter.filter + 1) % filter.filterCount);
    }

    const style: React.CSSProperties = {
        position: "relative",
        display: "flex",
        marginBottom: 6,
        flexShrink: 0,
        alignItems: "flex-start",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 8,
    };

    const containerStyle: React.CSSProperties = {
        display: "flex",
        flexShrink: 0,
        gap: 4,
    };

    // Measure the labeled buttons offscreen so the visible bar can collapse
    // to icons exactly when the text would no longer fit.
    const measureWrapperStyle: React.CSSProperties = {
        position: "absolute",
        top: 0,
        left: 0,
        width: 1,
        height: 1,
        overflow: "hidden",
        visibility: "hidden",
        pointerEvents: "none",
    };

    const measureStyle: React.CSSProperties = {
        display: "flex",
        gap: 8,
        width: "max-content",
    };

    const launchLabel = store.selectedIndex === null ? "Launch All" : "Launch";
    const stopLabel = store.selectedIndex === null ? "Stop All" : "Stop";
    const filterLabel = FILTERS[filter.filter];

    function renderButtonGroups(showLabels: boolean) {
        return (
            <>
                <div style={containerStyle}>
                    <ManagerButton icon={<PlusIcon />} onClick={onCreate} />
                    <ManagerButton
                        active={store.selectedIndex !== null}
                        icon={<MinusIcon />}
                        onClick={onRemove}
                    />
                    <ManagerButton
                        icon={<LaunchIcon />}
                        onClick={() =>
                            onLaunch(
                                null,
                                store.selectedIndex !== null
                                    ? store.profiles[store.selectedIndex]
                                    : null,
                            )
                        }
                    >
                        {showLabels ? launchLabel : null}
                    </ManagerButton>
                    <ManagerButton
                        icon={<StopIcon />}
                        onClick={() =>
                            onStop(
                                store.selectedIndex !== null
                                    ? store.profiles[store.selectedIndex]
                                    : null,
                            )
                        }
                    >
                        {showLabels ? stopLabel : null}
                    </ManagerButton>
                </div>
                <div style={containerStyle}>
                    <ManagerButton
                        active={executor.open}
                        icon={<ExecutorIcon />}
                        onClick={() => executor.setOpen(!executor.open)}
                    >
                        {showLabels ? "Executor" : null}
                    </ManagerButton>
                    <ManagerButton
                        icon={<FileIcon />}
                        onClick={() => openWorkspaceWindow()}
                    />
                    <ManagerButton icon={<FunnelIcon />} onClick={onFilter}>
                        {showLabels ? filterLabel : null}
                    </ManagerButton>
                </div>
            </>
        );
    }

    return (
        <>
            <AnimatePresence>{profileModal}</AnimatePresence>
            <div ref={barRef} style={style}>
                {renderButtonGroups(!labelsCollapsed)}
                <div aria-hidden style={measureWrapperStyle}>
                    <div ref={measureRef} style={measureStyle}>
                        {renderButtonGroups(true)}
                    </div>
                </div>
            </div>
        </>
    );
}

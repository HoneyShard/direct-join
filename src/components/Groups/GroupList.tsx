import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import {
    formatCountdown,
    useGroupForceRestartCountdown,
} from "../../hooks/useForceRestartCountdown";
import { useGroupStore, useStore } from "../../store";
import type { IGroup } from "../../types/group";
import { oklch } from "../../utils/colors";
import { launchGroup, stopGroup } from "../../utils/groups";
import { inferJoinMethod } from "../../utils/join";
import { scaledPx } from "../../utils/scale";
import { LaunchIcon, PlusIcon, StopIcon } from "../icons";
import ManagerButton from "../Main/ManagerButton";
import GroupModal from "./GroupModal";

export default function GroupList() {
    const groups = useGroupStore((state) => state.groups);
    const profiles = useStore((state) => state.profiles);
    const [open, setOpen] = useState(false);
    const [modal, setModal] = useState<React.ReactNode | null>(null);
    const [busy, setBusy] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [open]);

    if (groups.length === 0 && profiles.length === 0) return null;

    function create() {
        const destruct = () => setModal(null);
        setOpen(false);
        setModal(<GroupModal key="new" destruct={destruct} />);
    }

    function edit(group: IGroup) {
        const destruct = () => setModal(null);
        setOpen(false);
        setModal(
            <GroupModal key={group.id} group={group} destruct={destruct} />,
        );
    }

    async function launch(group: IGroup) {
        if (busy) return;
        setBusy(group.id);
        setOpen(false);
        try {
            await launchGroup(group);
        } finally {
            setBusy(null);
        }
    }

    async function stop(group: IGroup) {
        if (busy) return;
        setBusy(group.id);
        setOpen(false);
        try {
            await stopGroup(group);
        } finally {
            setBusy(null);
        }
    }

    const style: React.CSSProperties = {
        position: "relative",
        display: "flex",
        flexDirection: "column",
        flexShrink: 0,
        zIndex: open ? 30 : undefined,
    };

    const headerStyle: React.CSSProperties = {
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        minHeight: 26,
        zIndex: 3,
        cursor: "pointer",
    };

    const titleContainerStyle: React.CSSProperties = {
        display: "flex",
        alignItems: "center",
        gap: 6,
        minWidth: 0,
    };

    const titleStyle: React.CSSProperties = {
        color: oklch(0.7, 0, 0),
        fontFamily: "TASA Explorer",
        fontSize: scaledPx(12),
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: 0.5,
    };

    const countStyle: React.CSSProperties = {
        padding: "1px 6px",
        backgroundColor: oklch(0.28, 0, 0),
        border: "1px solid #FFFFFF20",
        borderRadius: 999,
        color: oklch(0.8, 0, 0),
        fontFamily: "TASA Explorer",
        fontSize: scaledPx(10),
        fontWeight: 700,
        lineHeight: 1.4,
    };

    const backdropStyle: React.CSSProperties = {
        position: "fixed",
        inset: 0,
        zIndex: 1,
        cursor: "default",
    };

    const panelStyle: React.CSSProperties = {
        position: "absolute",
        top: "calc(100% + 4px)",
        left: 0,
        right: 0,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        maxHeight: scaledPx(240),
        padding: 6,
        boxSizing: "border-box",
        overflowY: "auto",
        scrollbarWidth: "thin",
        scrollbarColor: "#FFFFFF40 transparent",
        backgroundColor: oklch(0.18, 0, 0),
        border: "1px solid #FFFFFF20",
        borderRadius: 12,
        boxShadow: "0 10px 30px #00000080",
        zIndex: 2,
    };

    const rowStyle: React.CSSProperties = {
        display: "flex",
        flexDirection: "column",
        gap: 8,
        flexShrink: 0,
        padding: "8px 10px",
        backgroundColor: oklch(0.22, 0, 0),
        border: "1px solid #FFFFFF20",
        borderRadius: 10,
    };

    const infoStyle: React.CSSProperties = {
        display: "flex",
        flexDirection: "column",
        gap: 2,
        minWidth: 0,
    };

    const nameStyle: React.CSSProperties = {
        color: oklch(0.9, 0, 0),
        fontFamily: "TASA Explorer",
        fontSize: scaledPx(14),
        fontWeight: 700,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
    };

    const detailStyle: React.CSSProperties = {
        color: oklch(0.65, 0, 0),
        fontFamily: "TASA Explorer",
        fontSize: scaledPx(11),
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
    };

    const actionsStyle: React.CSSProperties = {
        display: "flex",
        gap: 6,
    };

    const emptyStyle: React.CSSProperties = {
        padding: "12px 8px",
        color: oklch(0.7, 0, 0),
        fontFamily: "TASA Explorer",
        fontSize: scaledPx(12),
        lineHeight: 1.4,
        textAlign: "center",
    };

    return (
        <>
            <AnimatePresence>{modal}</AnimatePresence>
            <div style={style}>
                <div
                    style={headerStyle}
                    onClick={() => setOpen((value) => !value)}
                >
                    <div style={titleContainerStyle}>
                        <motion.svg
                            animate={{ rotate: open ? 180 : 0 }}
                            transition={{ duration: 0.15 }}
                            style={{
                                width: 12,
                                height: 12,
                                color: oklch(0.7, 0, 0),
                            }}
                            xmlns="http://www.w3.org/2000/svg"
                            fill="none"
                            viewBox="0 0 24 24"
                            strokeWidth={2.5}
                            stroke="currentColor"
                            role="img"
                            aria-label="Toggle groups"
                        >
                            <title>Toggle groups</title>
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="m19.5 8.25-7.5 7.5-7.5-7.5"
                            />
                        </motion.svg>
                        <span style={titleStyle}>Groups</span>
                        {groups.length > 0 && (
                            <span style={countStyle}>{groups.length}</span>
                        )}
                    </div>
                    <div onClick={(event) => event.stopPropagation()}>
                        <ManagerButton icon={<PlusIcon />} onClick={create}>
                            New Group
                        </ManagerButton>
                    </div>
                </div>
                <AnimatePresence>
                    {open && (
                        <>
                            <div
                                style={backdropStyle}
                                onClick={() => setOpen(false)}
                            />
                            <motion.div
                                initial={{ opacity: 0, y: -4 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.15 }}
                                style={panelStyle}
                            >
                                {groups.length === 0 ? (
                                    <span style={emptyStyle}>
                                        No groups yet. Create one to quick
                                        launch multiple accounts together.
                                    </span>
                                ) : (
                                    groups.map((group) => {
                                        const memberCount =
                                            group.profileIds.filter((id) =>
                                                profiles.some(
                                                    (profile) =>
                                                        profile.id === id,
                                                ),
                                            ).length;
                                        const joinMethod =
                                            inferJoinMethod(group);
                                        const targetLabel =
                                            joinMethod === "private"
                                                ? "Private server"
                                                : group.placeId
                                                  ? `Place ${group.placeId}${joinMethod === "job" ? " (job)" : ""}`
                                                  : null;
                                        const details = [
                                            `${memberCount} account${memberCount === 1 ? "" : "s"}`,
                                            targetLabel,
                                            group.client,
                                            group.forceRestartMinutes
                                                ? `Relaunch ${group.forceRestartMinutes}m`
                                                : null,
                                        ]
                                            .filter(Boolean)
                                            .join(" · ");

                                        return (
                                            <div
                                                key={group.id}
                                                style={rowStyle}
                                            >
                                                <div style={infoStyle}>
                                                    <span style={nameStyle}>
                                                        {group.name ||
                                                            "Unnamed Group"}
                                                    </span>
                                                    <span style={detailStyle}>
                                                        {busy === group.id
                                                            ? "Working..."
                                                            : details}
                                                    </span>
                                                    <GroupRelaunchTimer
                                                        group={group}
                                                    />
                                                </div>
                                                <div style={actionsStyle}>
                                                    <GroupAction
                                                        icon={
                                                            <LaunchIcon
                                                                size={12}
                                                                color="oklch(0.75 0.18 150)"
                                                            />
                                                        }
                                                        disabled={busy !== null}
                                                        onClick={() =>
                                                            launch(group)
                                                        }
                                                    >
                                                        Launch
                                                    </GroupAction>
                                                    <GroupAction
                                                        icon={
                                                            <StopIcon
                                                                size={12}
                                                                color="oklch(0.75 0.18 30)"
                                                            />
                                                        }
                                                        disabled={busy !== null}
                                                        onClick={() =>
                                                            stop(group)
                                                        }
                                                    >
                                                        Stop
                                                    </GroupAction>
                                                    <GroupAction
                                                        disabled={busy !== null}
                                                        onClick={() =>
                                                            edit(group)
                                                        }
                                                    >
                                                        Edit
                                                    </GroupAction>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </motion.div>
                        </>
                    )}
                </AnimatePresence>
            </div>
        </>
    );
}

function GroupRelaunchTimer({ group }: { group: IGroup }) {
    const countdown = useGroupForceRestartCountdown(group);
    if (!countdown) return null;

    const style: React.CSSProperties = {
        color: oklch(0.8, 0.14, 60),
        fontFamily: "TASA Explorer",
        fontSize: scaledPx(10),
        fontWeight: 500,
        lineHeight: 1.2,
        whiteSpace: "nowrap",
    };

    return (
        <span style={style} title="Time until the group is force relaunched">
            {countdown.remainingMs > 0
                ? `Relaunch in ${formatCountdown(countdown.remainingMs)}`
                : "Relaunching…"}
        </span>
    );
}

interface GroupActionProps {
    icon?: React.ReactNode;
    disabled?: boolean;
    onClick: () => void;
    children: React.ReactNode;
}

function GroupAction({ icon, disabled, onClick, children }: GroupActionProps) {
    const style: React.CSSProperties = {
        display: "flex",
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        height: 26,
        padding: "0 6px",
        backgroundColor: oklch(0.27, 0, 0),
        border: "1px solid #FFFFFF20",
        borderRadius: 8,
        color: oklch(0.9, 0, 0),
        fontFamily: "TASA Explorer",
        fontSize: 12,
        fontWeight: 700,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.5 : 1,
    };

    return (
        <motion.button
            type="button"
            style={style}
            disabled={disabled}
            onClick={onClick}
            whileTap={{ scale: disabled ? 1 : 0.96 }}
            transition={{ duration: 0.1 }}
        >
            {icon}
            <span>{children}</span>
        </motion.button>
    );
}

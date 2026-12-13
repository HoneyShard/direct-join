import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { UI_STYLES } from "../../constants/ui";
import {
    EXECUTOR_PANEL_MAX_WIDTH,
    EXECUTOR_PANEL_MIN_WIDTH,
    EXECUTOR_PANEL_WIDTH_KEY,
    useExecutorStore,
    useStore,
} from "../../store";
import type { ExecutorClient, IExecutorTarget } from "../../types/executor";
import { oklch } from "../../utils/colors";
import { executeScript, isExecutorClient } from "../../utils/executor";
import { loadScript, saveScript } from "../../utils/scriptStorage";
import ExecutorIcon from "../icons/ExecutorIcon";

const AceEditor = lazy(() => import("./AceEditor"));

const EXECUTOR_PANEL_MAX_FRACTION = 0.7;
// Keep the account sidebar and a narrow account list usable while the
// executor grows past half of the window.
const EXECUTOR_PANEL_RESERVED_WIDTH = 380;

function maximumPanelWidthFor(containerWidth: number) {
    return Math.max(
        EXECUTOR_PANEL_MIN_WIDTH,
        Math.min(
            EXECUTOR_PANEL_MAX_WIDTH,
            containerWidth * EXECUTOR_PANEL_MAX_FRACTION,
            containerWidth - EXECUTOR_PANEL_RESERVED_WIDTH,
        ),
    );
}

type StatusKind = "idle" | "busy" | "success" | "error";

interface Status {
    kind: StatusKind;
    text: string;
}

export default function ExecutorPanel() {
    const profiles = useStore((state) => state.profiles);
    const states = useStore((state) => state.states);
    const selectedPort = useExecutorStore((state) => state.selectedPort);
    const setSelectedPort = useExecutorStore((state) => state.setSelectedPort);
    const setOpen = useExecutorStore((state) => state.setOpen);
    const width = useExecutorStore((state) => state.width);
    const setWidth = useExecutorStore((state) => state.setWidth);
    const panelRef = useRef<HTMLElement>(null);

    const targets = useMemo<IExecutorTarget[]>(
        () =>
            states
                .flatMap((state) => {
                    if (
                        !state.connected ||
                        state.port === null ||
                        !state.client ||
                        !isExecutorClient(state.client)
                    ) {
                        return [];
                    }

                    const profile = profiles.find(
                        (candidate) => candidate.id === state.profileId,
                    );
                    const client: ExecutorClient = state.client;

                    return [
                        {
                            port: state.port,
                            client,
                            profileId: state.profileId,
                            profileName:
                                profile?.name ??
                                profile?.displayName ??
                                profile?.username ??
                                state.profileId,
                        },
                    ];
                })
                .sort((a, b) => a.port - b.port),
        [profiles, states],
    );

    const selectedTarget =
        targets.find((target) => target.port === selectedPort) ?? null;

    useEffect(() => {
        if (selectedPort !== null && selectedTarget) return;
        setSelectedPort(targets[0]?.port ?? null);
    }, [selectedPort, selectedTarget, setSelectedPort, targets]);

    useEffect(() => {
        const timeout = window.setTimeout(() => {
            try {
                localStorage.setItem(
                    EXECUTOR_PANEL_WIDTH_KEY,
                    String(Math.round(width)),
                );
            } catch {
                // A storage failure should not affect resizing.
            }
        }, 150);

        return () => window.clearTimeout(timeout);
    }, [width]);

    function maximumPanelWidth() {
        return maximumPanelWidthFor(
            panelRef.current?.parentElement?.clientWidth ?? window.innerWidth,
        );
    }

    useEffect(() => {
        const container = panelRef.current?.parentElement;
        if (!container) return;

        const clampWidth = () => {
            const maximum = maximumPanelWidthFor(container.clientWidth);
            if (useExecutorStore.getState().width > maximum) {
                setWidth(maximum);
            }
        };

        clampWidth();
        const observer = new ResizeObserver(clampWidth);
        observer.observe(container);
        return () => observer.disconnect();
    }, [setWidth]);

    function onResizePointerDown(event: React.PointerEvent<HTMLHRElement>) {
        if (event.button !== 0) return;

        event.preventDefault();
        const handle = event.currentTarget;
        const pointerId = event.pointerId;
        const startX = event.clientX;
        const startWidth =
            panelRef.current?.getBoundingClientRect().width ?? width;
        const previousCursor = document.body.style.cursor;
        const previousUserSelect = document.body.style.userSelect;
        const maximumWidth = maximumPanelWidth();

        handle.setPointerCapture(pointerId);
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";

        const onPointerMove = (moveEvent: PointerEvent) => {
            const nextWidth = startWidth + (startX - moveEvent.clientX);
            setWidth(
                Math.min(
                    maximumWidth,
                    Math.max(EXECUTOR_PANEL_MIN_WIDTH, nextWidth),
                ),
            );
        };
        const stopResizing = () => {
            handle.removeEventListener("pointermove", onPointerMove);
            handle.removeEventListener("pointerup", stopResizing);
            handle.removeEventListener("pointercancel", stopResizing);
            if (handle.hasPointerCapture(pointerId)) {
                handle.releasePointerCapture(pointerId);
            }
            document.body.style.cursor = previousCursor;
            document.body.style.userSelect = previousUserSelect;
        };

        handle.addEventListener("pointermove", onPointerMove);
        handle.addEventListener("pointerup", stopResizing);
        handle.addEventListener("pointercancel", stopResizing);
    }

    function onResizeKeyDown(event: React.KeyboardEvent<HTMLHRElement>) {
        if (event.key === "ArrowLeft") {
            event.preventDefault();
            setWidth(Math.min(maximumPanelWidth(), width + 24));
        } else if (event.key === "ArrowRight") {
            event.preventDefault();
            setWidth(width - 24);
        }
    }

    return (
        <aside
            ref={panelRef}
            style={{ ...panelStyle, width, flexBasis: width }}
        >
            <hr
                aria-label="Resize executor panel"
                aria-orientation="vertical"
                aria-valuemin={EXECUTOR_PANEL_MIN_WIDTH}
                aria-valuemax={EXECUTOR_PANEL_MAX_WIDTH}
                aria-valuenow={Math.round(width)}
                tabIndex={0}
                title="Drag to resize"
                onPointerDown={onResizePointerDown}
                onKeyDown={onResizeKeyDown}
                style={resizeHandleStyle}
                className="executor-resize-handle"
            />
            <header style={headerStyle}>
                <span style={titleStyle}>Executor</span>
                <button
                    type="button"
                    aria-label="Close executor"
                    onClick={() => setOpen(false)}
                    style={closeButtonStyle}
                >
                    ×
                </button>
            </header>

            <div style={portRowStyle}>
                <select
                    aria-label="Executor port"
                    value={selectedTarget?.port ?? ""}
                    disabled={targets.length === 0}
                    onChange={(event) =>
                        setSelectedPort(Number(event.target.value))
                    }
                    style={selectStyle}
                >
                    {targets.length === 0 ? (
                        <option value="">No connected ports</option>
                    ) : (
                        targets.map((target) => (
                            <option
                                key={`${target.client}:${target.port}`}
                                value={target.port}
                            >
                                {target.client} • {target.port} —{" "}
                                {target.profileName}
                            </option>
                        ))
                    )}
                </select>
                <span
                    title={selectedTarget ? "Connected" : "Offline"}
                    style={{
                        ...connectionDotStyle,
                        backgroundColor: selectedTarget
                            ? "#72d572"
                            : UI_STYLES.COLORS.RED,
                    }}
                />
            </div>

            {selectedTarget ? (
                <ExecutorEditor
                    key={`${selectedTarget.client}:${selectedTarget.port}`}
                    target={selectedTarget}
                />
            ) : (
                <div style={emptyStyle}>
                    Launch MacSploit or Opiumware to open an execution port.
                </div>
            )}
        </aside>
    );
}

function ExecutorEditor({ target }: { target: IExecutorTarget }) {
    const [script, setScript] = useState("");
    const [loaded, setLoaded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState<Status>({
        kind: "idle",
        text: "Ready",
    });
    const loadedRef = useRef(false);
    const scriptRef = useRef("");

    useEffect(() => {
        let cancelled = false;

        loadScript(target.port).then((stored) => {
            if (cancelled) return;
            scriptRef.current = stored;
            loadedRef.current = true;
            setScript(stored);
            setLoaded(true);
        });

        return () => {
            cancelled = true;
            if (loadedRef.current) {
                void saveScript(target.port, scriptRef.current);
            }
        };
    }, [target.port]);

    useEffect(() => {
        if (!loaded) return;

        const timeout = window.setTimeout(() => {
            void saveScript(target.port, script);
        }, 300);

        return () => window.clearTimeout(timeout);
    }, [loaded, script, target.port]);

    function updateScript(next: string) {
        scriptRef.current = next;
        setScript(next);
    }

    async function onExecute() {
        if (busy) return;
        if (!script.trim()) {
            setStatus({ kind: "error", text: "Write a script first" });
            return;
        }

        setBusy(true);
        setStatus({
            kind: "busy",
            text: `Sending to port ${target.port}...`,
        });
        void saveScript(target.port, scriptRef.current);

        try {
            const result = await executeScript(
                target.client,
                target.port,
                script,
            );
            setStatus({
                kind: "success",
                text: `Sent ${result.bytes.toLocaleString()} bytes to ${result.client} on port ${result.port}`,
            });
        } catch (error) {
            setStatus({
                kind: "error",
                text: typeof error === "string" ? error : String(error),
            });
        } finally {
            setBusy(false);
        }
    }

    const statusColor =
        status.kind === "error"
            ? UI_STYLES.COLORS.RED
            : status.kind === "success"
              ? "#72d572"
              : UI_STYLES.COLORS.TEXT_MEDIUM;

    return (
        <>
            <div style={toolbarStyle}>
                <span style={profileStyle} title={target.profileName}>
                    {target.profileName}
                </span>
                <div style={buttonGroupStyle}>
                    <button
                        type="button"
                        onClick={() => updateScript("")}
                        style={secondaryButtonStyle}
                    >
                        Clear
                    </button>
                    <button
                        type="button"
                        disabled={busy || !loaded}
                        onClick={() => void onExecute()}
                        style={{
                            ...primaryButtonStyle,
                            opacity: busy || !loaded ? 0.55 : 1,
                            cursor: busy || !loaded ? "default" : "pointer",
                        }}
                    >
                        <ExecutorIcon size={15} color="white" />
                        {busy ? "Sending..." : "Execute"}
                    </button>
                </div>
            </div>

            <Suspense
                fallback={
                    <div style={editorLoadingStyle}>Loading editor...</div>
                }
            >
                <AceEditor
                    value={script}
                    readOnly={!loaded}
                    onChange={updateScript}
                    onExecute={() => void onExecute()}
                />
            </Suspense>

            <footer style={footerStyle}>
                <span
                    style={{ ...statusTextStyle, color: statusColor }}
                    title={status.text}
                >
                    {status.text}
                </span>
                <span style={shortcutStyle}>⌘/Ctrl + Enter</span>
            </footer>
        </>
    );
}

const panelStyle: React.CSSProperties = {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    flex: "0 0 auto",
    minWidth: EXECUTOR_PANEL_MIN_WIDTH,
    maxWidth: `min(${EXECUTOR_PANEL_MAX_WIDTH}px, ${
        EXECUTOR_PANEL_MAX_FRACTION * 100
    }%, calc(100% - ${EXECUTOR_PANEL_RESERVED_WIDTH}px))`,
    minHeight: 0,
    overflow: "hidden",
    boxSizing: "border-box",
    backgroundColor: UI_STYLES.COLORS.BACKGROUND_MEDIUM,
    border: `1px solid ${UI_STYLES.COLORS.BORDER}`,
    borderRadius: 12,
};

const resizeHandleStyle: React.CSSProperties = {
    position: "absolute",
    zIndex: 5,
    top: 8,
    bottom: 8,
    left: 0,
    width: 8,
    margin: 0,
    padding: 0,
    border: 0,
    backgroundColor: "#FFFFFF06",
    cursor: "col-resize",
    touchAction: "none",
};

const headerStyle: React.CSSProperties = {
    display: "flex",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 38,
    paddingLeft: 12,
    paddingRight: 8,
    borderBottom: `1px solid ${UI_STYLES.COLORS.BORDER}`,
};

const titleStyle: React.CSSProperties = {
    color: UI_STYLES.COLORS.TEXT_BRIGHT,
    fontFamily: "TASA Explorer",
    fontSize: 15,
    fontWeight: 700,
};

const closeButtonStyle: React.CSSProperties = {
    width: 26,
    height: 26,
    padding: 0,
    backgroundColor: "transparent",
    color: UI_STYLES.COLORS.TEXT_MEDIUM,
    fontFamily: "TASA Explorer",
    fontSize: 22,
    lineHeight: 1,
    cursor: "pointer",
};

const portRowStyle: React.CSSProperties = {
    display: "flex",
    flexShrink: 0,
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderBottom: `1px solid ${UI_STYLES.COLORS.BORDER}`,
};

const selectStyle: React.CSSProperties = {
    flex: 1,
    minWidth: 0,
    height: 30,
    padding: "0 8px",
    border: `1px solid ${UI_STYLES.COLORS.BORDER}`,
    borderRadius: 8,
    outline: 0,
    backgroundColor: oklch(0.28, 0, 0),
    color: UI_STYLES.COLORS.TEXT_BRIGHT,
    fontFamily: "TASA Explorer",
    fontSize: 12,
    cursor: "pointer",
};

const connectionDotStyle: React.CSSProperties = {
    flexShrink: 0,
    width: 8,
    height: 8,
    borderRadius: "50%",
};

const toolbarStyle: React.CSSProperties = {
    display: "flex",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    padding: "8px 10px",
    borderBottom: `1px solid ${UI_STYLES.COLORS.BORDER}`,
};

const profileStyle: React.CSSProperties = {
    overflow: "hidden",
    color: UI_STYLES.COLORS.TEXT_MEDIUM,
    fontFamily: "TASA Explorer",
    fontSize: 12,
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
};

const buttonGroupStyle: React.CSSProperties = {
    display: "flex",
    flexShrink: 0,
    gap: 6,
};

const secondaryButtonStyle: React.CSSProperties = {
    height: 28,
    padding: "0 10px",
    border: `1px solid ${UI_STYLES.COLORS.BORDER}`,
    borderRadius: 8,
    backgroundColor: UI_STYLES.COLORS.BACKGROUND_MEDIUM,
    color: UI_STYLES.COLORS.TEXT_BRIGHT,
    fontFamily: "TASA Explorer",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer",
};

const primaryButtonStyle: React.CSSProperties = {
    ...secondaryButtonStyle,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    border: "1px solid #FFFFFF30",
    backgroundColor: "#3d7a4c",
    color: "white",
};

const footerStyle: React.CSSProperties = {
    display: "flex",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    minHeight: 28,
    padding: "0 10px",
    backgroundColor: oklch(0.22, 0, 0),
    borderTop: `1px solid ${UI_STYLES.COLORS.BORDER}`,
    fontFamily: "TASA Explorer",
    fontSize: 11,
};

const statusTextStyle: React.CSSProperties = {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
};

const shortcutStyle: React.CSSProperties = {
    flexShrink: 0,
    color: UI_STYLES.COLORS.TEXT_MEDIUM,
};

const emptyStyle: React.CSSProperties = {
    display: "flex",
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    color: UI_STYLES.COLORS.TEXT_MEDIUM,
    fontFamily: "TASA Explorer",
    fontSize: 13,
    lineHeight: 1.5,
    textAlign: "center",
};

const editorLoadingStyle: React.CSSProperties = {
    ...emptyStyle,
    backgroundColor: "#141414",
};

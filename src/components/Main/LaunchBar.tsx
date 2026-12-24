import { motion } from "motion/react";
import { STATUS_LAUNCH, STATUS_LAUNCHING, STATUS_STOP } from "../../constants";
import useProfileLaunch from "../../hooks/useProfileLaunch";
import type { IProfile } from "../../types/profile";
import type { IState } from "../../types/state";
import { oklch } from "../../utils/colors";
import { scaledPx } from "../../utils/scale";
import LaunchIcon from "../icons/LaunchIcon";
import LoadingIcon from "../icons/LoadingIcon";
import StopIcon from "../icons/StopIcon";
import SharedButton from "../Shared/Button";

interface Props {
    profile: IProfile | null;
    state: IState | null;
}

/**
 * Compact view launch controls. Overlays the bottom of the account list with
 * a blurred gradient fade so the list can scroll underneath it.
 */
export default function LaunchBar({ profile, state }: Props) {
    const { placeId, setPlaceId, commitPlaceId, launch } = useProfileLaunch(
        profile,
        state,
    );

    const connected = state?.connected ?? false;
    const launching = !connected && !!state?.pid;
    const disabled = !profile || !state;

    const launchColor = connected ? "red" : launching ? "darkgreen" : "green";
    const launchIcon = connected ? (
        <StopIcon size={24} color={"white"} />
    ) : launching ? (
        <LoadingIcon />
    ) : (
        <LaunchIcon size={24} color={"white"} />
    );
    const launchText = connected
        ? STATUS_STOP
        : launching
          ? STATUS_LAUNCHING
          : STATUS_LAUNCH;

    const wrapperStyle: React.CSSProperties = {
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 2,
        display: "flex",
        justifyContent: "center",
        padding: `${scaledPx(96)} ${scaledPx(10)} ${scaledPx(12)}`,
        background: `linear-gradient(to bottom, ${oklch(0.2, 0, 0, 0)} 0%, ${oklch(0.2, 0, 0, 0.08)} 20%, ${oklch(0.2, 0, 0, 0.35)} 45%, ${oklch(0.2, 0, 0, 0.75)} 70%, ${oklch(0.2, 0, 0, 0.96)} 100%)`,
        pointerEvents: "none",
    };

    const blurStyle: React.CSSProperties = {
        position: "absolute",
        inset: 0,
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        maskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.35) 35%, black 75%)",
        WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, rgba(0, 0, 0, 0.35) 35%, black 75%)",
        pointerEvents: "none",
    };

    const barStyle: React.CSSProperties = {
        position: "relative",
        zIndex: 1,
        display: "flex",
        alignItems: "stretch",
        gap: scaledPx(8),
        width: "100%",
        maxWidth: scaledPx(520),
        pointerEvents: "auto",
    };

    const placeIdStyle: React.CSSProperties = {
        flex: 1,
        minWidth: 0,
        height: 36,
        boxSizing: "border-box",
        padding: "6px 10px",
        backgroundColor: oklch(0.28, 0, 0, disabled ? 0.6 : 1),
        color: oklch(0.95, 0, 0),
        border: "1px solid #FFFFFF20",
        borderRadius: 8,
        outline: 0,
        fontFamily: "TASA Explorer",
        fontSize: scaledPx(12),
        textAlign: "center",
        opacity: disabled ? 0.6 : 1,
    };

    return (
        <motion.div
            style={wrapperStyle}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2 }}
        >
            <div style={blurStyle} />
            <motion.div
                style={barStyle}
                initial={{ y: 8 }}
                animate={{ y: 0 }}
                transition={{ duration: 0.2 }}
            >
                <input
                    style={placeIdStyle}
                    placeholder={
                        profile
                            ? "Place ID or private link"
                            : "Select an account to launch"
                    }
                    value={placeId}
                    disabled={disabled || !!state?.pid}
                    onChange={(e) => setPlaceId(e.target.value)}
                    onBlur={commitPlaceId}
                    onKeyDown={(e) => e.key === "Enter" && launch()}
                />
                <SharedButton
                    variant="main"
                    color={launchColor}
                    cursor={!disabled && (connected || !state?.pid)}
                    icon={launchIcon}
                    onClick={() => launch()}
                    style={{
                        width: 150,
                        flexShrink: 0,
                        opacity: disabled ? 0.5 : 1,
                    }}
                >
                    {launchText}
                </SharedButton>
            </motion.div>
        </motion.div>
    );
}

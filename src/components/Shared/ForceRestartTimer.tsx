import {
    formatCountdown,
    useForceRestartCountdown,
} from "../../hooks/useForceRestartCountdown";
import type { IProfile } from "../../types/profile";
import type { IState } from "../../types/state";
import { oklch } from "../../utils/colors";

interface Props {
    profile: IProfile | null;
    state: IState | null | undefined;
    label?: string;
}

export default function ForceRestartTimer({
    profile,
    state,
    label = "Restart in",
}: Props) {
    const countdown = useForceRestartCountdown(profile, state);

    if (!countdown) return null;

    const style: React.CSSProperties = {
        color: oklch(0.8, 0.14, 60),
        fontFamily: "TASA Explorer",
        fontSize: 10,
        fontWeight: 500,
        lineHeight: 1,
        whiteSpace: "nowrap",
    };

    return (
        <span style={style} title="Time until the next forced restart">
            {countdown.remainingMs > 0
                ? `${label} ${formatCountdown(countdown.remainingMs)}`
                : "Restarting…"}
        </span>
    );
}

import { oklch } from "../../utils/colors";
import { scaledPx } from "../../utils/scale";

interface Props {
    displayName: string;
    username: string;
    children?: React.ReactNode;
}

export default function BigUsername({ displayName, username }: Props) {
    const style: React.CSSProperties = {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "100%",
        minWidth: 0,
    };

    const displayNameStyle: React.CSSProperties = {
        display: "block",
        width: "100%",
        color: oklch(0.9, 0, 0),
        fontFamily: "TASA Explorer",
        fontSize: scaledPx(16),
        fontWeight: 700,
        lineHeight: 1.2,
        textAlign: "center",
        overflowWrap: "anywhere",
    };

    const usernameStyle: React.CSSProperties = {
        display: "block",
        width: "100%",
        color: oklch(0.9, 0, 0),
        fontFamily: "TASA Explorer",
        fontSize: scaledPx(12),
        fontWeight: 500,
        lineHeight: 1.2,
        textAlign: "center",
        overflowWrap: "anywhere",
    };

    return (
        <div style={style}>
            <span style={displayNameStyle}>{displayName}</span>
            <span style={usernameStyle}>@{username}</span>
        </div>
    );
}

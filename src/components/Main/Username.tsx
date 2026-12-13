import { oklch } from "../../utils/colors";

interface Props {
    displayName: string;
    username: string;
    children?: React.ReactNode;
}

export default function Username({ displayName, username }: Props) {
    const style: React.CSSProperties = {
        display: "block",
        width: "100%",
        color: oklch(0.9, 0, 0),
        fontFamily: "TASA Explorer",
        fontSize: 16,
        fontWeight: 700,
        lineHeight: 1.2,
        textAlign: "center",
        overflow: "hidden",
        whiteSpace: "nowrap",
        textOverflow: "ellipsis",
    };

    return (
        <span style={style}>
            {displayName} (@{username})
        </span>
    );
}

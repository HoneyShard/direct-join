import { oklch } from "../../utils/colors";

interface Props {
    children?: React.ReactNode;
}

export default function ProfileName({ children }: Props) {
    const style: React.CSSProperties = {
        display: "block",
        width: "100%",
        color: oklch(0.6, 0, 0),
        fontFamily: "TASA Explorer",
        fontSize: 9,
        fontWeight: 500,
        lineHeight: 1.2,
        textAlign: "center",
        overflow: "hidden",
        whiteSpace: "nowrap",
        textOverflow: "ellipsis",
    };

    return <span style={style}>{children}</span>;
}

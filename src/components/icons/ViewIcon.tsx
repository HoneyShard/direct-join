import { oklch } from "../../utils/colors";

interface Props {
    children?: React.ReactNode;
}

export default function ViewIcon(_props: Props) {
    const style: React.CSSProperties = {
        width: 20,
        height: 20,
        color: oklch(0.9, 0, 0),
    };

    return (
        <svg
            style={style}
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            role="img"
            aria-label="View Icon"
        >
            <title>View Icon</title>
            <rect x="3" y="4" width="6" height="16" rx="1.5" />
            <rect x="11" y="4" width="10" height="7" rx="1.5" />
            <rect x="11" y="13" width="10" height="7" rx="1.5" />
        </svg>
    );
}

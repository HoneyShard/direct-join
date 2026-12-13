import { oklch } from "../../utils/colors";

interface Props {
    children?: React.ReactNode;
    size?: number;
    color?: React.CSSProperties["color"];
}

export default function ExecutorIcon(props: Props) {
    const style: React.CSSProperties = {
        width: props.size ?? 20,
        height: props.size ?? 20,
        color: props.color ?? oklch(0.9, 0, 0),
    };

    return (
        <svg
            style={style}
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            role="img"
            aria-label="Executor Icon"
        >
            <title>Executor Icon</title>
            <path
                d="m4.5 5.5 6.5 6.5-6.5 6.5"
                stroke="currentColor"
                strokeWidth={2.25}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <circle cx="16.5" cy="16.5" r="2" fill="currentColor" />
        </svg>
    );
}

/** Returns a CSS length that follows the window's dynamic UI scale. */
export function scaledPx(value: number): string {
    return `calc(${value}px * var(--ui-scale, 1))`;
}
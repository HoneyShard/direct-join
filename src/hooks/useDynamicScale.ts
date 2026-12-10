import { useEffect } from "react";

const MIN_SCALE = 0.75;
const MAX_SCALE = 2;

/**
 * Publishes a scale factor based on the window's size relative to the design
 * size. Components use it for scalable content while fixed UI stays in pixels.
 */
export default function useDynamicScale(
    designWidth: number,
    designHeight: number,
) {
    useEffect(() => {
        const updateScale = () => {
            const scale = Math.min(
                MAX_SCALE,
                Math.max(
                    MIN_SCALE,
                    Math.min(
                        window.innerWidth / designWidth,
                        window.innerHeight / designHeight,
                    ),
                ),
            );

            document.documentElement.style.setProperty(
                "--ui-scale",
                scale.toFixed(4),
            );
        };

        updateScale();
        window.addEventListener("resize", updateScale);

        return () => window.removeEventListener("resize", updateScale);
    }, [designHeight, designWidth]);
}
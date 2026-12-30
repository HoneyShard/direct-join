import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";

const MIN_SCALE = 0.75;
const MAX_SCALE = 2;

/**
 * Scales the UI with the window's size relative to the design size.
 * Larger windows zoom the whole webview, so text, buttons and icons grow
 * together. Smaller ones only shrink the content sized with scaledPx, fixed
 * controls stay usable.
 */
export default function useDynamicScale(
    designWidth: number,
    designHeight: number,
) {
    useEffect(() => {
        const window = getCurrentWindow();
        let disposed = false;
        let running = false;
        let pending = false;
        let currentZoom: number | null = null;

        // The native size, unlike innerWidth it does not depend on the zoom
        async function applyScale() {
            const [size, factor] = await Promise.all([
                window.innerSize(),
                window.scaleFactor(),
            ]);
            if (disposed || size.width === 0 || size.height === 0) return;

            const fit = Math.min(
                size.width / factor / designWidth,
                size.height / factor / designHeight,
            );
            document.documentElement.style.setProperty(
                "--ui-scale",
                Math.min(1, Math.max(MIN_SCALE, fit)).toFixed(4),
            );

            const zoom =
                Math.round(Math.min(MAX_SCALE, Math.max(1, fit)) * 100) / 100;
            if (zoom === currentZoom) return;
            await getCurrentWebview().setZoom(zoom);
            currentZoom = zoom;
        }

        // Resizing fires faster than the zoom applies, only the last size matters
        async function updateScale() {
            pending = true;
            if (running) return;
            running = true;
            while (pending && !disposed) {
                pending = false;
                await applyScale().catch((err) =>
                    console.error("Failed to scale the UI", err),
                );
            }
            running = false;
        }

        updateScale();
        const unlistenResize = window.onResized(updateScale);
        const unlistenFactor = window.onScaleChanged(updateScale);

        return () => {
            disposed = true;
            unlistenResize.then((unlisten) => unlisten());
            unlistenFactor.then((unlisten) => unlisten());
        };
    }, [designHeight, designWidth]);
}

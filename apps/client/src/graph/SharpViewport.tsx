import { useRef } from "react";
import { useOnViewportChange, useReactFlow, useStore, type Viewport } from "@xyflow/react";
import { snapViewport } from "./viewport.utils";

/**
 * Keeps the text and lines of the surrounding diagram sharp. xyflow scales its viewport with a CSS transform, which
 * WebKit draws as a bitmap rasterized at 100 % and then scaled, so at any other zoom the diagram blurs. Once the view
 * comes to rest (wheel, drag, fitView, minimap, search) its pan is rounded to whole device pixels, since a fractional
 * pan smears text over two pixel rows as well, and the scale moves from the transform into CSS `zoom`, which lays the
 * diagram out at its shown size. Only above 100 %: zoomed out, WebKit raises the shrunken text to its minimum font
 * size, so it overflows its rows, while a bitmap scaled down stays sharp. A move that changes the zoom hands the scale
 * back to the transform, which is cheap to animate; a pan keeps `zoom`, since the two lay text out slightly
 * differently and the switch would show as a jump on every press of the mouse button.
 * xyflow measures nodes in diagram units either way, but not their handles: it divides their place on screen by the
 * scale of the transform, which is 1 under `zoom`. A diagram that scales this way works out where its connections
 * end from the nodes instead (`selectBoxEnds` in `shapes/ShapeNodes.tsx`).
 */
export function SharpViewport() {
  const { setViewport } = useReactFlow();
  const domNode = useStore((state) => state.domNode);
  /** The scale CSS `zoom` holds right now; null while the transform scales. Kept here, since the style reads back rounded. */
  const sharpZoomRef = useRef<number | null>(null);
  const viewportElement = () => domNode?.querySelector<HTMLElement>(".react-flow__viewport") ?? null;
  useOnViewportChange({
    // Runs right after xyflow wrote its own transform for `viewport`.
    onChange: (viewport) => {
      const element = viewportElement();
      if (!element || sharpZoomRef.current === null) return;
      if (sharpZoomRef.current === viewport.zoom) {
        scaleByZoom(element, viewport);
        return;
      }
      sharpZoomRef.current = null;
      element.style.zoom = "";
    },
    onEnd: (viewport) => {
      const snapped = snapViewport(viewport, window.devicePixelRatio);
      if (snapped.x !== viewport.x || snapped.y !== viewport.y) {
        void setViewport(snapped);
        return;
      }
      const element = viewportElement();
      if (element && viewport.zoom > 1) {
        sharpZoomRef.current = viewport.zoom;
        scaleByZoom(element, viewport);
      }
    },
  });
  return null;
}

/** `zoom` scales the translation too, so it is divided out. */
function scaleByZoom(element: HTMLElement, { x, y, zoom }: Viewport): void {
  element.style.zoom = String(zoom);
  element.style.transform = `translate(${x / zoom}px, ${y / zoom}px)`;
}

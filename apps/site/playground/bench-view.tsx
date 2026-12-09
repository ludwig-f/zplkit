"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { clampZoom, MAX_ZOOM, MIN_ZOOM, wheelZoom } from "./zoom";

/** Where in a label to keep still while zooming, as fractions of it, and the screen point it's under */
type Pin = { fx: number; fy: number; x: number; y: number } | "reset";

/** Whether keys and presses in the target belong to something that edits text */
const editing = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest(
    "input, textarea, select, button, [contenteditable], .cm-editor"
  ) !== null;

/**
 * Zooming and panning for the bench's scrolling pane. Zooming resizes the
 * label (see Bench's zoom) and the pane scrolls, so everything drawn over the
 * label keeps working. Ctrl/Cmd and the wheel, or a pinch, zoom about the
 * pointer; the middle button, Space and a drag, or a drag on the bench off the
 * label pan.
 */
const useBenchView = () => {
  const area = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pin = useRef<Pin | undefined>(undefined);

  const zoomTo = useCallback((next: number, x?: number, y?: number) => {
    const element = area.current;
    const label = element?.querySelector(".liner");
    if (element && label) {
      const box = label.getBoundingClientRect();
      const bounds = element.getBoundingClientRect();
      const px = x ?? bounds.left + element.clientWidth / 2;
      const py = y ?? bounds.top + element.clientHeight / 2;
      pin.current = {
        fx: (px - box.left) / box.width,
        fy: (py - box.top) / box.height,
        x: px,
        y: py,
      };
    }
    setZoom(clampZoom(next));
  }, []);

  const fit = useCallback(() => {
    pin.current = "reset";
    setZoom(1);
  }, []);

  // After the label has its new size, put the pinned point back under the pointer
  useLayoutEffect(() => {
    const at = pin.current;
    pin.current = undefined;
    const element = area.current;
    const label = element?.querySelector(".liner");
    if (!at || !element || !label) return;
    if (at === "reset") {
      element.scrollTo({ left: 0, top: 0 });
      return;
    }
    const box = label.getBoundingClientRect();
    element.scrollLeft += box.left + at.fx * box.width - at.x;
    element.scrollTop += box.top + at.fy * box.height - at.y;
  }, [zoom]);

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    let space = false;
    let panning:
      | { id: number; x: number; y: number; left: number; top: number }
      | undefined;

    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      if ((event.target as Element).closest(".popover")) return;
      event.preventDefault();
      zoomTo(
        wheelZoom(zoomRef.current, event.deltaY, event.deltaMode),
        event.clientX,
        event.clientY
      );
    };

    const down = (event: PointerEvent) => {
      const target = event.target as Element;
      if (target.closest(".popover, .zoom-controls")) return;
      const bounds = element.getBoundingClientRect();
      // The pane's own scrollbars scroll themselves
      if (
        event.clientX >= bounds.left + element.clientWidth ||
        event.clientY >= bounds.top + element.clientHeight
      ) {
        return;
      }
      const onLabel = target.closest(".frame") !== null;
      const middle = event.button === 1;
      const held = event.button === 0 && space;
      if (!middle && !held && (event.button !== 0 || onLabel)) return;
      if (middle || held) {
        // Not a press on the label or the field under it
        event.preventDefault();
        event.stopPropagation();
      }
      panning = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: element.scrollLeft,
        top: element.scrollTop,
      };
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // The pointer ended already; the drag then just doesn't start
      }
      element.dataset.panning = "";
    };
    const move = (event: PointerEvent) => {
      if (!panning || panning.id !== event.pointerId) return;
      element.scrollLeft = panning.left - (event.clientX - panning.x);
      element.scrollTop = panning.top - (event.clientY - panning.y);
    };
    const up = (event: PointerEvent) => {
      if (!panning || panning.id !== event.pointerId) return;
      panning = undefined;
      delete element.dataset.panning;
    };

    const spaceDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || editing(event.target)) return;
      // Only while the bench is in use, so the page's own Space keeps working
      if (!element.contains(event.target as Node)) return;
      event.preventDefault();
      space = true;
      element.dataset.pan = "";
    };
    const spaceUp = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      space = false;
      delete element.dataset.pan;
    };
    const blur = () => {
      space = false;
      delete element.dataset.pan;
    };

    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("pointerdown", down, true);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
    window.addEventListener("keydown", spaceDown);
    window.addEventListener("keyup", spaceUp);
    window.addEventListener("blur", blur);
    return () => {
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("pointerdown", down, true);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", spaceDown);
      window.removeEventListener("keyup", spaceUp);
      window.removeEventListener("blur", blur);
    };
  }, [zoomTo]);

  return { area, zoom, zoomTo, fit };
};

/** Buttons to zoom the bench in and out and back to fit, in the pane's corner */
const ZoomControls = ({
  zoom,
  zoomTo,
  fit,
}: {
  zoom: number;
  zoomTo: (zoom: number) => void;
  fit: () => void;
}) => (
  <div className="zoom-controls-anchor">
    <div className="zoom-controls" role="group" aria-label="Zoom">
      <button
        type="button"
        aria-label="Zoom out"
        title="Zoom out (Ctrl/Cmd and scroll)"
        disabled={zoom <= MIN_ZOOM}
        onClick={() => zoomTo(zoom / 1.25)}
      >
        −
      </button>
      <button
        type="button"
        className="fit"
        title="Fit to the pane"
        disabled={zoom === 1}
        onClick={fit}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        aria-label="Zoom in"
        title="Zoom in (Ctrl/Cmd and scroll)"
        disabled={zoom >= MAX_ZOOM}
        onClick={() => zoomTo(zoom * 1.25)}
      >
        +
      </button>
    </div>
  </div>
);

export { useBenchView, ZoomControls };

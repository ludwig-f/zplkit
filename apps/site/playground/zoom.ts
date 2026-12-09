/** How far the bench zooms, as a multiple of the size that fits the pane */
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;

/** How much one px of wheel movement zooms, as a power of e */
const PER_PX = 0.0025;

const clampZoom = (zoom: number) =>
  Math.min(Math.max(zoom, MIN_ZOOM), MAX_ZOOM);

/**
 * The zoom after a wheel or pinch step. A negative delta zooms in. The
 * delta's mode is the event's: 0 for px, 1 for lines.
 */
const wheelZoom = (zoom: number, deltaY: number, deltaMode: number) =>
  clampZoom(zoom * Math.exp(-deltaY * (deltaMode === 1 ? 16 : 1) * PER_PX));

export { clampZoom, MAX_ZOOM, MIN_ZOOM, wheelZoom };

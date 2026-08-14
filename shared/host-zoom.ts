/** Electron View → Zoom In increases `zoomLevel` by this step. */
export const HOST_ZOOM_IN_STEP = 0.5;

/**
 * Comfortable host zoom: two Zoom In clicks from Electron's native 0.
 * Used for first launch and for View → Actual Size. `zoomFactor` is `1.2 ** zoomLevel` → 1.2.
 */
export const DEFAULT_HOST_ZOOM_LEVEL = HOST_ZOOM_IN_STEP * 2;

export const parseSavedHostZoomLevel = (parsed: unknown): number | null => {
  if (!parsed || typeof parsed !== "object") return null;
  const zoomLevel = (parsed as { zoomLevel?: unknown }).zoomLevel;
  if (typeof zoomLevel !== "number" || !Number.isFinite(zoomLevel)) return null;
  return zoomLevel;
};

export const resolveHostZoomLevel = (savedZoomLevel: number | null): number =>
  savedZoomLevel === null ? DEFAULT_HOST_ZOOM_LEVEL : savedZoomLevel;

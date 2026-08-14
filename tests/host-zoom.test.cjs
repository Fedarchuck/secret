const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEFAULT_HOST_ZOOM_LEVEL,
  HOST_ZOOM_IN_STEP,
  parseSavedHostZoomLevel,
  resolveHostZoomLevel
} = require("../dist-electron/shared/host-zoom.js");

test("default initial zoom equals two Electron Zoom In steps from 0", () => {
  assert.equal(HOST_ZOOM_IN_STEP, 0.5);
  assert.equal(DEFAULT_HOST_ZOOM_LEVEL, 1);
  assert.equal(0 + HOST_ZOOM_IN_STEP + HOST_ZOOM_IN_STEP, DEFAULT_HOST_ZOOM_LEVEL);
  assert.equal(1.2 ** DEFAULT_HOST_ZOOM_LEVEL, 1.2);
});

test("missing saved zoom uses the first-launch default", () => {
  assert.equal(resolveHostZoomLevel(null), DEFAULT_HOST_ZOOM_LEVEL);
});

test("a user-saved zoom is kept, including values below the comfortable default", () => {
  assert.equal(resolveHostZoomLevel(0), 0);
  assert.equal(resolveHostZoomLevel(1.5), 1.5);
});

test("invalid saved payloads are ignored", () => {
  assert.equal(parseSavedHostZoomLevel(null), null);
  assert.equal(parseSavedHostZoomLevel({}), null);
  assert.equal(parseSavedHostZoomLevel({ zoomLevel: "1" }), null);
  assert.equal(parseSavedHostZoomLevel({ zoomLevel: Number.NaN }), null);
  assert.equal(parseSavedHostZoomLevel({ zoomLevel: 2 }), 2);
});

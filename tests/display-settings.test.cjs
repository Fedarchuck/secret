const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveAudienceDisplay } = require("../dist-electron/shared/display-settings.js");

const primary = {
  id: 1,
  label: "Дисплей 1 — 1920×1080 (основной)",
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  size: { width: 1920, height: 1080 },
  scaleFactor: 1,
  primary: true
};

const secondary = {
  id: 2,
  label: "Дисплей 2 — 2560×1440",
  bounds: { x: 1920, y: -180, width: 2560, height: 1440 },
  size: { width: 2560, height: 1440 },
  scaleFactor: 1.25,
  primary: false
};

test("one display uses the primary display without an error", () => {
  const result = resolveAudienceDisplay([primary], null);

  assert.equal(result.display.id, primary.id);
  assert.deepEqual(result.display.bounds, primary.bounds);
  assert.equal(result.fallbackUsed, false);
});

test("saved secondary display uses its exact physical bounds", () => {
  const result = resolveAudienceDisplay([primary, secondary], secondary.id);

  assert.equal(result.display.id, secondary.id);
  assert.deepEqual(result.display.bounds, {
    x: 1920,
    y: -180,
    width: 2560,
    height: 1440
  });
  assert.equal(result.fallbackUsed, false);
});

test("missing saved display falls back to primary bounds", () => {
  const result = resolveAudienceDisplay([primary], secondary.id);

  assert.equal(result.display.id, primary.id);
  assert.deepEqual(result.display.bounds, primary.bounds);
  assert.equal(result.fallbackUsed, true);
});

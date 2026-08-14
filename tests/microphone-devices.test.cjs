const assert = require("node:assert/strict");
const test = require("node:test");
const {
  resolveMicrophoneAssignments
} = require("../dist-electron/shared/microphone-devices.js");

const devices = [
  { deviceId: "mic-a-new", label: "USB Microphone A" },
  { deviceId: "mic-b", label: "USB Microphone B" }
];

test("keeps available saved microphone assignments", () => {
  assert.deepEqual(
    resolveMicrophoneAssignments(["mic-a-new", "mic-b"], ["USB Microphone A", "USB Microphone B"], devices, 2),
    { ok: true, deviceIds: ["mic-a-new", "mic-b"] }
  );
});

test("recovers a changed USB device id by unique saved label", () => {
  assert.deepEqual(
    resolveMicrophoneAssignments(["mic-a-old"], ["USB Microphone A"], devices, 1),
    { ok: true, deviceIds: ["mic-a-new"] }
  );
});

test("does not guess when a label is ambiguous", () => {
  const ambiguousDevices = [
    { deviceId: "mic-a-1", label: "USB Microphone" },
    { deviceId: "mic-a-2", label: "USB Microphone" }
  ];
  assert.deepEqual(
    resolveMicrophoneAssignments(["mic-a-old"], ["USB Microphone"], ambiguousDevices, 1),
    { ok: false, reason: "device-unavailable" }
  );
});

test("rejects duplicate and missing channel assignments", () => {
  assert.deepEqual(
    resolveMicrophoneAssignments(["mic-b", "mic-b"], ["", ""], devices, 2),
    { ok: false, reason: "duplicate-assignment" }
  );
  assert.deepEqual(
    resolveMicrophoneAssignments(["mic-b", ""], ["", ""], devices, 2),
    { ok: false, reason: "missing-assignment" }
  );
});

export type AudioInputIdentity = {
  deviceId: string;
  label: string;
};

export type ResolvedMicrophoneAssignments =
  | { ok: true; deviceIds: string[] }
  | { ok: false; reason: "missing-assignment" | "duplicate-assignment" | "device-unavailable" };

export const resolveMicrophoneAssignments = (
  savedDeviceIds: string[],
  savedLabels: string[],
  availableInputs: AudioInputIdentity[],
  channelCount: number
): ResolvedMicrophoneAssignments => {
  const deviceIds = savedDeviceIds.slice(0, channelCount);

  deviceIds.forEach((deviceId, index) => {
    if (availableInputs.some((input) => input.deviceId === deviceId)) return;
    const previousLabel = savedLabels[index];
    if (!previousLabel) return;
    const labelMatches = availableInputs.filter((input) => input.label === previousLabel);
    if (labelMatches.length === 1) deviceIds[index] = labelMatches[0].deviceId;
  });

  if (deviceIds.length !== channelCount || deviceIds.some((id) => !id)) {
    return { ok: false, reason: "missing-assignment" };
  }
  if (new Set(deviceIds).size !== deviceIds.length) {
    return { ok: false, reason: "duplicate-assignment" };
  }
  if (deviceIds.some((id) => !availableInputs.some((input) => input.deviceId === id))) {
    return { ok: false, reason: "device-unavailable" };
  }
  return { ok: true, deviceIds };
};

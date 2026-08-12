export type DisplayBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PhysicalDisplay = {
  id: number;
  label: string;
  bounds: DisplayBounds;
  size: {
    width: number;
    height: number;
  };
  scaleFactor: number;
  primary: boolean;
};

export type AudienceDisplaySettings = {
  displays: PhysicalDisplay[];
  savedDisplayId: number | null;
  effectiveDisplayId: number;
  fallbackUsed: boolean;
  status: string;
};

export type AudienceWindowResult = AudienceDisplaySettings & {
  windowBounds: DisplayBounds;
  actualDisplayId: number;
};

export const resolveAudienceDisplay = (
  displays: PhysicalDisplay[],
  savedDisplayId: number | null
): { display: PhysicalDisplay; fallbackUsed: boolean } => {
  if (displays.length === 0) {
    throw new Error("Windows не вернула ни одного доступного дисплея.");
  }

  const primaryDisplay = displays.find((display) => display.primary) ?? displays[0];
  const savedDisplay =
    savedDisplayId === null ? undefined : displays.find((display) => display.id === savedDisplayId);

  return {
    display: savedDisplay ?? primaryDisplay,
    fallbackUsed: savedDisplayId !== null && !savedDisplay
  };
};

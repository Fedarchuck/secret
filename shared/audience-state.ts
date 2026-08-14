export type AudienceScreen = "idle" | "intro" | "karaoke" | "review" | "final" | "reveal";

export type AudienceState = {
  revision: number;
  sessionId?: string;
  screen: AudienceScreen;
  round?: {
    number: number;
    total: number;
  };
  title?: string;
  artist?: string;
  videoUrl?: string;
};

export type AudienceStateCommand = Omit<AudienceState, "revision">;

export const initialAudienceState: AudienceState = {
  revision: 0,
  screen: "idle"
};

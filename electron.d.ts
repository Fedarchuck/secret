type LocalSong = {
  id: string;
  title: string;
  artist: string;
  modes: number[];
  duration: number;
  chorusStart?: number;
  chorusEnd?: number;
  segments: Record<string, SongSegment[]>;
  folder: string;
  hasKaraokeVideo: boolean;
  karaokeVideoUrl: string | null;
  hasCover: boolean;
};

type SongSegment = {
  microphone: number;
  start: number;
  end: number;
};

import type { AudienceState, AudienceStateCommand } from "./shared/audience-state";
import type { AudienceDisplaySettings, AudienceWindowResult } from "./shared/display-settings";

export {};

declare global {
  interface Window {
    electronAPI: {
      saveRecording(audioData: ArrayBuffer, extension: string, label?: string): Promise<string>;
      listSongs(): Promise<LocalSong[]>;
      setAudienceState(state: AudienceStateCommand): void;
      getAudienceState(): Promise<AudienceState>;
      openAudienceWindow(): Promise<AudienceWindowResult>;
      getAudienceDisplays(): Promise<AudienceDisplaySettings>;
      setAudienceDisplay(displayId: number): Promise<AudienceDisplaySettings>;
      onAudienceState(listener: (state: AudienceState) => void): () => void;
      audienceReady(): void;
    };
  }
}

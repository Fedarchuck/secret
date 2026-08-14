import type { AudienceState, AudienceStateCommand } from "./shared/audience-state";
import type { ImportPackResult, LibrarySong } from "./shared/content-pack";
import type { AudienceDisplaySettings, AudienceWindowResult } from "./shared/display-settings";

export {};

declare global {
  interface Window {
    electronAPI: {
      saveRecording(audioData: ArrayBuffer, extension: string, label?: string): Promise<string>;
      listSongs(): Promise<LibrarySong[]>;
      importContentPack(): Promise<ImportPackResult>;
      openMoreSongs(): Promise<void>;
      setAudienceState(state: AudienceStateCommand): void;
      getAudienceState(): Promise<AudienceState>;
      openAudienceWindow(): Promise<AudienceWindowResult>;
      getAudienceDisplays(): Promise<AudienceDisplaySettings>;
      setAudienceDisplay(displayId: number): Promise<AudienceDisplaySettings>;
      onAudienceState(listener: (state: AudienceState) => void): () => void;
      audienceReady(): void;
      logDiagnostic(payload: Record<string, unknown>): void;
    };
  }
}

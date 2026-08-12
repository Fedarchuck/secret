import { contextBridge, ipcRenderer } from "electron";
import type { AudienceState, AudienceStateCommand } from "../shared/audience-state";
import type { AudienceDisplaySettings, AudienceWindowResult } from "../shared/display-settings";

contextBridge.exposeInMainWorld("electronAPI", {
  saveRecording: (audioData: ArrayBuffer, extension: string, label?: string): Promise<string> =>
    ipcRenderer.invoke("recording:save", audioData, extension, label),
  listSongs: () => ipcRenderer.invoke("songs:list"),
  setAudienceState: (state: AudienceStateCommand) => ipcRenderer.send("audience:set-state", state),
  getAudienceState: () => ipcRenderer.invoke("audience:get-state"),
  openAudienceWindow: (): Promise<AudienceWindowResult> => ipcRenderer.invoke("audience:open"),
  getAudienceDisplays: (): Promise<AudienceDisplaySettings> => ipcRenderer.invoke("audience-displays:get"),
  setAudienceDisplay: (displayId: number): Promise<AudienceDisplaySettings> =>
    ipcRenderer.invoke("audience-displays:set", displayId),
  onAudienceState: (listener: (state: AudienceState) => void) => {
    const subscription = (_event: Electron.IpcRendererEvent, state: AudienceState) => listener(state);
    ipcRenderer.on("audience:state", subscription);
    return () => ipcRenderer.removeListener("audience:state", subscription);
  },
  audienceReady: () => ipcRenderer.send("audience:ready")
});

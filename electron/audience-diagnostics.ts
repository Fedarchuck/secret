import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { BrowserWindow, Display, Screen } from "electron";

export type DiagnosticRole = "host" | "audience" | "main";

type DiagnosticPayload = Record<string, unknown>;

let logFilePath: string | null = null;

const serialize = (value: unknown): string => {
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify({ unserializable: String(value) });
  }
};

export const getAudienceDiagnosticsLogPath = () => logFilePath;

export const initAudienceDiagnostics = (userDataPath: string) => {
  mkdirSync(userDataPath, { recursive: true });
  logFilePath = path.join(userDataPath, "audience-display-diagnostics.log");
  logDiagnostic("diagnostics-started", {
    pid: process.pid,
    platform: process.platform,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    disableHwVideoDecode: process.env.PODSTAVNOE_DISABLE_HW_VIDEO_DECODE === "1"
  });
};

export const logDiagnostic = (event: string, payload: DiagnosticPayload = {}) => {
  const line = `${JSON.stringify({ ts: new Date().toISOString(), event, ...payload })}\n`;
  process.stdout.write(`[karaoke:display] ${event} ${serialize(payload)}\n`);
  if (!logFilePath) return;
  try {
    appendFileSync(logFilePath, line, "utf8");
  } catch (error) {
    process.stderr.write(`[karaoke:display] failed to write log: ${String(error)}\n`);
  }
};

export const classifyDisplay = (display: Display, primaryDisplayId: number): string => {
  if (display.id === primaryDisplayId) return "primary";
  const label = display.label ?? "";
  if (/wireless|miracast|wifi\s*display|проектор/i.test(label)) return "likely-wireless";
  if (display.internal === true) return "additional-internal";
  if (display.internal === false) return "additional-external";
  return "additional-unknown";
};

export const summarizeDisplay = (display: Display, primaryDisplayId: number) => ({
  id: display.id,
  kind: classifyDisplay(display, primaryDisplayId),
  label: display.label ?? null,
  internal: display.internal ?? null,
  primary: display.id === primaryDisplayId,
  bounds: { ...display.bounds },
  size: { ...display.size },
  workArea: { ...display.workArea },
  scaleFactor: display.scaleFactor,
  rotation: display.rotation,
  displayFrequency: display.displayFrequency,
  colorDepth: display.colorDepth
});

export const summarizeDisplayList = (screenApi: Screen) => {
  const primaryDisplayId = screenApi.getPrimaryDisplay().id;
  return {
    primaryDisplayId,
    displays: screenApi.getAllDisplays().map((display) => summarizeDisplay(display, primaryDisplayId))
  };
};

export const snapshotWindow = (window: BrowserWindow, role: DiagnosticRole) => {
  if (window.isDestroyed()) {
    return { role, destroyed: true };
  }
  const bounds = window.getBounds();
  return {
    role,
    destroyed: false,
    id: window.id,
    bounds,
    contentBounds: window.getContentBounds(),
    fullscreen: window.isFullScreen(),
    simpleFullScreen: window.isSimpleFullScreen(),
    maximizable: window.isMaximizable(),
    maximized: window.isMaximized(),
    minimized: window.isMinimized(),
    visible: window.isVisible(),
    focused: window.isFocused(),
    alwaysOnTop: window.isAlwaysOnTop(),
    rendererCrashed: window.webContents.isCrashed()
  };
};

export const attachWindowDiagnostics = (window: BrowserWindow, role: DiagnosticRole) => {
  const windowEvents = [
    "closed",
    "resize",
    "resized",
    "move",
    "moved",
    "enter-full-screen",
    "leave-full-screen",
    "enter-html-full-screen",
    "leave-html-full-screen",
    "maximize",
    "unmaximize",
    "minimize",
    "restore",
    "show",
    "hide",
    "unresponsive",
    "responsive",
    "blur",
    "focus"
  ] as const;

  windowEvents.forEach((windowEvent) => {
    window.on(windowEvent as Parameters<BrowserWindow["on"]>[0], () => {
      logDiagnostic(`window:${role}:${windowEvent}`, snapshotWindow(window, role));
    });
  });

  window.webContents.on("render-process-gone", (_event, details) => {
    logDiagnostic(`window:${role}:render-process-gone`, {
      ...snapshotWindow(window, role),
      reason: details.reason,
      exitCode: details.exitCode
    });
  });
  window.webContents.on("unresponsive", () => {
    logDiagnostic(`window:${role}:webcontents-unresponsive`, snapshotWindow(window, role));
  });
  window.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    logDiagnostic(`window:${role}:did-fail-load`, {
      errorCode,
      errorDescription,
      validatedURL,
      isMainFrame
    });
  });
  window.webContents.on("console-message", (details) => {
    const text = String(details.message ?? "");
    const eventLevel = details.level;
    const isMedia = text.includes("[karaoke:media]");
    const isError = eventLevel === "error";
    if (!isMedia && !isError) return;
    logDiagnostic(`window:${role}:console`, {
      level: eventLevel,
      message: text,
      line: details.lineNumber,
      sourceId: details.sourceId
    });
  });
};

export const attachScreenDiagnostics = (screenApi: Screen) => {
  const logTopology = (reason: string, extra: DiagnosticPayload = {}) => {
    logDiagnostic(reason, { ...summarizeDisplayList(screenApi), ...extra });
  };

  logTopology("display-topology:initial");

  screenApi.on("display-added", (_event, display) => {
    logTopology("display-added", {
      added: summarizeDisplay(display, screenApi.getPrimaryDisplay().id)
    });
  });
  screenApi.on("display-removed", (_event, display) => {
    logTopology("display-removed", {
      removed: summarizeDisplay(display, screenApi.getPrimaryDisplay().id),
      note: "OS-level display loss observed; application will not recreate or reassign Audience Window"
    });
  });
  screenApi.on("display-metrics-changed", (_event, display, changedMetrics) => {
    logTopology("display-metrics-changed", {
      changed: summarizeDisplay(display, screenApi.getPrimaryDisplay().id),
      changedMetrics
    });
  });
};

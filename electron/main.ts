import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, screen, session, shell } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createMediaFileResponse } from "./media-protocol";
import { listLibrarySongs, resolveLibraryMediaPath } from "./content-library";
import { importContentPack, toImportErrorMessage } from "./content-pack-import";
import {
  initialAudienceState,
  type AudienceState,
  type AudienceStateCommand
} from "../shared/audience-state";
import {
  resolveAudienceDisplay,
  type AudienceDisplaySettings,
  type PhysicalDisplay
} from "../shared/display-settings";
import {
  DEFAULT_HOST_ZOOM_LEVEL,
  parseSavedHostZoomLevel,
  resolveHostZoomLevel
} from "../shared/host-zoom";
import {
  attachScreenDiagnostics,
  attachWindowDiagnostics,
  initAudienceDiagnostics,
  logDiagnostic,
  snapshotWindow,
  summarizeDisplay,
  summarizeDisplayList
} from "./audience-diagnostics";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "karaoke",
    privileges: {
      secure: true,
      standard: true,
      stream: true,
      supportFetchAPI: true
    }
  }
]);

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
if (process.env.PODSTAVNOE_DISABLE_HW_VIDEO_DECODE === "1") {
  app.commandLine.appendSwitch("disable-accelerated-video-decode");
  logDiagnostic("command-line:disable-accelerated-video-decode", { enabled: true });
}

const APP_NAME = "Подставное караоке";
const APP_ID = "ru.pptfunzone.podstavnoe-karaoke";
app.setName(APP_NAME);
if (process.platform === "win32") {
  app.setAppUserModelId(APP_ID);
}

let hostWindow: BrowserWindow | null = null;
let audienceWindow: BrowserWindow | null = null;
let audienceState: AudienceState = initialAudienceState;
let savedAudienceDisplayId: number | null = null;
let hostZoomLevel = DEFAULT_HOST_ZOOM_LEVEL;

const getDisplaySettingsPath = () => path.join(app.getPath("userData"), "display-settings.json");
const getHostZoomPath = () => path.join(app.getPath("userData"), "host-zoom.json");

const loadDisplaySettings = async () => {
  try {
    const parsed: unknown = JSON.parse(await readFile(getDisplaySettingsPath(), "utf8"));
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as { selectedAudienceDisplayId?: unknown }).selectedAudienceDisplayId === "number"
    ) {
      savedAudienceDisplayId = (parsed as { selectedAudienceDisplayId: number }).selectedAudienceDisplayId;
    }
  } catch {
    savedAudienceDisplayId = null;
  }
};

const saveAudienceDisplayId = async (displayId: number) => {
  savedAudienceDisplayId = displayId;
  await writeFile(
    getDisplaySettingsPath(),
    JSON.stringify({ selectedAudienceDisplayId: displayId }, null, 2),
    "utf8"
  );
};

const loadHostZoom = async () => {
  try {
    const parsed: unknown = JSON.parse(await readFile(getHostZoomPath(), "utf8"));
    hostZoomLevel = resolveHostZoomLevel(parseSavedHostZoomLevel(parsed));
  } catch {
    hostZoomLevel = DEFAULT_HOST_ZOOM_LEVEL;
  }
};

const persistHostZoom = (zoomLevel: number) => {
  hostZoomLevel = zoomLevel;
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(getHostZoomPath(), JSON.stringify({ zoomLevel }, null, 2), "utf8");
};

const persistHostZoomFromWindow = (window: BrowserWindow) => {
  if (window.isDestroyed()) return;
  persistHostZoom(window.webContents.getZoomLevel());
};

const resetHostZoomToComfortableSize = () => {
  if (!hostWindow || hostWindow.isDestroyed()) return;
  persistHostZoom(DEFAULT_HOST_ZOOM_LEVEL);
  hostWindow.webContents.setZoomLevel(DEFAULT_HOST_ZOOM_LEVEL);
};

const attachHostZoom = (window: BrowserWindow) => {
  const applyZoom = () => {
    if (window.isDestroyed()) return;
    window.webContents.setZoomLevel(hostZoomLevel);
  };

  window.webContents.on("did-finish-load", applyZoom);
  window.on("close", () => persistHostZoomFromWindow(window));
  applyZoom();
};

const installApplicationMenu = () => {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    { role: "fileMenu" },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        {
          label: "Actual Size",
          accelerator: "CommandOrControl+0",
          click: () => resetHostZoomToComfortableSize()
        },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" }
      ]
    },
    { role: "windowMenu" }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
};

const getPhysicalDisplays = (): PhysicalDisplay[] => {
  const primaryDisplayId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((display, index) => ({
    id: display.id,
    label: `Дисплей ${index + 1} — ${display.size.width}×${display.size.height}${
      display.id === primaryDisplayId ? " (основной)" : ""
    }`,
    bounds: {
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height
    },
    size: {
      width: display.size.width,
      height: display.size.height
    },
    scaleFactor: display.scaleFactor,
    primary: display.id === primaryDisplayId
  }));
};

const getAudienceDisplaySettings = (): AudienceDisplaySettings => {
  const displays = getPhysicalDisplays();
  const { display, fallbackUsed } = resolveAudienceDisplay(displays, savedAudienceDisplayId);
  let status = `Выбран: ${display.label}.`;

  if (fallbackUsed) {
    status = "Сохранённый дисплей сейчас недоступен. Используется основной дисплей.";
  } else if (displays.length === 1) {
    status = "Доступен только основной дисплей. Экран гостей откроется на нём.";
  }

  return {
    displays,
    savedDisplayId: savedAudienceDisplayId,
    effectiveDisplayId: display.id,
    fallbackUsed,
    status
  };
};

const APP_ICON_FILE = "icon.ico";

const getAppIconPath = () =>
  app.isPackaged
    ? path.join(process.resourcesPath, "icon.ico")
    : path.join(app.getAppPath(), "design", APP_ICON_FILE);

const getBundledPackDirectory = () =>
  app.isPackaged
    ? path.join(process.resourcesPath, "content", "free-pack")
    : path.join(app.getAppPath(), "content", "free-pack");

const getLibraryPaths = () => ({
  bundledPackDirectory: getBundledPackDirectory(),
  userDataPath: app.getPath("userData")
});

const loadWindow = async (window: BrowserWindow, page: "host" | "audience"): Promise<void> => {
  if (window.isDestroyed()) return;

  if (app.isPackaged) {
    await window.loadFile(
      path.join(app.getAppPath(), "dist", page === "host" ? "index.html" : "audience.html")
    );
    return;
  }

  try {
    await window.loadURL(`http://127.0.0.1:5173/${page === "host" ? "" : "audience.html"}`);
  } catch (error) {
    console.error("Vite is not ready yet; retrying Electron window load.", error);
    setTimeout(() => void loadWindow(window, page), 1_000);
  }
};

const sendAudienceState = () => {
  if (audienceWindow && !audienceWindow.isDestroyed()) {
    audienceWindow.webContents.send("audience:state", audienceState);
  }
};

const snapshotAudiencePlacement = () => {
  if (!audienceWindow || audienceWindow.isDestroyed()) {
    return { destroyed: true as const };
  }
  const bounds = audienceWindow.getBounds();
  const matched = screen.getDisplayMatching(bounds);
  const primaryDisplayId = screen.getPrimaryDisplay().id;
  return {
    ...snapshotWindow(audienceWindow, "audience"),
    actualDisplayId: matched.id,
    actualDisplay: summarizeDisplay(matched, primaryDisplayId),
    onPrimaryDisplay: matched.id === primaryDisplayId
  };
};

const createHostWindow = () => {
  if (hostWindow && !hostWindow.isDestroyed()) {
    hostWindow.focus();
    return hostWindow;
  }
  hostWindow = new BrowserWindow({
    width: 760,
    height: 720,
    title: APP_NAME,
    icon: getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  hostWindow.on("closed", () => {
    hostWindow = null;
  });
  attachHostZoom(hostWindow);
  attachWindowDiagnostics(hostWindow, "host");
  logDiagnostic("host-window:created", snapshotWindow(hostWindow, "host"));
  void loadWindow(hostWindow, "host");
  return hostWindow;
};

const createAudienceWindow = () => {
  const settings = getAudienceDisplaySettings();
  const targetDisplay = settings.displays.find((display) => display.id === settings.effectiveDisplayId)!;

  if (audienceWindow && !audienceWindow.isDestroyed()) {
    logDiagnostic("audience-window:reused", {
      ...snapshotWindow(audienceWindow, "audience"),
      targetDisplay,
      topology: summarizeDisplayList(screen)
    });
    return audienceWindow;
  }

  logDiagnostic("audience-window:creating", {
    targetDisplay,
    topology: summarizeDisplayList(screen),
    fullscreenRequested: false
  });
  const { x, y, width, height } = targetDisplay.bounds;
  audienceWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    icon: getAppIconPath(),
    title: "Подставное караоке — экран гостей",
    frame: false,
    thickFrame: false,
    hasShadow: false,
    fullscreen: false,
    autoHideMenuBar: true,
    resizable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  audienceWindow.on("closed", () => {
    logDiagnostic("audience-window:closed", { topology: summarizeDisplayList(screen) });
    audienceWindow = null;
  });
  attachWindowDiagnostics(audienceWindow, "audience");
  audienceWindow.once("ready-to-show", () => {
    if (!audienceWindow || audienceWindow.isDestroyed()) return;
    logDiagnostic("audience-window:assign-bounds", {
      reason: "ready-to-show",
      targetDisplay,
      before: snapshotWindow(audienceWindow, "audience")
    });
    audienceWindow.setBounds(targetDisplay.bounds, false);
    audienceWindow.show();
    audienceWindow.focus();
    logDiagnostic("audience-window:shown", snapshotAudiencePlacement());
    sendAudienceState();
  });
  void loadWindow(audienceWindow, "audience");
  return audienceWindow;
};

const ensureAudienceWindow = () => createAudienceWindow();

const openAudienceWindow = () => {
  const window = ensureAudienceWindow();
  const settings = getAudienceDisplaySettings();
  const targetDisplay = settings.displays.find((display) => display.id === settings.effectiveDisplayId)!;

  logDiagnostic("audience-window:reassign-display", {
    reason: "openAudienceWindow",
    targetDisplay,
    topology: summarizeDisplayList(screen),
    before: snapshotWindow(window, "audience")
  });
  window.setFullScreen(false);
  window.setBounds(targetDisplay.bounds, false);
  window.show();
  window.focus();
  logDiagnostic("audience-window:reassign-display:done", snapshotAudiencePlacement());
  return window;
};

const setAudienceState = (nextState: AudienceStateCommand) => {
  audienceState = {
    ...nextState,
    revision: audienceState.revision + 1
  };
  logDiagnostic("audience-state", {
    revision: audienceState.revision,
    screen: audienceState.screen,
    sessionId: audienceState.sessionId ?? null,
    videoUrl: audienceState.videoUrl ?? null,
    audiencePlacement: snapshotAudiencePlacement()
  });
  sendAudienceState();
};

app.whenReady().then(() => {
  initAudienceDiagnostics(app.getPath("userData"));
  attachScreenDiagnostics(screen);
  app.on("child-process-gone", (_event, details) => {
    logDiagnostic("child-process-gone", {
      type: details.type,
      reason: details.reason,
      exitCode: details.exitCode,
      serviceName: details.serviceName,
      name: details.name
    });
  });
  app.on("render-process-gone", (_event, webContents, details) => {
    logDiagnostic("render-process-gone", {
      webContentsId: webContents.id,
      url: webContents.getURL(),
      reason: details.reason,
      exitCode: details.exitCode
    });
  });
  try {
    logDiagnostic("gpu-feature-status", { status: app.getGPUFeatureStatus() });
  } catch (error) {
    logDiagnostic("gpu-feature-status:failed", { error: String(error) });
  }
  void Promise.resolve(app.getGPUInfo("basic")).then(
    (info) => logDiagnostic("gpu-info", { info }),
    (error) => logDiagnostic("gpu-info:failed", { error: String(error) })
  );
  setInterval(() => {
    if (!audienceWindow || audienceWindow.isDestroyed()) return;
    logDiagnostic("audience-window:heartbeat", {
      ...snapshotAudiencePlacement(),
      topology: summarizeDisplayList(screen)
    });
  }, 10_000).unref();

  protocol.handle("karaoke", async (request) => {
    const url = new URL(request.url);
    const contentId = url.searchParams.get("contentId");
    if (url.hostname !== "media" || url.pathname !== "/video" || !contentId) {
      return new Response("Not found", { status: 404 });
    }

    const range = request.headers.get("range") ?? "full";
    try {
      const mediaPath = await resolveLibraryMediaPath(getLibraryPaths(), contentId);
      if (!mediaPath) return new Response("Not found", { status: 404 });
      const response = await createMediaFileResponse(mediaPath, request);
      console.info(`[karaoke:media] ${contentId} ${request.method} ${range} -> ${response.status}`);
      return response;
    } catch (error) {
      console.error(`[karaoke:media] ${contentId} ${request.method} ${range} failed`, error);
      return new Response("Media unavailable", { status: 404 });
    }
  });

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === "media");
  });

  ipcMain.handle(
    "recording:save",
    async (_event, audioData: ArrayBuffer, extension: string, label = "recording") => {
    const recordingsDirectory = path.join(app.getPath("music"), "Podstavnoe Karaoke recordings");
    await mkdir(recordingsDirectory, { recursive: true });

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const safeLabel = label.replace(/[^a-z0-9-]/gi, "-");
    const filename = `${safeLabel}-${timestamp}.${extension}`;
    const filePath = path.join(recordingsDirectory, filename);
    await writeFile(filePath, Buffer.from(audioData));

    return filePath;
    }
  );

  ipcMain.handle("songs:list", async () => {
    try {
      return await listLibrarySongs(getLibraryPaths());
    } catch (error) {
      console.error("[content:library] Не удалось прочитать библиотеку", error);
      return [];
    }
  });

  ipcMain.handle("content-pack:import", async () => {
    const options: Electron.OpenDialogOptions = {
      title: "Импортировать пакет песен",
      properties: ["openFile"],
      filters: [
        { name: "Пакет «Подставного караоке»", extensions: ["kpack"] },
        { name: "Все файлы", extensions: ["*"] }
      ]
    };
    const selection = hostWindow
      ? await dialog.showOpenDialog(hostWindow, options)
      : await dialog.showOpenDialog(options);
    if (selection.canceled || !selection.filePaths[0]) return { status: "cancelled" };
    try {
      return await importContentPack(selection.filePaths[0], app.getPath("userData"));
    } catch (error) {
      console.error("[content:import] Импорт отклонён", error);
      return { status: "error", message: toImportErrorMessage(error) };
    }
  });

  ipcMain.handle("shop:open-more-songs", async () => {
    await shell.openExternal("https://pptfunzone.ru/podstavnoyekaraoke");
  });

  ipcMain.handle("audience:get-state", () => audienceState);
  ipcMain.handle("audience:open", () => {
    const window = openAudienceWindow();
    sendAudienceState();
    const windowBounds = window.getBounds();
    return {
      ...getAudienceDisplaySettings(),
      windowBounds: { ...windowBounds },
      actualDisplayId: screen.getDisplayMatching(windowBounds).id
    };
  });
  ipcMain.handle("audience-displays:get", () => getAudienceDisplaySettings());
  ipcMain.handle("audience-displays:set", async (_event, displayId: number) => {
    if (!getPhysicalDisplays().some((display) => display.id === displayId)) {
      throw new Error("Выбранный дисплей больше недоступен.");
    }
    await saveAudienceDisplayId(displayId);
    return getAudienceDisplaySettings();
  });
  ipcMain.on("audience:set-state", (_event, nextState: AudienceStateCommand) => {
    setAudienceState(nextState);
  });
  ipcMain.on("audience:ready", () => sendAudienceState());
  ipcMain.on("diagnostics:log", (_event, payload: unknown) => {
    if (!payload || typeof payload !== "object") return;
    const entry = payload as { event?: unknown };
    const eventName = typeof entry.event === "string" ? entry.event : "renderer-diagnostic";
    logDiagnostic(eventName, payload as Record<string, unknown>);
  });

  installApplicationMenu();
  void Promise.all([loadDisplaySettings(), loadHostZoom()]).finally(() => createHostWindow());

  app.on("activate", () => {
    createHostWindow();
  });
});

app.on("before-quit", () => {
  if (hostWindow && !hostWindow.isDestroyed()) {
    persistHostZoomFromWindow(hostWindow);
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

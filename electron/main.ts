import { app, BrowserWindow, ipcMain, net, protocol, screen, session } from "electron";
import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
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

type SongMetadata = {
  id: string;
  title: string;
  artist: string;
  modes: number[];
  duration: number;
  chorusStart?: number;
  chorusEnd?: number;
  segments: Record<string, SongSegment[]>;
};

type SongSegment = {
  microphone: number;
  start: number;
  end: number;
};

type LocalSong = SongMetadata & {
  folder: string;
  hasKaraokeVideo: boolean;
  karaokeVideoUrl: string | null;
  hasCover: boolean;
};

let hostWindow: BrowserWindow | null = null;
let audienceWindow: BrowserWindow | null = null;
let audienceState: AudienceState = initialAudienceState;
let savedAudienceDisplayId: number | null = null;

const getDisplaySettingsPath = () => path.join(app.getPath("userData"), "display-settings.json");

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

const fileExists = async (filePath: string) => {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
};

const isSongMetadata = (value: unknown): value is SongMetadata => {
  if (!value || typeof value !== "object") return false;
  const metadata = value as Record<string, unknown>;
  return (
    typeof metadata.id === "string" &&
    typeof metadata.title === "string" &&
    typeof metadata.artist === "string" &&
    Array.isArray(metadata.modes) &&
    metadata.modes.every((mode) => mode === 1 || mode === 2 || mode === 3) &&
    typeof metadata.duration === "number" &&
    (metadata.chorusStart === undefined || typeof metadata.chorusStart === "number") &&
    (metadata.chorusEnd === undefined || typeof metadata.chorusEnd === "number") &&
    typeof metadata.segments === "object" &&
    metadata.segments !== null &&
    Object.values(metadata.segments).every(
      (segments) =>
        Array.isArray(segments) &&
        segments.every(
          (segment) =>
            typeof segment === "object" &&
            segment !== null &&
            (segment as SongSegment).microphone >= 1 &&
            (segment as SongSegment).microphone <= 3 &&
            typeof (segment as SongSegment).start === "number" &&
            typeof (segment as SongSegment).end === "number" &&
            (segment as SongSegment).end > (segment as SongSegment).start
        )
    )
  );
};

const getSongsDirectory = () =>
  app.isPackaged
    ? path.join(process.resourcesPath, "content", "songs")
    : path.join(app.getAppPath(), "content", "songs");

const listLocalSongs = async (): Promise<LocalSong[]> => {
  const songsDirectory = getSongsDirectory();
  const entries = await readdir(songsDirectory, { withFileTypes: true });
  const songs = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        const folder = path.join(songsDirectory, entry.name);
        try {
          const rawMetadata = await readFile(path.join(folder, "metadata.json"), "utf8");
          const metadata: unknown = JSON.parse(rawMetadata);
          if (!isSongMetadata(metadata)) return null;
          const karaokeVideoPath = path.join(folder, "karaoke.mp4");
          const hasKaraokeVideo = await fileExists(karaokeVideoPath);
          return {
            ...metadata,
            folder: entry.name,
            hasKaraokeVideo,
            karaokeVideoUrl: hasKaraokeVideo ? `karaoke://${encodeURIComponent(entry.name)}/karaoke.mp4` : null,
            hasCover: await fileExists(path.join(folder, "cover.jpg"))
          };
        } catch {
          return null;
        }
      })
  );

  return songs
    .filter((song): song is LocalSong => song !== null)
    .sort((first, second) => first.title.localeCompare(second.title, "ru"));
};

const loadWindow = async (window: BrowserWindow, page: "host" | "audience"): Promise<void> => {
  if (window.isDestroyed()) return;

  if (app.isPackaged) {
    await window.loadFile(path.join(__dirname, `../dist/${page === "host" ? "index" : "audience"}.html`));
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

const createHostWindow = () => {
  if (hostWindow && !hostWindow.isDestroyed()) {
    hostWindow.focus();
    return hostWindow;
  }
  hostWindow = new BrowserWindow({
    width: 760,
    height: 720,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  hostWindow.on("closed", () => {
    hostWindow = null;
  });
  hostWindow.webContents.setZoomFactor(1.25);
  void loadWindow(hostWindow, "host");
  return hostWindow;
};

const createAudienceWindow = () => {
  const settings = getAudienceDisplaySettings();
  const targetDisplay = settings.displays.find((display) => display.id === settings.effectiveDisplayId)!;

  if (audienceWindow && !audienceWindow.isDestroyed()) {
    return audienceWindow;
  }

  const { x, y, width, height } = targetDisplay.bounds;
  audienceWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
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
      nodeIntegration: false
    }
  });

  audienceWindow.on("closed", () => {
    audienceWindow = null;
  });
  audienceWindow.once("ready-to-show", () => {
    if (!audienceWindow || audienceWindow.isDestroyed()) return;
    audienceWindow.setBounds(targetDisplay.bounds, false);
    audienceWindow.show();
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

  window.setFullScreen(false);
  window.setBounds(targetDisplay.bounds, false);
  window.show();
  window.focus();
  return window;
};

const setAudienceState = (nextState: AudienceStateCommand) => {
  audienceState = {
    ...nextState,
    revision: audienceState.revision + 1
  };
  ensureAudienceWindow();
  sendAudienceState();
};

app.whenReady().then(() => {
  protocol.handle("karaoke", (request) => {
    const folderName = decodeURIComponent(new URL(request.url).hostname);
    if (!/^[a-z0-9-]+$/i.test(folderName)) {
      return new Response("Not found", { status: 404 });
    }

    return net.fetch(pathToFileURL(path.join(getSongsDirectory(), folderName, "karaoke.mp4")).toString());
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
      return await listLocalSongs();
    } catch {
      return [];
    }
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

  void loadDisplaySettings().finally(() => createHostWindow());

  app.on("activate", () => {
    createHostWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

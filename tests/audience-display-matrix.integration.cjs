const { app, BrowserWindow, screen } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  attachScreenDiagnostics,
  attachWindowDiagnostics,
  classifyDisplay,
  initAudienceDiagnostics,
  logDiagnostic,
  snapshotWindow,
  summarizeDisplay
} = require("../dist-electron/electron/audience-diagnostics.js");

const PLAY_MS = Number(process.env.PODSTAVNOE_MATRIX_SECONDS || 12) * 1000;
const karaokeFiles = [
  path.join(__dirname, "..", "content", "free-pack", "songs", "solo-01", "karaoke.mp4"),
  path.join(__dirname, "..", "content", "free-pack", "songs", "solo-02", "karaoke.mp4"),
  path.join(__dirname, "..", "content", "free-pack", "songs", "duo-01", "karaoke.mp4")
];
const probePage = path.join(__dirname, "fixtures", "audience-video-probe.html");

const classifyKind = (display, primaryDisplayId) => classifyDisplay(display, primaryDisplayId);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const createAudienceLikeWindow = (display) => {
  const window = new BrowserWindow({
    ...display.bounds,
    frame: false,
    thickFrame: false,
    hasShadow: false,
    fullscreen: false,
    autoHideMenuBar: true,
    resizable: false,
    show: true,
    webPreferences: {
      backgroundThrottling: false
    }
  });
  window.setBounds(display.bounds, false);
  attachWindowDiagnostics(window, "audience");
  return window;
};

const createHostLikeWindow = () =>
  new BrowserWindow({
    width: 640,
    height: 360,
    x: 40,
    y: 40,
    show: true,
    webPreferences: {
      backgroundThrottling: false
    }
  });

const playProbe = async (window, filePath) => {
  const src = pathToFileURL(filePath).href;
  return window.webContents.executeJavaScript(`
    (() => {
      const video = document.getElementById("probe");
      video.pause();
      video.src = ${JSON.stringify(src)};
      video.load();
      return video.play().then(() => "playing", (error) => String(error));
    })()
  `);
};

app.whenReady().then(async () => {
  initAudienceDiagnostics(app.getPath("userData"));
  attachScreenDiagnostics(screen);

  const removed = [];
  screen.on("display-removed", (_event, display) => {
    removed.push({ id: display.id, at: Date.now() });
  });

  const primary = screen.getPrimaryDisplay();
  const displays = screen.getAllDisplays();
  const matrix = displays.map((display) => ({
    id: display.id,
    kind: classifyKind(display, primary.id),
    ...summarizeDisplay(display, primary.id)
  }));

  logDiagnostic("display-matrix:start", {
    playMs: PLAY_MS,
    gpuFeatureStatus: app.getGPUFeatureStatus(),
    matrix
  });

  console.log("Display matrix:");
  for (const row of matrix) {
    console.log(
      `  id=${row.id} kind=${row.kind} ${row.size.width}x${row.size.height} scale=${row.scaleFactor} internal=${row.internal} label=${row.label ?? ""}`
    );
  }

  const kinds = new Set(matrix.map((row) => row.kind));
  if (!kinds.has("additional-internal") && !kinds.has("additional-external") && !kinds.has("likely-wireless") && !kinds.has("additional-unknown")) {
    console.log("Cases (b) second physical display and (c) wireless display are unavailable in this session.");
  }

  for (const display of displays) {
    const kind = classifyKind(display, primary.id);
    const audience = createAudienceLikeWindow(display);
    const host = createHostLikeWindow();
    attachWindowDiagnostics(host, "host");
    await audience.loadFile(probePage);
    await host.loadFile(probePage);

    for (const filePath of karaokeFiles) {
      assert.equal(fs.existsSync(filePath), true, `missing ${filePath}`);
      const beforeRemoved = removed.length;
      logDiagnostic("display-matrix:cell-start", {
        kind,
        displayId: display.id,
        file: path.basename(path.dirname(filePath)),
        audience: snapshotWindow(audience, "audience"),
        host: snapshotWindow(host, "host")
      });
      const playResults = await Promise.all([playProbe(audience, filePath), playProbe(host, filePath)]);
      logDiagnostic("display-matrix:play-result", { kind, file: path.basename(path.dirname(filePath)), playResults });
      await wait(PLAY_MS);
      const displayLost = removed.length > beforeRemoved;
      logDiagnostic("display-matrix:cell-end", {
        kind,
        displayId: display.id,
        file: path.basename(path.dirname(filePath)),
        displayLost,
        remainingDisplays: screen.getAllDisplays().map((item) => item.id)
      });
      assert.equal(
        displayLost,
        false,
        `Windows lost a display while playing ${path.basename(path.dirname(filePath))} on display ${display.id} (${kind})`
      );
    }

    if (!audience.isDestroyed()) audience.destroy();
    if (!host.isDestroyed()) host.destroy();
  }

  console.log(
    `Matrix finished without display-removed. Covered kinds: ${[...kinds].join(", ") || "none"}. Log: audience-display-diagnostics.log in userData.`
  );
  app.quit();
}).catch((error) => {
  console.error(error);
  app.exit(1);
});

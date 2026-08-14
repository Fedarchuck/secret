const { mkdtemp, rm } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { _electron: electron } = require("playwright");

const projectRoot = path.resolve(__dirname, "..");
const defaultPackagedExe = path.join(projectRoot, "release", "win-unpacked", "PodstavnoeKaraoke.exe");
const fallbackPackagedExe = path.join(
  projectRoot,
  "release-zoom-verify",
  "packaged-app",
  "PodstavnoeKaraoke.exe"
);

const resolvePackagedExe = () => {
  const fromEnv = process.env.PACKAGED_EXE;
  if (fromEnv) return fromEnv;
  const { existsSync } = require("node:fs");
  if (existsSync(defaultPackagedExe)) return defaultPackagedExe;
  if (existsSync(fallbackPackagedExe)) return fallbackPackagedExe;
  throw new Error("Packaged executable not found. Build the Windows dir target first.");
};

const getHostUrl = (electronApp) =>
  electronApp.evaluate(async ({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed());
    if (!window) throw new Error("Host window is missing");
    return window.webContents.getURL();
  });

const waitForHostUrl = async (electronApp, pattern) => {
  const deadline = Date.now() + 8_000;
  let actual = "";
  while (Date.now() < deadline) {
    actual = await getHostUrl(electronApp);
    if (pattern.test(actual)) return actual;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Expected host URL ${pattern}, got ${actual}`);
};

const getHostZoomLevel = (electronApp) =>
  electronApp.evaluate(async ({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed());
    if (!window) throw new Error("Host window is missing");
    return window.webContents.getZoomLevel();
  });

const waitForHostZoomLevel = async (electronApp, expected) => {
  const deadline = Date.now() + 8_000;
  let actual;
  while (Date.now() < deadline) {
    actual = await getHostZoomLevel(electronApp);
    if (Object.is(actual, expected) || actual === expected) return actual;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Expected host zoomLevel ${expected}, got ${actual}`);
};

const launchHost = async (userDataPath, executablePath) => {
  const electronApp = await electron.launch({
    executablePath,
    args: executablePath ? [`--user-data-dir=${userDataPath}`] : [".", `--user-data-dir=${userDataPath}`],
    cwd: executablePath ? path.dirname(executablePath) : projectRoot
  });
  await electronApp.firstWindow();
  return electronApp;
};

const runZoomChecks = async (executablePath) => {
  const userDataPath = await mkdtemp(path.join(os.tmpdir(), "karaoke-host-zoom-"));
  try {
    const firstLaunch = await launchHost(userDataPath, executablePath);
    try {
      if (executablePath) {
        await waitForHostUrl(firstLaunch, /index\.html$/);
      }
      await waitForHostZoomLevel(firstLaunch, 1);
      await firstLaunch.evaluate(async ({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed());
        window.webContents.zoomLevel += 0.5;
        window.webContents.zoomLevel += 0.5;
      });
      await waitForHostZoomLevel(firstLaunch, 2);
      await new Promise((resolve) => setTimeout(resolve, 200));
    } finally {
      await firstLaunch.close();
    }

    const secondLaunch = await launchHost(userDataPath, executablePath);
    try {
      await waitForHostZoomLevel(secondLaunch, 2);
      await secondLaunch.evaluate(async ({ Menu, BrowserWindow }) => {
        const viewMenu = Menu.getApplicationMenu()?.items.find((item) => item.label === "View");
        const actualSize = viewMenu?.submenu?.items.find((item) => item.label === "Actual Size");
        const window = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed());
        actualSize?.click(undefined, window);
      });
      await waitForHostZoomLevel(secondLaunch, 1);
      await new Promise((resolve) => setTimeout(resolve, 200));
    } finally {
      await secondLaunch.close();
    }

    const thirdLaunch = await launchHost(userDataPath, executablePath);
    try {
      await waitForHostZoomLevel(thirdLaunch, 1);
    } finally {
      await thirdLaunch.close();
    }
  } finally {
    await rm(userDataPath, { recursive: true, force: true });
  }
};

(async () => {
  const mode = process.argv[2] === "packaged" ? "packaged" : "dev";
  if (mode === "packaged") {
    await runZoomChecks(resolvePackagedExe());
    console.log("Packaged host zoom: first launch is 1.0, saved zoom survives restart.");
    return;
  }

  await runZoomChecks(undefined);
  console.log("Host zoom: first launch is 1.0 (two Zoom In), saved zoom survives restart.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

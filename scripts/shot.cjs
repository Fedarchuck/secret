const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const out = process.argv[2] || path.join(__dirname, "shot.png");
const width = Number(process.argv[3] || 1600);
const height = Number(process.argv[4] || 900);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width,
    height,
    show: true,
    useContentSize: true,
    webPreferences: {
      backgroundThrottling: false,
      preload: path.join(__dirname, "..", "dist-electron", "electron", "preload.js")
    }
  });

  win.setMenuBarVisibility(false);
  await win.loadURL("http://127.0.0.1:5173/");
  win.show();
  win.focus();
  await wait(2500);

  const hoverX = Number(process.argv[5]);
  const hoverY = Number(process.argv[6]);
  if (Number.isFinite(hoverX) && Number.isFinite(hoverY)) {
    win.webContents.sendInputEvent({ type: "mouseMove", x: hoverX, y: hoverY });
    await wait(1200);
  }

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const image = await Promise.race([win.webContents.capturePage(), wait(4000)]);
    if (image && !image.isEmpty()) {
      fs.writeFileSync(out, image.toPNG());
      console.log("saved", out);
      app.exit(0);
      return;
    }
    await wait(1000);
  }

  console.log("capture failed");
  app.exit(1);
});

process.on("unhandledRejection", () => {});

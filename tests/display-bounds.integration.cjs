const { app, BrowserWindow, screen } = require("electron");
const assert = require("node:assert/strict");

app.whenReady().then(() => {
  const displays = screen.getAllDisplays();
  assert.ok(displays.length > 0, "Windows must expose at least one display");

  for (const display of displays) {
    const window = new BrowserWindow({
      ...display.bounds,
      frame: false,
      fullscreen: true,
      show: false
    });

    assert.deepEqual(window.getBounds(), display.bounds);
    console.log(
      `Display ${display.id}: x=${display.bounds.x}, y=${display.bounds.y}, ` +
      `${display.bounds.width}x${display.bounds.height} — bounds verified`
    );
    window.destroy();
  }

  console.log(`Verified ${displays.length} physical display(s).`);
  app.quit();
}).catch((error) => {
  console.error(error);
  app.exit(1);
});

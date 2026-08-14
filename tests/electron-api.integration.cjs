const { _electron: electron } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const electronApp = await electron.launch({ args: ["."] });

  try {
    const hostWindow = await electronApp.firstWindow();
    await hostWindow.waitForLoadState("domcontentloaded");

    const apiResult = await hostWindow.evaluate(async () => {
      const apiType = typeof window.electronAPI.getAudienceDisplays;
      const importApiType = typeof window.electronAPI.importContentPack;
      const openMoreSongsType = typeof window.electronAPI.openMoreSongs;
      const songs = await window.electronAPI.listSongs();
      const settings = await window.electronAPI.getAudienceDisplays();
      await window.electronAPI.setAudienceDisplay(settings.effectiveDisplayId);
      return {
        apiType,
        importApiType,
        openMoreSongsType,
        bundledSongIds: songs
          .filter((song) => song.source === "bundled")
          .map((song) => song.contentId),
        settings
      };
    });

    assert.equal(apiResult.apiType, "function");
    assert.equal(apiResult.importApiType, "function");
    assert.equal(apiResult.openMoreSongsType, "function");
    assert.ok(apiResult.bundledSongIds.length <= 3);
    assert.ok(
      apiResult.bundledSongIds.every((contentId) =>
        ["free:solo-01", "free:solo-02", "free:duo-01"].includes(contentId)
      )
    );
    assert.ok(apiResult.settings.displays.length >= 1);
    assert.equal(
      await hostWindow.getByRole("button", { name: "Импортировать пакет" }).isVisible(),
      true
    );
    assert.equal(
      await hostWindow.getByRole("button", { name: "Больше песен" }).isVisible(),
      true
    );

    for (const display of apiResult.settings.displays) {
      assert.equal(typeof display.id, "number");
      assert.equal(typeof display.bounds.x, "number");
      assert.equal(typeof display.bounds.y, "number");
      assert.equal(typeof display.bounds.width, "number");
      assert.equal(typeof display.bounds.height, "number");
      assert.equal(typeof display.size.width, "number");
      assert.equal(typeof display.size.height, "number");
      assert.equal(typeof display.scaleFactor, "number");
      assert.equal(typeof display.primary, "boolean");
    }

    const audienceWindowPromise = electronApp.waitForEvent("window");
    const openResult = await hostWindow.evaluate(() => window.electronAPI.openAudienceWindow());
    const audienceWindow = await audienceWindowPromise;
    assert.notEqual(audienceWindow, hostWindow);
    assert.match(audienceWindow.url(), /audience\.html/);

    const selectedDisplay = apiResult.settings.displays.find(
      (display) => display.id === apiResult.settings.effectiveDisplayId
    );
    assert.equal(openResult.actualDisplayId, selectedDisplay.id);
    assert.equal(openResult.windowBounds.x, selectedDisplay.bounds.x);
    assert.equal(openResult.windowBounds.y, selectedDisplay.bounds.y);
    assert.ok(Math.abs(openResult.windowBounds.width - selectedDisplay.bounds.width) <= 2);
    assert.ok(Math.abs(openResult.windowBounds.height - selectedDisplay.bounds.height) <= 2);

    console.log(
      `Electron API and separate Audience Window verified with ${apiResult.settings.displays.length} display(s).`
    );
  } finally {
    await electronApp.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

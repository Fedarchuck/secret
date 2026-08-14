const { _electron: electron } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const electronApp = await electron.launch({ args: ["."] });

  try {
    const hostWindow = await electronApp.firstWindow();
    await hostWindow.waitForLoadState("domcontentloaded");

    const song = await hostWindow.evaluate(async () => {
      const songs = await window.electronAPI.listSongs();
      return songs.find((candidate) => candidate.contentId === "free:solo-01");
    });
    assert.ok(song?.karaokeVideoUrl, "Free Pack solo-01 karaoke URL is available");

    const audienceWindowPromise = electronApp.waitForEvent("window");
    await hostWindow.evaluate(() => window.electronAPI.openAudienceWindow());
    const audienceWindow = await audienceWindowPromise;
    await audienceWindow.waitForLoadState("domcontentloaded");

    await hostWindow.evaluate((selectedSong) => {
      window.electronAPI.setAudienceState({
        screen: "intro",
        title: selectedSong.title,
        artist: selectedSong.artist,
        videoUrl: selectedSong.karaokeVideoUrl
      });
      const video = document.createElement("video");
      video.id = "integration-host-video";
      video.muted = true;
      video.preload = "auto";
      video.src = selectedSong.karaokeVideoUrl;
      document.body.append(video);
    }, song);

    for (let run = 1; run <= 10; run += 1) {
      await hostWindow.evaluate(
        ({ selectedSong, sessionId }) => {
          const video = document.querySelector("#integration-host-video");
          video.currentTime = 0;
          void video.play();
          window.electronAPI.setAudienceState({
            screen: "karaoke",
            sessionId,
            title: selectedSong.title,
            artist: selectedSong.artist,
            videoUrl: selectedSong.karaokeVideoUrl
          });
        },
        { selectedSong: song, sessionId: `integration-${run}-${Date.now()}` }
      );

      await Promise.all([
        hostWindow.waitForFunction(
          () => document.querySelector("#integration-host-video")?.currentTime > 0.2,
          null,
          { timeout: 10_000 }
        ),
        audienceWindow.waitForFunction(
          () => document.querySelector("video")?.currentTime > 0.2,
          null,
          { timeout: 10_000 }
        )
      ]);

      await Promise.all([
        hostWindow.waitForFunction(
          () => document.querySelector("#integration-host-video")?.ended === true,
          null,
          { timeout: 25_000 }
        ),
        audienceWindow.waitForFunction(
          () => document.querySelector("video")?.ended === true,
          null,
          { timeout: 25_000 }
        )
      ]);
    }

    const playbackState = await Promise.all([
      hostWindow.evaluate(() => {
        const video = document.querySelector("#integration-host-video");
        return { ended: video.ended, error: video.error?.code ?? null, duration: video.duration };
      }),
      audienceWindow.evaluate(() => {
        const video = document.querySelector("video");
        return { ended: video.ended, error: video.error?.code ?? null, duration: video.duration };
      })
    ]);
    playbackState.forEach((state) => {
      assert.equal(state.ended, true);
      assert.equal(state.error, null);
      assert.ok(Math.abs(state.duration - song.duration) <= 0.5);
    });

    console.log("Host and Audience completed Free Pack solo-01 ten times without media errors.");
  } finally {
    await electronApp.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

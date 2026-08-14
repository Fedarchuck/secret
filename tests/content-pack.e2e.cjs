const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { createWriteStream } = require("node:fs");
const { mkdtemp, rm } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { _electron: electron } = require("playwright");
const yazl = require("yazl");
const {
  importContentPack
} = require("../dist-electron/electron/content-pack-import.js");

const projectRoot = path.resolve(__dirname, "..");
const fakeMp4 = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);

const createKpack = (filePath) =>
  new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    zip.addBuffer(
      Buffer.from(
        JSON.stringify({
          formatVersion: 1,
          id: "e2e-pack",
          name: "E2E package",
          version: "1.0.0",
          songs: [
            {
              id: "e2e-song",
              title: "E2E song",
              artist: "Test",
              modes: [1],
              duration: 2,
              segments: { "1": [{ microphone: 1, start: 0, end: 2 }] },
              files: {
                karaoke: {
                  path: "songs/e2e-song/karaoke.mp4",
                  size: fakeMp4.length,
                  sha256: createHash("sha256").update(fakeMp4).digest("hex")
                }
              }
            }
          ]
        })
      ),
      "manifest.json"
    );
    zip.addBuffer(fakeMp4, "songs/e2e-song/karaoke.mp4");
    const output = createWriteStream(filePath);
    output.once("close", resolve);
    output.once("error", reject);
    zip.outputStream.once("error", reject).pipe(output);
    zip.end();
  });

const inspectImportedSong = async (userDataPath) => {
  const electronApp = await electron.launch({
    args: [".", `--user-data-dir=${userDataPath}`],
    cwd: projectRoot
  });
  try {
    const hostWindow = await electronApp.firstWindow();
    await hostWindow.waitForLoadState("domcontentloaded");
    const found = await hostWindow.evaluate(async () => {
      const songs = await window.electronAPI.listSongs();
      const song = songs.find((candidate) => candidate.contentId === "e2e-pack:e2e-song");
      return Boolean(song?.karaokeVideoUrl && song.source === "imported");
    });
    return { found };
  } finally {
    await electronApp.close();
  }
};

(async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "karaoke-content-e2e-"));
  const userDataPath = path.join(root, "user-data");
  const packagePath = path.join(root, "e2e.kpack");
  try {
    await createKpack(packagePath);
    const imported = await importContentPack(packagePath, userDataPath);
    assert.equal(imported.status, "imported");

    const firstLaunch = await inspectImportedSong(userDataPath);
    assert.deepEqual(firstLaunch, { found: true });

    const secondLaunch = await inspectImportedSong(userDataPath);
    assert.deepEqual(secondLaunch, { found: true });

    console.log("Imported package survived Electron restart in the unified library.");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

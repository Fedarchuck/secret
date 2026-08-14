const assert = require("node:assert/strict");
const { mkdtemp, mkdir, readFile, rm, stat, writeFile } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { buildPack } = require("../scripts/build-pack.cjs");
const { importContentPack } = require("../dist-electron/electron/content-pack-import.js");
const { listLibrarySongs } = require("../dist-electron/electron/content-library.js");

const fakeMp4 = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);

const createSource = async (root, includeVideo = true, packId = "builder-test-pack") => {
  const sourceDirectory = path.join(root, "source");
  const songDirectory = path.join(sourceDirectory, "songs", "source-song");
  await mkdir(songDirectory, { recursive: true });
  await writeFile(
    path.join(sourceDirectory, "pack.json"),
    JSON.stringify({
      packId,
      name: "Проверка сборщика",
      version: "1.0.0",
      songs: ["source-song"]
    })
  );
  await writeFile(
    path.join(songDirectory, "metadata.json"),
    JSON.stringify({
      id: "source-song",
      title: "Песня из сборщика",
      artist: "DEV",
      modes: [1],
      duration: 2,
      segments: {
        "1": [{ microphone: 1, start: 0, end: 2 }]
      }
    })
  );
  const videoPath = path.join(songDirectory, "karaoke.mp4");
  if (includeVideo) {
    await writeFile(videoPath, fakeMp4);
  }
  return { sourceDirectory, videoPath };
};

test("build-pack creates an importable self-contained package", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "karaoke-builder-"));
  const outputPath = path.join(root, "output", "test.kpack");
  const userDataPath = path.join(root, "user-data");
  try {
    const { sourceDirectory, videoPath } = await createSource(root);
    const result = await buildPack({ sourceDirectory, outputPath, readDuration: async () => 2 });
    assert.equal(result.manifest.id, "builder-test-pack");
    assert.equal(result.manifest.songs[0].files.karaoke.size, (await stat(videoPath)).size);
    assert.match(result.manifest.songs[0].files.karaoke.sha256, /^[a-f0-9]{64}$/);

    const imported = await importContentPack(outputPath, userDataPath);
    assert.equal(imported.status, "imported");
    const [song] = await listLibrarySongs({
      bundledPackDirectory: path.join(root, "no-bundled-songs"),
      userDataPath
    });
    assert.equal(song.contentId, "builder-test-pack:source-song");
    assert.equal(song.hasKaraokeVideo, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("build-pack rejects an incomplete source without leaving output", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "karaoke-builder-invalid-"));
  const outputPath = path.join(root, "output.kpack");
  try {
    const { sourceDirectory } = await createSource(root, false);
    await assert.rejects(buildPack({ sourceDirectory, outputPath }), /отсутствует обязательный karaoke\.mp4/);
    await assert.rejects(readFile(outputPath), /ENOENT/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("build-pack allows reserved free ID only for a bundled build", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "karaoke-builder-free-"));
  const outputPath = path.join(root, "free.kpack");
  try {
    const { sourceDirectory } = await createSource(root, true, "free");
    await assert.rejects(
      buildPack({ sourceDirectory, outputPath, readDuration: async () => 2 }),
      /зарезервированный/
    );
    const result = await buildPack({
      sourceDirectory,
      outputPath,
      allowBundledPackId: true,
      readDuration: async () => 2
    });
    assert.equal(result.manifest.id, "free");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("build-pack rejects metadata that disagrees with video duration", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "karaoke-builder-duration-"));
  try {
    const { sourceDirectory } = await createSource(root);
    await assert.rejects(
      buildPack({
        sourceDirectory,
        outputPath: path.join(root, "output.kpack"),
        readDuration: async () => 3
      }),
      /Длительность.*не совпадает/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

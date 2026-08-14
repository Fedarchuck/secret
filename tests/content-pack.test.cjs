const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { createWriteStream } = require("node:fs");
const { mkdtemp, mkdir, readdir, rm, writeFile } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const yazl = require("yazl");
const {
  importContentPack,
  getContentPacksDirectory
} = require("../dist-electron/electron/content-pack-import.js");
const {
  listLibrarySongs,
  resolveLibraryMediaPath
} = require("../dist-electron/electron/content-library.js");
const {
  isSafePackPath,
  parseContentPackManifest
} = require("../dist-electron/electron/content-pack-validation.js");

const fakeMp4 = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const fakeMp4Sha256 = createHash("sha256").update(fakeMp4).digest("hex");

const createManifest = (overrides = {}) => ({
  formatVersion: 1,
  id: "test-pack",
  name: "Тестовый пакет",
  version: "1.0.0",
  songs: [
    {
      id: "test-song",
      title: "Тестовая песня",
      artist: "Тест",
      modes: [1],
      duration: 2,
      segments: {
        "1": [{ microphone: 1, start: 0, end: 2 }]
      },
      files: {
        karaoke: {
          path: "songs/test-song/karaoke.mp4",
          size: fakeMp4.length,
          sha256: fakeMp4Sha256
        }
      }
    }
  ],
  ...overrides
});

const createKpack = (filePath, manifest, includeMedia = true) =>
  new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    zip.addBuffer(Buffer.from(JSON.stringify(manifest)), "manifest.json");
    if (includeMedia) {
      zip.addBuffer(fakeMp4, "songs/test-song/karaoke.mp4");
    }
    const output = createWriteStream(filePath);
    output.once("close", resolve);
    output.once("error", reject);
    zip.outputStream.once("error", reject).pipe(output);
    zip.end();
  });

test("validates manifest version, song metadata and safe relative paths", () => {
  const manifest = parseContentPackManifest(createManifest());
  assert.equal(manifest.id, "test-pack");
  assert.equal(manifest.songs[0].modes[0], 1);
  assert.equal(isSafePackPath("songs/test/karaoke.mp4"), true);
  assert.equal(isSafePackPath("../outside.mp4"), false);
  assert.equal(isSafePackPath("songs\\outside.mp4"), false);
  assert.throws(
    () => parseContentPackManifest(createManifest({ formatVersion: 99 })),
    /не поддерживается/
  );
  assert.throws(
    () => parseContentPackManifest(createManifest({ id: "free" })),
    /зарезервированный/
  );
  assert.equal(
    parseContentPackManifest(createManifest({ id: "free" }), {
      allowBundledPackId: true
    }).id,
    "free"
  );
});

test("loads the bundled free source pack into the unified library", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "karaoke-free-pack-"));
  const bundledPackDirectory = path.join(root, "free-pack");
  const songDirectory = path.join(bundledPackDirectory, "songs", "solo-01");
  try {
    await mkdir(songDirectory, { recursive: true });
    await writeFile(
      path.join(bundledPackDirectory, "pack.json"),
      JSON.stringify({
        packId: "free",
        name: "Бесплатные песни",
        version: "1.0.0",
        songs: ["solo-01"]
      })
    );
    await writeFile(
      path.join(songDirectory, "metadata.json"),
      JSON.stringify({
        id: "solo-01",
        title: "Free song",
        artist: "Test",
        modes: [1],
        duration: 2,
        segments: { "1": [{ microphone: 1, start: 0, end: 2 }] }
      })
    );
    await writeFile(path.join(songDirectory, "karaoke.mp4"), fakeMp4);

    const [song] = await listLibrarySongs({
      bundledPackDirectory,
      userDataPath: path.join(root, "user-data")
    });
    assert.equal(song.contentId, "free:solo-01");
    assert.equal(song.packId, "free");
    assert.equal(song.packName, "Бесплатные песни");
    assert.equal(song.packVersion, "1.0.0");
    assert.equal(song.source, "bundled");
    assert.equal(song.hasKaraokeVideo, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("installs atomically, persists in the unified library and avoids duplicates", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "karaoke-pack-test-"));
  const userDataPath = path.join(root, "user-data");
  const packagePath = path.join(root, "test.kpack");
  await createKpack(packagePath, createManifest());

  try {
    const imported = await importContentPack(packagePath, userDataPath);
    assert.equal(imported.status, "imported");
    assert.equal(imported.songCount, 1);

    const songs = await listLibrarySongs({
      bundledPackDirectory: path.join(root, "missing-bundled-content"),
      userDataPath
    });
    assert.equal(songs.length, 1);
    assert.equal(songs[0].contentId, "test-pack:test-song");
    assert.equal(songs[0].source, "imported");
    assert.match(songs[0].karaokeVideoUrl, /^karaoke:\/\/media\/video\?/);
    assert.ok(
      await resolveLibraryMediaPath(
        {
          bundledPackDirectory: path.join(root, "missing-bundled-content"),
          userDataPath
        },
        songs[0].contentId
      )
    );

    const repeated = await importContentPack(packagePath, userDataPath);
    assert.equal(repeated.status, "already-installed");
    assert.deepEqual(await readdir(getContentPacksDirectory(userDataPath)), ["test-pack"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects incomplete and conflicting packages without a partial installation", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "karaoke-pack-invalid-"));
  const userDataPath = path.join(root, "user-data");
  const validPath = path.join(root, "valid.kpack");
  const incompletePath = path.join(root, "incomplete.kpack");
  const corruptedPath = path.join(root, "corrupted.kpack");
  const updatePath = path.join(root, "update.kpack");

  try {
    await createKpack(incompletePath, createManifest(), false);
    await assert.rejects(
      importContentPack(incompletePath, userDataPath),
      /отсутствует обязательный файл/
    );

    const corruptedManifest = createManifest();
    corruptedManifest.songs[0].files.karaoke.sha256 = "0".repeat(64);
    await createKpack(corruptedPath, corruptedManifest);
    await assert.rejects(importContentPack(corruptedPath, userDataPath), /Контрольная сумма/);

    await createKpack(validPath, createManifest());
    await importContentPack(validPath, userDataPath);
    await createKpack(updatePath, createManifest({ version: "2.0.0" }));
    await assert.rejects(importContentPack(updatePath, userDataPath), /Обновление.*не поддерживается/);

    const entries = await readdir(getContentPacksDirectory(userDataPath));
    assert.deepEqual(entries, ["test-pack"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

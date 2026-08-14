const { spawn } = require("node:child_process");
const { createReadStream, createWriteStream } = require("node:fs");
const { createHash } = require("node:crypto");
const { access, mkdir, open, readFile, rename, rm, stat } = require("node:fs/promises");
const path = require("node:path");
const ffprobePath = require("ffprobe-static").path;
const yazl = require("yazl");
const {
  parseContentPackManifest
} = require("../dist-electron/electron/content-pack-validation.js");

const projectRoot = path.resolve(__dirname, "..");
const defaultOutputDirectory = path.join(projectRoot, "pack-builds");
const songDirectoryPattern = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

const fail = (message) => {
  throw new Error(message);
};

const readJson = async (filePath, label) => {
  let raw;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") fail(`${label} не найден: ${filePath}`);
    throw error;
  }
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    fail(`${label} содержит некорректный JSON: ${filePath}`);
  }
};

const assertExactKeys = (value, keys, label) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(`${label} должен содержать JSON-объект.`);
  }
  const allowed = new Set(keys);
  const unknown = Object.keys(value).find((key) => !allowed.has(key));
  if (unknown) fail(`${label}: неизвестное поле «${unknown}».`);
};

const fileExists = async (filePath) => {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
};

const calculateSha256 = async (filePath) => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
};

const describeFile = async (filePath, archivePath) => {
  const fileStats = await stat(filePath);
  if (!fileStats.isFile() || fileStats.size <= 0) fail(`Файл пуст или недоступен: ${filePath}`);
  return {
    path: archivePath,
    size: fileStats.size,
    sha256: await calculateSha256(filePath)
  };
};

const assertMp4 = async (filePath) => {
  const handle = await open(filePath, "r");
  try {
    const header = Buffer.alloc(12);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    if (bytesRead < 8 || header.subarray(4, 8).toString("ascii") !== "ftyp") {
      fail(`Файл не имеет корректного MP4-заголовка: ${filePath}`);
    }
  } finally {
    await handle.close();
  }
};

const readMediaDuration = (filePath) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      ffprobePath,
      ["-v", "error", "-show_entries", "format=duration", "-of", "json", filePath],
      { windowsHide: true }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code !== 0) {
        reject(new Error(`ffprobe не смог прочитать ${filePath}: ${stderr.trim()}`));
        return;
      }
      try {
        const duration = Number(JSON.parse(stdout).format?.duration);
        if (!Number.isFinite(duration) || duration <= 0) throw new Error("duration отсутствует");
        resolve(duration);
      } catch (error) {
        reject(new Error(`Не удалось определить длительность ${filePath}: ${error.message}`));
      }
    });
  });

const writeArchive = (outputPath, manifest, mediaFiles) =>
  new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    const output = createWriteStream(outputPath, { flags: "wx" });
    output.once("close", resolve);
    output.once("error", reject);
    zip.outputStream.once("error", reject).pipe(output);
    zip.addBuffer(Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`), "manifest.json");
    mediaFiles.forEach(({ sourcePath, archivePath }) => {
      zip.addFile(sourcePath, archivePath, { compress: false });
    });
    zip.end();
  });

const loadSourcePack = async (
  sourceDirectory,
  { allowBundledPackId = false, readDuration = readMediaDuration } = {}
) => {
  const sourceManifestPath = path.join(sourceDirectory, "pack.json");
  const sourceManifest = await readJson(sourceManifestPath, "pack.json");
  assertExactKeys(sourceManifest, ["packId", "name", "version", "songs"], "pack.json");
  if (!Array.isArray(sourceManifest.songs) || sourceManifest.songs.length === 0) {
    fail("pack.json: songs должен содержать хотя бы одну папку песни.");
  }
  if (
    sourceManifest.songs.some(
      (folder) =>
        typeof folder !== "string" ||
        !songDirectoryPattern.test(folder) ||
        path.basename(folder) !== folder
    )
  ) {
    fail("pack.json: каждый элемент songs должен быть безопасным именем папки.");
  }
  if (new Set(sourceManifest.songs.map((folder) => folder.toLowerCase())).size !== sourceManifest.songs.length) {
    fail("pack.json: папки песен не должны повторяться.");
  }

  const mediaFiles = [];
  const songs = [];
  for (const folder of sourceManifest.songs) {
    const songDirectory = path.join(sourceDirectory, "songs", folder);
    const metadata = await readJson(path.join(songDirectory, "metadata.json"), `metadata.json песни ${folder}`);
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
      fail(`metadata.json песни ${folder} должен содержать объект.`);
    }
    if (metadata.id !== folder) {
      fail(`ID песни «${String(metadata.id)}» должен совпадать с именем папки «${folder}».`);
    }

    const karaokeSourcePath = path.join(songDirectory, "karaoke.mp4");
    if (!(await fileExists(karaokeSourcePath))) {
      fail(`У песни «${folder}» отсутствует обязательный karaoke.mp4.`);
    }
    await assertMp4(karaokeSourcePath);
    const mediaDuration = await readDuration(karaokeSourcePath);
    if (
      typeof metadata.duration !== "number" ||
      Math.abs(mediaDuration - metadata.duration) > 0.5
    ) {
      fail(
        `Длительность песни «${folder}» не совпадает: metadata.json=${String(
          metadata.duration
        )} сек., karaoke.mp4=${mediaDuration.toFixed(2)} сек.`
      );
    }
    const karaokeArchivePath = `songs/${folder}/karaoke.mp4`;
    const files = {
      karaoke: await describeFile(karaokeSourcePath, karaokeArchivePath)
    };
    mediaFiles.push({ sourcePath: karaokeSourcePath, archivePath: karaokeArchivePath });

    const coverSourcePath = path.join(songDirectory, "cover.jpg");
    if (await fileExists(coverSourcePath)) {
      const coverArchivePath = `songs/${folder}/cover.jpg`;
      files.cover = await describeFile(coverSourcePath, coverArchivePath);
      mediaFiles.push({ sourcePath: coverSourcePath, archivePath: coverArchivePath });
    }
    songs.push({ ...metadata, files });
  }

  const manifest = parseContentPackManifest(
    {
      formatVersion: 1,
      id: sourceManifest.packId,
      name: sourceManifest.name,
      version: sourceManifest.version,
      songs
    },
    { allowBundledPackId }
  );
  return { manifest, mediaFiles };
};

const buildPack = async ({
  sourceDirectory,
  outputPath,
  force = false,
  allowBundledPackId = false,
  readDuration
}) => {
  const resolvedSourceDirectory = path.resolve(sourceDirectory);
  const { manifest, mediaFiles } = await loadSourcePack(resolvedSourceDirectory, {
    allowBundledPackId,
    ...(readDuration ? { readDuration } : {})
  });
  const safeVersion = manifest.version.replace(/[^a-z0-9._-]+/gi, "-");
  const resolvedOutputPath = path.resolve(
    outputPath ?? path.join(defaultOutputDirectory, `${manifest.id}-${safeVersion}.kpack`)
  );
  if (path.extname(resolvedOutputPath).toLowerCase() !== ".kpack") {
    fail("Выходной файл должен иметь расширение .kpack.");
  }
  await mkdir(path.dirname(resolvedOutputPath), { recursive: true });
  if (!force && (await fileExists(resolvedOutputPath))) {
    fail(`Файл уже существует: ${resolvedOutputPath}\nИспользуйте --force для перезаписи.`);
  }

  const temporaryPath = `${resolvedOutputPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    await writeArchive(temporaryPath, manifest, mediaFiles);
    if (force) await rm(resolvedOutputPath, { force: true });
    await rename(temporaryPath, resolvedOutputPath);
  } finally {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
  }

  return {
    outputPath: resolvedOutputPath,
    manifest
  };
};

const parseArguments = (argumentsList) => {
  let sourceDirectory;
  let outputPath;
  let force = false;
  let allowBundledPackId = false;
  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index];
    if (argument === "--output" || argument === "-o") {
      outputPath = argumentsList[++index];
      if (!outputPath) fail("После --output нужно указать путь к файлу.");
    } else if (argument === "--force") {
      force = true;
    } else if (argument === "--bundled") {
      allowBundledPackId = true;
    } else if (!sourceDirectory) {
      sourceDirectory = argument;
    } else {
      fail(`Неизвестный аргумент: ${argument}`);
    }
  }
  if (!sourceDirectory) {
    fail(
      "Использование: npm run build-pack -- <папка-источник> [--output <файл.kpack>] [--force] [--bundled]"
    );
  }
  return { sourceDirectory, outputPath, force, allowBundledPackId };
};

if (require.main === module) {
  buildPack(parseArguments(process.argv.slice(2)))
    .then(({ outputPath, manifest }) => {
      console.log(`Пакет собран: ${outputPath}`);
      console.log(`ID: ${manifest.id}; версия: ${manifest.version}; песен: ${manifest.songs.length}`);
    })
    .catch((error) => {
      console.error(`Ошибка сборки пакета: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    });
}

module.exports = {
  buildPack,
  loadSourcePack
};

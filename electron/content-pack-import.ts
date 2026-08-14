import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createHash, randomUUID } from "node:crypto";
import yauzl, { type Entry, type ZipFile } from "yauzl";
import type { ContentPackManifest, ImportPackResult } from "../shared/content-pack";
import {
  ContentPackValidationError,
  isSafePackPath,
  parseContentPackManifest
} from "./content-pack-validation";

const MANIFEST_PATH = "manifest.json";
const MAX_ARCHIVE_SIZE = 8 * 1024 * 1024 * 1024;
const MAX_UNCOMPRESSED_SIZE = 8 * 1024 * 1024 * 1024;
const MAX_SINGLE_FILE_SIZE = 4 * 1024 * 1024 * 1024;
const MAX_MANIFEST_SIZE = 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 2_000;
const MAX_COMPRESSION_RATIO = 200;

type InspectedArchive = {
  manifest: ContentPackManifest;
  files: Set<string>;
};

const openZip = (filePath: string): Promise<ZipFile> =>
  new Promise((resolve, reject) => {
    yauzl.open(
      filePath,
      {
        autoClose: true,
        lazyEntries: true,
        decodeStrings: true,
        strictFileNames: true,
        validateEntrySizes: true
      },
      (error, zipFile) => {
        if (error || !zipFile) reject(error ?? new Error("Не удалось открыть архив."));
        else resolve(zipFile);
      }
    );
  });

const openEntryStream = (zipFile: ZipFile, entry: Entry): Promise<Readable> =>
  new Promise((resolve, reject) => {
    zipFile.openReadStream(entry, (error, stream) => {
      if (error || !stream) reject(error ?? new Error("Не удалось прочитать файл архива."));
      else resolve(stream);
    });
  });

const readSmallEntry = async (zipFile: ZipFile, entry: Entry, limit: number): Promise<Buffer> => {
  if (entry.uncompressedSize > limit) {
    throw new ContentPackValidationError("manifest.json слишком большой.");
  }
  const stream = await openEntryStream(zipFile, entry);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) {
      stream.destroy();
      throw new ContentPackValidationError("manifest.json слишком большой.");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
};

const inspectArchive = async (filePath: string): Promise<InspectedArchive> => {
  const archiveStats = await stat(filePath);
  if (!archiveStats.isFile() || archiveStats.size <= 0 || archiveStats.size > MAX_ARCHIVE_SIZE) {
    throw new ContentPackValidationError("Файл пакета пуст, недоступен или слишком большой.");
  }

  const zipFile = await openZip(filePath);
  return new Promise<InspectedArchive>((resolve, reject) => {
    let settled = false;
    let entryCount = 0;
    let totalUncompressedSize = 0;
    let rawManifest: Buffer | null = null;
    const files = new Set<string>();
    const lowerCaseNames = new Set<string>();

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      zipFile.close();
      reject(error);
    };

    zipFile.on("error", fail);
    zipFile.on("entry", (entry: Entry) => {
      void (async () => {
        entryCount += 1;
        if (entryCount > MAX_ARCHIVE_ENTRIES) {
          throw new ContentPackValidationError("В пакете слишком много файлов.");
        }
        if ((entry.generalPurposeBitFlag & 0x1) !== 0) {
          throw new ContentPackValidationError("Зашифрованные файлы в пакетах не поддерживаются.");
        }
        if (
          !Number.isSafeInteger(entry.uncompressedSize) ||
          entry.uncompressedSize < 0 ||
          entry.uncompressedSize > MAX_SINGLE_FILE_SIZE
        ) {
          throw new ContentPackValidationError(`Файл «${entry.fileName}» слишком большой.`);
        }
        if (
          entry.uncompressedSize > MAX_MANIFEST_SIZE &&
          entry.uncompressedSize / Math.max(entry.compressedSize, 1) > MAX_COMPRESSION_RATIO
        ) {
          throw new ContentPackValidationError(`Файл «${entry.fileName}» имеет небезопасную степень сжатия.`);
        }
        totalUncompressedSize += entry.uncompressedSize;
        if (totalUncompressedSize > MAX_UNCOMPRESSED_SIZE) {
          throw new ContentPackValidationError("Распакованный пакет превышает допустимый размер.");
        }

        const isDirectory = entry.fileName.endsWith("/");
        const checkName = isDirectory ? entry.fileName.slice(0, -1) : entry.fileName;
        if (!isSafePackPath(checkName)) {
          throw new ContentPackValidationError(`Небезопасный путь в пакете: «${entry.fileName}».`);
        }
        if (isDirectory) {
          zipFile.readEntry();
          return;
        }

        const lowerCaseName = entry.fileName.toLowerCase();
        if (lowerCaseNames.has(lowerCaseName)) {
          throw new ContentPackValidationError(`Путь «${entry.fileName}» встречается в пакете повторно.`);
        }
        lowerCaseNames.add(lowerCaseName);
        files.add(entry.fileName);

        if (entry.fileName === MANIFEST_PATH) {
          rawManifest = await readSmallEntry(zipFile, entry, MAX_MANIFEST_SIZE);
        }
        zipFile.readEntry();
      })().catch(fail);
    });
    zipFile.on("end", () => {
      if (settled) return;
      try {
        if (!rawManifest) throw new ContentPackValidationError("В пакете отсутствует manifest.json.");
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawManifest.toString("utf8"));
        } catch {
          throw new ContentPackValidationError("manifest.json содержит некорректный JSON.");
        }
        const manifest = parseContentPackManifest(parsed);
        const expectedFiles = new Set([
          MANIFEST_PATH,
          ...manifest.songs.flatMap((song) => [
            song.files.karaoke.path,
            ...(song.files.cover ? [song.files.cover.path] : [])
          ])
        ]);
        const missingFile = [...expectedFiles].find((expected) => !files.has(expected));
        if (missingFile) {
          throw new ContentPackValidationError(`В пакете отсутствует обязательный файл «${missingFile}».`);
        }
        const unexpectedFile = [...files].find((file) => !expectedFiles.has(file));
        if (unexpectedFile) {
          throw new ContentPackValidationError(`Пакет содержит неописанный файл «${unexpectedFile}».`);
        }
        settled = true;
        resolve({ manifest, files });
      } catch (error) {
        fail(error);
      }
    });
    zipFile.readEntry();
  });
};

const resolveInside = (root: string, relativePath: string) => {
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(root, ...relativePath.split("/"));
  if (!target.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new ContentPackValidationError(`Небезопасный путь «${relativePath}».`);
  }
  return target;
};

const extractArchive = async (filePath: string, destination: string, expectedFiles: Set<string>) => {
  const zipFile = await openZip(filePath);
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      zipFile.close();
      reject(error);
    };
    zipFile.on("error", fail);
    zipFile.on("entry", (entry: Entry) => {
      void (async () => {
        if (entry.fileName.endsWith("/")) {
          zipFile.readEntry();
          return;
        }
        if (!expectedFiles.has(entry.fileName)) {
          throw new ContentPackValidationError(`Неожиданный файл «${entry.fileName}».`);
        }
        const target = resolveInside(destination, entry.fileName);
        await mkdir(path.dirname(target), { recursive: true });
        const stream = await openEntryStream(zipFile, entry);
        await pipeline(stream, createWriteStream(target, { flags: "wx" }));
        zipFile.readEntry();
      })().catch(fail);
    });
    zipFile.on("end", () => {
      if (settled) return;
      settled = true;
      resolve();
    });
    zipFile.readEntry();
  });
};

const calculateSha256 = async (filePath: string) => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
};

const verifyInstalledFiles = async (manifest: ContentPackManifest, directory: string) => {
  const files = manifest.songs.flatMap((song) => [
    { ...song.files.karaoke, mediaType: "karaoke" as const },
    ...(song.files.cover ? [{ ...song.files.cover, mediaType: "cover" as const }] : [])
  ]);
  for (const file of files) {
    const filePath = resolveInside(directory, file.path);
    const fileStats = await stat(filePath);
    if (!fileStats.isFile() || fileStats.size !== file.size) {
      throw new ContentPackValidationError(`Размер файла «${file.path}» не совпадает с manifest.json.`);
    }
    if ((await calculateSha256(filePath)) !== file.sha256) {
      throw new ContentPackValidationError(`Контрольная сумма файла «${file.path}» не совпадает.`);
    }
    if (file.mediaType === "karaoke") {
      const handle = await open(filePath, "r");
      try {
        const header = Buffer.alloc(12);
        const { bytesRead } = await handle.read(header, 0, header.length, 0);
        if (bytesRead < 8 || header.subarray(4, 8).toString("ascii") !== "ftyp") {
          throw new ContentPackValidationError(`Файл «${file.path}» не является корректным MP4.`);
        }
      } finally {
        await handle.close();
      }
    }
  }
};

export const getContentPacksDirectory = (userDataPath: string) =>
  path.join(userDataPath, "content-packs");

export const readInstalledManifest = async (packDirectory: string): Promise<ContentPackManifest> => {
  const raw = await readFile(path.join(packDirectory, MANIFEST_PATH), "utf8");
  return parseContentPackManifest(JSON.parse(raw) as unknown);
};

export const importContentPack = async (
  filePath: string,
  userDataPath: string
): Promise<Exclude<ImportPackResult, { status: "cancelled" | "error" }>> => {
  const inspected = await inspectArchive(filePath);
  const packsDirectory = getContentPacksDirectory(userDataPath);
  const targetDirectory = path.join(packsDirectory, inspected.manifest.id);
  const stagingDirectory = path.join(packsDirectory, `.staging-${randomUUID()}`);
  await mkdir(packsDirectory, { recursive: true });

  try {
    try {
      const installed = await readInstalledManifest(targetDirectory);
      if (installed.id === inspected.manifest.id && installed.version === inspected.manifest.version) {
        return {
          status: "already-installed",
          packId: installed.id,
          packName: installed.name,
          packVersion: installed.version,
          songCount: installed.songs.length
        };
      }
      throw new ContentPackValidationError(
        `Пакет «${installed.name}» уже установлен в версии ${installed.version}. ` +
          `Обновление до версии ${inspected.manifest.version} пока не поддерживается.`
      );
    } catch (error) {
      if (error instanceof ContentPackValidationError) throw error;
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }

    await mkdir(stagingDirectory, { recursive: false });
    await extractArchive(filePath, stagingDirectory, inspected.files);
    await verifyInstalledFiles(inspected.manifest, stagingDirectory);

    const extractedManifest = await readInstalledManifest(stagingDirectory);
    if (JSON.stringify(extractedManifest) !== JSON.stringify(inspected.manifest)) {
      throw new ContentPackValidationError("manifest.json изменился во время импорта.");
    }
    await writeFile(
      path.join(stagingDirectory, MANIFEST_PATH),
      `${JSON.stringify(extractedManifest, null, 2)}\n`,
      "utf8"
    );

    try {
      await rename(stagingDirectory, targetDirectory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const installed = await readInstalledManifest(targetDirectory);
      if (installed.version !== inspected.manifest.version) throw error;
      return {
        status: "already-installed",
        packId: installed.id,
        packName: installed.name,
        packVersion: installed.version,
        songCount: installed.songs.length
      };
    }

    return {
      status: "imported",
      packId: inspected.manifest.id,
      packName: inspected.manifest.name,
      packVersion: inspected.manifest.version,
      songCount: inspected.manifest.songs.length
    };
  } finally {
    await rm(stagingDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
};

export const toImportErrorMessage = (error: unknown) => {
  if (error instanceof ContentPackValidationError) return error.message;
  if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
    return "Файл пакета или один из его файлов не найден.";
  }
  return "Не удалось импортировать пакет. Файл повреждён или имеет неподдерживаемый формат.";
};

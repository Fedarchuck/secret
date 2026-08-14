import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  BUNDLED_PACK_ID,
  createContentId,
  type ContentPackManifest,
  type LibrarySong,
  type SongMetadata
} from "../shared/content-pack";
import { getContentPacksDirectory, readInstalledManifest } from "./content-pack-import";
import { parseContentPackManifest } from "./content-pack-validation";

type LibraryPaths = {
  bundledPackDirectory: string;
  userDataPath: string;
};

type ResolvedLibrarySong = {
  song: LibrarySong;
  karaokePath: string | null;
};

type BundledPackSource = {
  packId: typeof BUNDLED_PACK_ID;
  name: string;
  version: string;
  songs: string[];
};

const songFolderPattern = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

const fileExists = async (filePath: string) => {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
};

const parseBundledMetadata = (value: unknown, folder: string): SongMetadata => {
  const manifest = parseContentPackManifest({
    formatVersion: 1,
    id: "bundled-validation",
    name: "Bundled validation",
    version: "1",
    songs: [
      {
        ...(value && typeof value === "object" ? value : {}),
        files: {
          karaoke: {
            path: `songs/${folder}/karaoke.mp4`,
            size: 1,
            sha256: "0".repeat(64)
          }
        }
      }
    ]
  });
  const [{ files: _files, ...metadata }] = manifest.songs;
  return metadata;
};

const isIncompleteBundledMetadata = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const metadata = value as Record<string, unknown>;
  return metadata.title === "" || metadata.artist === "" || metadata.duration === 0;
};

const parseBundledPackSource = (value: unknown): BundledPackSource => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("pack.json встроенного пакета должен содержать объект.");
  }
  const source = value as Record<string, unknown>;
  const unknownKey = Object.keys(source).find(
    (key) => !["packId", "name", "version", "songs"].includes(key)
  );
  if (unknownKey) throw new Error(`pack.json: неизвестное поле «${unknownKey}».`);
  if (source.packId !== BUNDLED_PACK_ID) {
    throw new Error(`Встроенный пакет должен иметь ID «${BUNDLED_PACK_ID}».`);
  }
  if (typeof source.name !== "string" || !source.name.trim()) {
    throw new Error("pack.json: отсутствует название пакета.");
  }
  if (typeof source.version !== "string" || !source.version.trim()) {
    throw new Error("pack.json: отсутствует версия пакета.");
  }
  if (
    !Array.isArray(source.songs) ||
    source.songs.length === 0 ||
    source.songs.some((folder) => typeof folder !== "string" || !songFolderPattern.test(folder)) ||
    new Set(source.songs).size !== source.songs.length
  ) {
    throw new Error("pack.json: songs должен содержать уникальные безопасные имена папок.");
  }
  return {
    packId: BUNDLED_PACK_ID,
    name: source.name.trim(),
    version: source.version.trim(),
    songs: source.songs as string[]
  };
};

const listBundledSongs = async (packDirectory: string): Promise<ResolvedLibrarySong[]> => {
  let pack: BundledPackSource;
  try {
    pack = parseBundledPackSource(
      JSON.parse(await readFile(path.join(packDirectory, "pack.json"), "utf8")) as unknown
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    console.warn("[content:library] Встроенный пакет недоступен", error);
    return [];
  }

  const songs = await Promise.all(
    pack.songs.map(async (folder): Promise<ResolvedLibrarySong | null> => {
      const folderPath = path.join(packDirectory, "songs", folder);
      try {
        const rawMetadata = JSON.parse(
          await readFile(path.join(folderPath, "metadata.json"), "utf8")
        ) as unknown;
        if (isIncompleteBundledMetadata(rawMetadata)) return null;
        const metadata = parseBundledMetadata(rawMetadata, folder);
        if (metadata.id !== folder) {
          throw new Error(`ID песни «${metadata.id}» не совпадает с папкой «${folder}».`);
        }
        const karaokePath = path.join(folderPath, "karaoke.mp4");
        const hasKaraokeVideo = await fileExists(karaokePath);
        return {
          song: {
            ...metadata,
            contentId: createContentId(pack.packId, metadata.id),
            packId: pack.packId,
            packName: pack.name,
            packVersion: pack.version,
            source: "bundled",
            folder,
            hasKaraokeVideo,
            karaokeVideoUrl: hasKaraokeVideo
              ? `karaoke://media/video?contentId=${encodeURIComponent(
                  createContentId(pack.packId, metadata.id)
                )}`
              : null,
            hasCover: await fileExists(path.join(folderPath, "cover.jpg"))
          },
          karaokePath: hasKaraokeVideo ? karaokePath : null
        };
      } catch (error) {
        console.warn(`[content:library] Пропущена встроенная песня ${folder}`, error);
        return null;
      }
    })
  );
  return songs.filter((song): song is ResolvedLibrarySong => song !== null);
};

const resolvePackFile = (packDirectory: string, relativePath: string) =>
  path.resolve(packDirectory, ...relativePath.split("/"));

const manifestSongsToLibrary = async (
  manifest: ContentPackManifest,
  packDirectory: string
): Promise<ResolvedLibrarySong[]> =>
  Promise.all(
    manifest.songs.map(async ({ files, ...metadata }) => {
      const contentId = createContentId(manifest.id, metadata.id);
      const karaokePath = resolvePackFile(packDirectory, files.karaoke.path);
      const hasKaraokeVideo = await fileExists(karaokePath);
      return {
        song: {
          ...metadata,
          contentId,
          packId: manifest.id,
          packName: manifest.name,
          packVersion: manifest.version,
          source: "imported" as const,
          folder: metadata.id,
          hasKaraokeVideo,
          karaokeVideoUrl: hasKaraokeVideo
            ? `karaoke://media/video?contentId=${encodeURIComponent(contentId)}`
            : null,
          hasCover: files.cover
            ? await fileExists(resolvePackFile(packDirectory, files.cover.path))
            : false
        },
        karaokePath: hasKaraokeVideo ? karaokePath : null
      };
    })
  );

const listImportedSongs = async (userDataPath: string): Promise<ResolvedLibrarySong[]> => {
  const packsDirectory = getContentPacksDirectory(userDataPath);
  let entries;
  try {
    entries = await readdir(packsDirectory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  const packs = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".staging-"))
      .map(async (entry): Promise<ResolvedLibrarySong[]> => {
        const packDirectory = path.join(packsDirectory, entry.name);
        try {
          const manifest = await readInstalledManifest(packDirectory);
          if (manifest.id !== entry.name) {
            console.warn(`[content:library] ID пакета не совпадает с каталогом: ${entry.name}`);
            return [];
          }
          return await manifestSongsToLibrary(manifest, packDirectory);
        } catch (error) {
          console.warn(`[content:library] Пропущен повреждённый пакет ${entry.name}`, error);
          return [];
        }
      })
  );
  return packs.flat();
};

const listResolvedSongs = async (paths: LibraryPaths): Promise<ResolvedLibrarySong[]> => {
  const combined = [
    ...(await listBundledSongs(paths.bundledPackDirectory)),
    ...(await listImportedSongs(paths.userDataPath))
  ];
  const seen = new Set<string>();
  return combined
    .filter(({ song }) => {
      if (seen.has(song.contentId)) {
        console.warn(`[content:library] Пропущен повторяющийся contentId ${song.contentId}`);
        return false;
      }
      seen.add(song.contentId);
      return true;
    })
    .sort((first, second) => first.song.title.localeCompare(second.song.title, "ru"));
};

export const listLibrarySongs = async (paths: LibraryPaths): Promise<LibrarySong[]> =>
  (await listResolvedSongs(paths)).map(({ song }) => song);

export const resolveLibraryMediaPath = async (
  paths: LibraryPaths,
  contentId: string
): Promise<string | null> =>
  (await listResolvedSongs(paths)).find(({ song }) => song.contentId === contentId)?.karaokePath ?? null;

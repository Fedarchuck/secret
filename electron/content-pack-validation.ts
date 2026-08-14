import path from "node:path";
import {
  BUNDLED_PACK_ID,
  CONTENT_PACK_FORMAT_VERSION,
  type ContentPackManifest,
  type ContentPackFile,
  type GameMode,
  type SongMetadata,
  type SongSegment
} from "../shared/content-pack";

const MAX_TEXT_LENGTH = 200;
const MAX_SONGS_PER_PACK = 500;
const idPattern = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export class ContentPackValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentPackValidationError";
  }
}

const fail = (message: string): never => {
  throw new ContentPackValidationError(message);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const assertRecord: (
  value: unknown,
  message: string
) => asserts value is Record<string, unknown> = (value, message) => {
  if (!isRecord(value)) throw new ContentPackValidationError(message);
};

const isSafeText = (value: unknown, maxLength = MAX_TEXT_LENGTH): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;

const assertKnownKeys = (value: Record<string, unknown>, keys: string[], label: string) => {
  const allowed = new Set(keys);
  const unknownKey = Object.keys(value).find((key) => !allowed.has(key));
  if (unknownKey) fail(`${label}: неизвестное поле «${unknownKey}».`);
};

export const isSafePackPath = (value: unknown): value is string => {
  if (typeof value !== "string" || !value || value.length > 512 || value.includes("\0")) return false;
  if (value.includes("\\") || value.startsWith("/") || /^[a-z]:/i.test(value)) return false;
  const parts = value.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) return false;
  return path.posix.normalize(value) === value;
};

const parseSegment = (value: unknown, label: string): SongSegment => {
  assertRecord(value, `${label}: сегмент должен быть объектом.`);
  assertKnownKeys(value, ["microphone", "start", "end"], label);
  const { microphone, start, end } = value;
  if (!Number.isInteger(microphone) || (microphone as number) < 1 || (microphone as number) > 3) {
    fail(`${label}: некорректный номер микрофона.`);
  }
  if (
    typeof start !== "number" ||
    typeof end !== "number" ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end <= start
  ) {
    fail(`${label}: некорректные границы времени.`);
  }
  return { microphone: microphone as number, start: start as number, end: end as number };
};

const parsePackFile = (
  value: unknown,
  label: string,
  extensions: string[]
): ContentPackFile => {
  assertRecord(value, `${label}: описание файла должно быть объектом.`);
  assertKnownKeys(value, ["path", "size", "sha256"], label);
  if (
    !isSafePackPath(value.path) ||
    !extensions.includes(path.posix.extname(value.path as string).toLowerCase())
  ) {
    fail(`${label}: некорректный путь или расширение файла.`);
  }
  if (
    !Number.isSafeInteger(value.size) ||
    (value.size as number) <= 0 ||
    (value.size as number) > 4 * 1024 * 1024 * 1024
  ) {
    fail(`${label}: некорректный размер файла.`);
  }
  if (typeof value.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(value.sha256)) {
    fail(`${label}: некорректная контрольная сумма SHA-256.`);
  }
  const sha256 = value.sha256 as string;
  return {
    path: value.path as string,
    size: value.size as number,
    sha256: sha256.toLowerCase()
  };
};

const parseSong = (value: unknown, index: number): ContentPackManifest["songs"][number] => {
  const label = `Песня ${index + 1}`;
  assertRecord(value, `${label}: описание должно быть объектом.`);
  assertKnownKeys(
    value,
    ["id", "title", "artist", "modes", "duration", "chorusStart", "chorusEnd", "segments", "files"],
    label
  );

  if (typeof value.id !== "string" || !idPattern.test(value.id)) fail(`${label}: некорректный ID.`);
  if (!isSafeText(value.title)) fail(`${label}: некорректное название.`);
  if (!isSafeText(value.artist)) fail(`${label}: некорректный исполнитель.`);
  if (
    !Array.isArray(value.modes) ||
    value.modes.length === 0 ||
    value.modes.some((mode) => mode !== 1 && mode !== 2 && mode !== 3) ||
    new Set(value.modes).size !== value.modes.length
  ) {
    fail(`${label}: modes должен содержать уникальные значения 1, 2 или 3.`);
  }
  if (typeof value.duration !== "number" || !Number.isFinite(value.duration) || value.duration <= 0) {
    fail(`${label}: некорректная длительность.`);
  }
  const id = value.id as string;
  const title = value.title as string;
  const artist = value.artist as string;
  const duration = value.duration as number;
  if (
    value.chorusStart !== undefined &&
    (typeof value.chorusStart !== "number" ||
      !Number.isFinite(value.chorusStart) ||
      value.chorusStart < 0)
  ) {
    fail(`${label}: некорректное начало припева.`);
  }
  if (
    value.chorusEnd !== undefined &&
    (typeof value.chorusEnd !== "number" ||
      !Number.isFinite(value.chorusEnd) ||
      value.chorusEnd <= 0)
  ) {
    fail(`${label}: некорректный конец припева.`);
  }
  if ((value.chorusStart === undefined) !== (value.chorusEnd === undefined)) {
    fail(`${label}: границы припева должны быть указаны вместе.`);
  }
  if (
    typeof value.chorusStart === "number" &&
    typeof value.chorusEnd === "number" &&
    (value.chorusEnd <= value.chorusStart || value.chorusEnd > duration)
  ) {
    fail(`${label}: припев выходит за границы песни.`);
  }

  assertRecord(value.segments, `${label}: отсутствует разметка segments.`);
  const rawSegmentsByMode = value.segments;
  const modes = value.modes as GameMode[];
  const expectedSegmentKeys = new Set(modes.map(String));
  const unexpectedKey = Object.keys(rawSegmentsByMode).find((key) => !expectedSegmentKeys.has(key));
  if (unexpectedKey) fail(`${label}: segments содержит неподдерживаемый режим «${unexpectedKey}».`);

  const segments: SongMetadata["segments"] = {};
  for (const mode of modes) {
    const rawSegments = rawSegmentsByMode[String(mode)];
    if (!Array.isArray(rawSegments) || rawSegments.length === 0) {
      fail(`${label}: отсутствуют сегменты для режима ${mode}.`);
    }
    const parsed = (rawSegments as unknown[]).map((segment, segmentIndex) =>
      parseSegment(segment, `${label}, режим ${mode}, сегмент ${segmentIndex + 1}`)
    );
    if (parsed[0].start !== 0) fail(`${label}: первый сегмент режима ${mode} должен начинаться с 0.`);
    parsed.forEach((segment, segmentIndex) => {
      if (segment.microphone > mode) fail(`${label}: микрофон сегмента не соответствует режиму ${mode}.`);
      if (segment.end > duration) fail(`${label}: сегмент выходит за длительность песни.`);
      if (segmentIndex > 0 && segment.start < parsed[segmentIndex - 1].end) {
        fail(`${label}: сегменты режима ${mode} пересекаются или идут не по порядку.`);
      }
    });
    segments[String(mode)] = parsed;
  }

  assertRecord(value.files, `${label}: отсутствует объект files.`);
  const files = value.files;
  assertKnownKeys(files, ["karaoke", "cover"], `${label}, files`);
  const karaoke = parsePackFile(files.karaoke, `${label}, files.karaoke`, [".mp4"]);
  const cover =
    files.cover === undefined
      ? undefined
      : parsePackFile(files.cover, `${label}, files.cover`, [".jpg", ".jpeg", ".png"]);

  return {
    id,
    title: title.trim(),
    artist: artist.trim(),
    modes,
    duration,
    ...(typeof value.chorusStart === "number" ? { chorusStart: value.chorusStart } : {}),
    ...(typeof value.chorusEnd === "number" ? { chorusEnd: value.chorusEnd } : {}),
    segments,
    files: {
      karaoke,
      ...(cover ? { cover } : {})
    }
  };
};

type ParseContentPackManifestOptions = {
  allowBundledPackId?: boolean;
};

export const parseContentPackManifest = (
  value: unknown,
  options: ParseContentPackManifestOptions = {}
): ContentPackManifest => {
  assertRecord(value, "manifest.json должен содержать объект.");
  assertKnownKeys(value, ["formatVersion", "id", "name", "version", "songs"], "manifest.json");

  if (value.formatVersion !== CONTENT_PACK_FORMAT_VERSION) {
    fail(
      `Версия формата пакета ${String(value.formatVersion)} не поддерживается. ` +
        `Приложение поддерживает версию ${CONTENT_PACK_FORMAT_VERSION}.`
    );
  }
  if (
    typeof value.id !== "string" ||
    !idPattern.test(value.id) ||
    (value.id === BUNDLED_PACK_ID && !options.allowBundledPackId)
  ) {
    fail("Некорректный или зарезервированный ID пакета.");
  }
  if (!isSafeText(value.name)) fail("Некорректное название пакета.");
  if (!isSafeText(value.version, 64)) fail("Некорректная версия пакета.");
  if (!Array.isArray(value.songs) || value.songs.length === 0 || value.songs.length > MAX_SONGS_PER_PACK) {
    fail(`Пакет должен содержать от 1 до ${MAX_SONGS_PER_PACK} песен.`);
  }
  const id = value.id as string;
  const name = value.name as string;
  const version = value.version as string;
  const rawSongs = value.songs as unknown[];

  const songs = rawSongs.map(parseSong);
  if (new Set(songs.map((song) => song.id)).size !== songs.length) {
    fail("ID песен внутри пакета должны быть уникальными.");
  }
  const filePaths = songs.flatMap((song) => [
    song.files.karaoke.path,
    ...(song.files.cover ? [song.files.cover.path] : [])
  ]);
  if (new Set(filePaths).size !== filePaths.length) {
    fail("Каждый медиафайл пакета должен принадлежать только одной песне.");
  }

  return {
    formatVersion: CONTENT_PACK_FORMAT_VERSION,
    id,
    name: name.trim(),
    version: version.trim(),
    songs
  };
};

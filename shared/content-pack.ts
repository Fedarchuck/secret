export const CONTENT_PACK_FORMAT_VERSION = 1 as const;
export const BUNDLED_PACK_ID = "free";

export type GameMode = 1 | 2 | 3;

export type SongSegment = {
  microphone: number;
  start: number;
  end: number;
};

export type SongMetadata = {
  id: string;
  title: string;
  artist: string;
  modes: GameMode[];
  duration: number;
  chorusStart?: number;
  chorusEnd?: number;
  segments: Record<string, SongSegment[]>;
};

export type ContentPackFile = {
  path: string;
  size: number;
  sha256: string;
};

export type ContentPackSong = SongMetadata & {
  files: {
    karaoke: ContentPackFile;
    cover?: ContentPackFile;
  };
};

export type ContentPackManifest = {
  formatVersion: typeof CONTENT_PACK_FORMAT_VERSION;
  id: string;
  name: string;
  version: string;
  songs: ContentPackSong[];
};

export type ContentSource = "bundled" | "imported";

export type LibrarySong = SongMetadata & {
  contentId: string;
  packId: string;
  packName: string;
  packVersion: string;
  source: ContentSource;
  folder: string;
  hasKaraokeVideo: boolean;
  karaokeVideoUrl: string | null;
  hasCover: boolean;
};

export type ImportPackResult =
  | {
      status: "imported";
      packId: string;
      packName: string;
      packVersion: string;
      songCount: number;
    }
  | {
      status: "already-installed";
      packId: string;
      packName: string;
      packVersion: string;
      songCount: number;
    }
  | {
      status: "cancelled";
    }
  | {
      status: "error";
      message: string;
    };

export const createContentId = (packId: string, songId: string) => `${packId}:${songId}`;

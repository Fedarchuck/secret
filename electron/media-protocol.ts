import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

export type MediaByteRange = {
  start: number;
  end: number;
};

export const INVALID_MEDIA_RANGE = Symbol("invalid-media-range");

export const parseMediaByteRange = (
  header: string | null,
  fileSize: number
): MediaByteRange | typeof INVALID_MEDIA_RANGE | null => {
  if (!header) return null;
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0) return INVALID_MEDIA_RANGE;

  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return INVALID_MEDIA_RANGE;

  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return INVALID_MEDIA_RANGE;
    return {
      start: Math.max(0, fileSize - suffixLength),
      end: fileSize - 1
    };
  }

  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : fileSize - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(requestedEnd) ||
    start < 0 ||
    start >= fileSize ||
    requestedEnd < start
  ) {
    return INVALID_MEDIA_RANGE;
  }

  return {
    start,
    end: Math.min(requestedEnd, fileSize - 1)
  };
};

export const createMediaFileResponse = async (
  filePath: string,
  request: Pick<Request, "method" | "headers">
): Promise<Response> => {
  const file = await stat(filePath);
  if (!file.isFile()) return new Response("Not found", { status: 404 });

  const range = parseMediaByteRange(request.headers.get("range"), file.size);
  const commonHeaders = {
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
    "Content-Type": "video/mp4"
  };

  if (range === INVALID_MEDIA_RANGE) {
    return new Response(null, {
      status: 416,
      headers: {
        ...commonHeaders,
        "Content-Length": "0",
        "Content-Range": `bytes */${file.size}`
      }
    });
  }

  const start = range?.start ?? 0;
  const end = range?.end ?? file.size - 1;
  const contentLength = end - start + 1;
  const headers: Record<string, string> = {
    ...commonHeaders,
    "Content-Length": String(contentLength)
  };
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${file.size}`;

  const status = range ? 206 : 200;
  if (request.method === "HEAD") return new Response(null, { status, headers });

  const stream = Readable.toWeb(createReadStream(filePath, { start, end })) as unknown as BodyInit;
  return new Response(stream, { status, headers });
};

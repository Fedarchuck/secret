const assert = require("node:assert/strict");
const { mkdtemp, rm, writeFile } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  INVALID_MEDIA_RANGE,
  createMediaFileResponse,
  parseMediaByteRange
} = require("../dist-electron/electron/media-protocol.js");

test("parses forward, open-ended and suffix byte ranges", () => {
  assert.deepEqual(parseMediaByteRange("bytes=2-5", 10), { start: 2, end: 5 });
  assert.deepEqual(parseMediaByteRange("bytes=7-", 10), { start: 7, end: 9 });
  assert.deepEqual(parseMediaByteRange("bytes=-4", 10), { start: 6, end: 9 });
  assert.deepEqual(parseMediaByteRange("bytes=8-50", 10), { start: 8, end: 9 });
  assert.equal(parseMediaByteRange(null, 10), null);
});

test("rejects malformed and unsatisfiable ranges", () => {
  assert.equal(parseMediaByteRange("bytes=10-11", 10), INVALID_MEDIA_RANGE);
  assert.equal(parseMediaByteRange("bytes=5-2", 10), INVALID_MEDIA_RANGE);
  assert.equal(parseMediaByteRange("bytes=0-1,4-5", 10), INVALID_MEDIA_RANGE);
  assert.equal(parseMediaByteRange("items=0-1", 10), INVALID_MEDIA_RANGE);
});

test("streams complete and partial media responses with correct headers", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "karaoke-media-"));
  const filePath = path.join(directory, "karaoke.mp4");
  await writeFile(filePath, Buffer.from("0123456789"));

  try {
    const full = await createMediaFileResponse(filePath, new Request("https://media.test/video"));
    assert.equal(full.status, 200);
    assert.equal(full.headers.get("accept-ranges"), "bytes");
    assert.equal(full.headers.get("content-length"), "10");
    assert.equal(await full.text(), "0123456789");

    const partial = await createMediaFileResponse(
      filePath,
      new Request("https://media.test/video", { headers: { Range: "bytes=3-6" } })
    );
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("content-range"), "bytes 3-6/10");
    assert.equal(partial.headers.get("content-length"), "4");
    assert.equal(await partial.text(), "3456");

    const invalid = await createMediaFileResponse(
      filePath,
      new Request("https://media.test/video", { headers: { Range: "bytes=20-" } })
    );
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get("content-range"), "bytes */10");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

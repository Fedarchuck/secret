import fs from "node:fs";

function readNames(file) {
  const b = fs.readFileSync(file);
  const numTables = b.readUInt16BE(4);
  let nameOff = 0;
  for (let i = 0; i < numTables; i++) {
    const p = 12 + i * 16;
    const tag = b.toString("ascii", p, p + 4);
    if (tag === "name") nameOff = b.readUInt32BE(p + 8);
  }
  const count = b.readUInt16BE(nameOff + 2);
  const strOff = nameOff + b.readUInt16BE(nameOff + 4);
  const out = [];
  for (let i = 0; i < count; i++) {
    const r = nameOff + 6 + i * 12;
    const platform = b.readUInt16BE(r);
    const nameId = b.readUInt16BE(r + 6);
    const len = b.readUInt16BE(r + 8);
    const off = b.readUInt16BE(r + 10);
    if (nameId > 6) continue;
    const raw = b.subarray(strOff + off, strOff + off + len);
    const text = platform === 3 ? raw.swap16().toString("utf16le") : raw.toString("latin1");
    out.push(`${nameId}: ${text}`);
  }
  return [...new Set(out)].join("\n");
}

for (const f of process.argv.slice(2)) {
  console.log("=== " + f);
  console.log(readNames(f));
}

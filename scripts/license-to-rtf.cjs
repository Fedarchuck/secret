const fs = require("node:fs");
const path = require("node:path");

const sourcePath = path.resolve(__dirname, "../build/license.txt");
const outputPath = path.resolve(__dirname, "../build/license.rtf");

const escapeRtf = (text) => {
  let result = "";
  for (const char of text) {
    if (char === "\\") {
      result += "\\\\";
      continue;
    }
    if (char === "{") {
      result += "\\{";
      continue;
    }
    if (char === "}") {
      result += "\\}";
      continue;
    }
    if (char === "\r") continue;
    if (char === "\n") {
      result += "\\par\r\n";
      continue;
    }
    const code = char.codePointAt(0);
    if (code === undefined) continue;
    if (code < 128) {
      result += char;
      continue;
    }
    const signed = code > 32767 ? code - 65536 : code;
    result += `\\u${signed}?`;
  }
  return result;
};

const source = fs.readFileSync(sourcePath, "utf8").replace(/^\uFEFF/, "");
const rtf = `{\\rtf1\\ansi\\ansicpg1251\\deff0\\nouicompat
{\\fonttbl{\\f0\\fswiss\\fcharset204 Arial;}}
\\viewkind4\\uc1
\\pard\\widctlpar\\sa80\\sl276\\slmult1\\f0\\fs22\\lang1049
${escapeRtf(source)}
\\par
}
`;

fs.writeFileSync(outputPath, rtf, "utf8");
console.log(`Wrote ${outputPath}`);

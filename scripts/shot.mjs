import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import path from "node:path";

const target = process.argv[2];
const out = process.argv[3] ?? "tmp/shot.png";
const width = Number(process.argv[4] ?? 1804);
const height = Number(process.argv[5] ?? 1015);

const url = target.startsWith("http") ? target : pathToFileURL(path.resolve(target)).href;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(400);
await page.screenshot({ path: out });
await browser.close();
console.log("saved", out);

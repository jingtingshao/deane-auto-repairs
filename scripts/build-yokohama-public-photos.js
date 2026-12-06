#!/usr/bin/env node
/**
 * Workshop: build Yokohama tread photos from public EU product images.
 * No dealer login. No price changes (picturesOnly zip).
 *
 *   node scripts/build-yokohama-public-photos.js
 *
 * Then Admin → Tyre prices → Upload exports\yokohama-pictures-only.zip
 * (Do NOT upload yokohama-tyre-upload.zip / price JSON for this — prices stay as they are.)
 */
"use strict";

const fs = require("fs");
const path = require("path");
const {
  buildPublicPatternPictures,
  buildUploadPayload,
  writeUploadZip,
  isPlausiblePhotoPattern,
  loadPublicPatternImages,
} = require("../data/yokohama-scrape");
const { nicePattern } = require("../data/tyre-prices");

async function patternsFromLiveSite() {
  const res = await fetch("https://www.deaneauto.co.nz/api/public/tyre-prices", {
    headers: { "User-Agent": "DeaneAutoYokohamaPhotos/1.0" },
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`live tyre-prices HTTP ${res.status}`);
  const data = await res.json();
  const out = new Set();
  for (const items of Object.values(data.brands || {})) {
    if (!Array.isArray(items)) continue;
    for (const it of items) {
      if (String(it.brand || "").toLowerCase() !== "yokohama") continue;
      const p = nicePattern(it.pattern);
      if (p && isPlausiblePhotoPattern(p)) out.add(p);
    }
  }
  return [...out].sort();
}

function patternsFromExport(file) {
  if (!fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const out = new Set();
  for (const row of data.rows || []) {
    if (String(row.brand || row.supplier || "").toLowerCase() !== "yokohama") continue;
    const p = nicePattern(row.pattern);
    if (p && isPlausiblePhotoPattern(p)) out.add(p);
  }
  for (const pic of data.pictures || []) {
    const p = nicePattern(pic.pattern);
    if (p && isPlausiblePhotoPattern(p)) out.add(p);
  }
  return [...out].sort();
}

(async () => {
  const started = Date.now();
  const outDir = path.join(__dirname, "..", "exports");
  fs.mkdirSync(outDir, { recursive: true });
  console.log("Yokohama public photos-v4 — EU tread images only (no login, prices untouched)");
  console.log(`Public map size: ${Object.keys(loadPublicPatternImages()).length}`);

  let patterns = [];
  try {
    patterns = await patternsFromLiveSite();
    console.log(`Live site Yokohama patterns: ${patterns.length}`);
  } catch (err) {
    console.log(`Live site unavailable (${err.message}) — trying local export`);
  }
  if (!patterns.length) {
    patterns = patternsFromExport(path.join(outDir, "yokohama-tyre-price-data.json"));
    console.log(`Export file patterns: ${patterns.length}`);
  }
  if (!patterns.length) {
    // Fallback: every key in the bundled map
    patterns = Object.keys(loadPublicPatternImages())
      .filter((p) => isPlausiblePhotoPattern(p))
      .sort();
    console.log(`Using full public map: ${patterns.length}`);
  }

  const pictures = await buildPublicPatternPictures({
    patterns,
    outDir,
    log: (msg) => console.log(msg),
  });

  const scrapedOn = new Date().toISOString().slice(0, 10);
  const payload = buildUploadPayload([], scrapedOn, pictures, { picturesOnly: true });
  // Separate files from price scrape output — never overwrite yokohama-tyre-price-data.json.
  const outFile = path.join(outDir, "yokohama-pictures-only.json");
  fs.writeFileSync(outFile, JSON.stringify(payload, null, 2));
  const zipPath = await writeUploadZip({
    outDir,
    payload,
    pictures,
    zipName: "yokohama-pictures-only.zip",
  });

  console.log(`Photos saved: ${pictures.length} pattern(s)`);
  if (pictures.length) {
    console.log(`Sample: ${pictures.slice(0, 5).map((p) => p.pattern).join(", ")}`);
  }
  console.log(`Wrote ${outFile}`);
  console.log(`Wrote ${zipPath}`);
  console.log(
    `Done in ${Math.round((Date.now() - started) / 1000)}s — Admin → Tyre prices → Upload exports\\yokohama-pictures-only.zip`
  );
  console.log("Tip: that zip is pictures only. Do not upload a price JSON unless you mean to change costs.");
  if (!pictures.length) process.exitCode = 1;
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

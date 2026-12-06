#!/usr/bin/env node
/**
 * Workshop PC only (NZ network): scrape Yokohama dealer costs and/or photos.
 *
 * Setup (once):
 *   npm install
 *   npm install -D playwright
 *   npx playwright install chromium
 *   # .env: YOKOHAMA_USERNAME=…  YOKOHAMA_PASSWORD=…
 *
 * Prices (merge zip — updates Yokohama costs only):
 *   node scripts/scrape-yokohama.js
 *   node scripts/scrape-yokohama.js 205/55R16
 *
 * Photos without touching Admin prices (picturesOnly zip):
 *   node scripts/scrape-yokohama.js --photos
 *   node scripts/scrape-yokohama.js --photos --headed 205/55R16
 *
 * Faster (no login): public EU tread photos only:
 *   node scripts/build-yokohama-public-photos.js
 *   → upload exports\yokohama-pictures-only.zip (prices untouched)
 *
 * Prices zip: exports\yokohama-tyre-upload.zip (merge Yokohama costs only).
 */
"use strict";

require("dotenv").config({ quiet: true });
const fs = require("fs");
const path = require("path");
const {
  DEFAULT_SIZES,
  scrapeYokohama,
  buildUploadPayload,
  writeUploadZip,
} = require("../data/yokohama-scrape");

const args = process.argv.slice(2);
const headed = args.includes("--headed");
const keepOpen = args.includes("--keep-open");
const capturePhotos = args.includes("--photos") || args.includes("--with-photos");
const sizes = args.filter((a) => !a.startsWith("--"));
const username = String(process.env.YOKOHAMA_USERNAME || process.env.YOKOHAMA_EMAIL || "").trim();
const password = String(process.env.YOKOHAMA_PASSWORD || "");

if (!username || !password) {
  console.error("Missing YOKOHAMA_USERNAME / YOKOHAMA_PASSWORD in .env");
  process.exit(1);
}

(async () => {
  const started = Date.now();
  const outDir = path.join(__dirname, "..", "exports");
  fs.mkdirSync(outDir, { recursive: true });
  console.log(
    capturePhotos
      ? "Yokohama scrape photos-v4 — public EU tread photos first, then dealer (rejects logos)"
      : "Yokohama scrape clean-v3 — prices only"
  );

  const sizeList = sizes.length ? sizes : DEFAULT_SIZES;
  const { rows, raw, apiSamples, pictures = [], lastError } = await scrapeYokohama({
    username,
    password,
    sizes: sizeList,
    headed,
    keepOpen,
    screenshotDir: outDir,
    capturePhotos,
    log: (msg) => console.log(msg),
  });

  const scrapedOn = new Date().toISOString().slice(0, 10);
  // Photos mode: never replace Admin Yokohama prices — zip is pictures only.
  const payload = buildUploadPayload(rows, scrapedOn, pictures, {
    picturesOnly: capturePhotos,
  });
  const outFile = path.join(outDir, "yokohama-tyre-price-data.json");
  fs.writeFileSync(outFile, JSON.stringify(payload, null, 2));
  if (apiSamples?.length) {
    fs.writeFileSync(
      path.join(outDir, "yokohama-api-samples.json"),
      JSON.stringify(apiSamples.slice(0, 40), null, 2)
    );
  }

  let zipFile = null;
  try {
    zipFile = await writeUploadZip({ outDir, payload, pictures });
  } catch (err) {
    console.log(`Zip failed: ${err.message}`);
  }

  const sample = rows.find((r) => r.size === "205/55R16") || rows[0];
  console.log(
    `Yokohama: ${rows.length} priced rows from ${raw.length} raw lines in ${Math.round((Date.now() - started) / 1000)}s` +
      (capturePhotos ? ` (${pictures.length} photo(s) saved)` : "")
  );
  if (lastError) console.log(`Last error: ${lastError}`);
  if (sample) {
    console.log(
      `Sample: ${sample.size} ${sample.brand} ${sample.pattern} ${sample.load_speed || ""} cost $${sample.cost_ex} stock ${sample.stock || "-"}`
    );
  }
  console.log(`Wrote ${outFile}`);
  if (zipFile) console.log(`Wrote ${zipFile}`);
  if (capturePhotos) {
    console.log(
      zipFile
        ? "Next: Admin → Tyre prices → Upload exports\\yokohama-pictures-only.zip (pictures only — prices stay as they are)"
        : "Next: check exports\\yokohama-images\\ then re-run if empty"
    );
  } else {
    console.log(
      zipFile
        ? "Next: Admin → Tyre prices → Upload exports\\yokohama-tyre-upload.zip → check row count → Publish"
        : "Next: Admin → Tyre prices → Upload exports\\yokohama-tyre-price-data.json → check row count → Publish"
    );
  }
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

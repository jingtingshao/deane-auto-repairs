#!/usr/bin/env node
/**
 * Workshop PC only (New Zealand network): scrape Yokohama dealer costs.
 *
 * Setup (once):
 *   cd deane-auto-repairs
 *   npm install
 *   npm install -D playwright
 *   npx playwright install chromium
 *   # in .env:
 *   YOKOHAMA_USERNAME=283279
 *   YOKOHAMA_PASSWORD=...
 *
 * Run (prices only — restores the ~62 row list):
 *   node scripts/scrape-yokohama.js
 *   node scripts/scrape-yokohama.js 205/55R16 215/55R17
 *   node scripts/scrape-yokohama.js --headed
 *
 * Photos later (optional, can break multi-size runs):
 *   node scripts/scrape-yokohama.js --with-photos
 *
 * Then Admin → Tyre prices → Upload exports/yokohama-tyre-upload.zip → Publish.
 * (merge:true keeps Tyremax/Wing/Value/Blairs; Yokohama prices update)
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
const withPhotos = args.includes("--with-photos");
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
    withPhotos
      ? "Yokohama scrape v5 — prices + photos (photos optional; can miss sizes)"
      : "Yokohama scrape v5 — prices only (same path that got ~62 rows before photos)"
  );
  const sizeList = sizes.length ? sizes : DEFAULT_SIZES;
  const { rows, raw, apiSamples, pictures = [], lastError, sizesTried = sizeList } = await scrapeYokohama({
    username,
    password,
    sizes: sizeList,
    headed,
    keepOpen,
    screenshotDir: outDir,
    capturePhotos: withPhotos,
    log: (msg) => console.log(msg),
  });
  const scrapedOn = new Date().toISOString().slice(0, 10);
  const payload = buildUploadPayload(rows, scrapedOn, pictures);
  const outFile = path.join(outDir, "yokohama-tyre-price-data.json");
  fs.writeFileSync(outFile, JSON.stringify(payload, null, 2));
  if (apiSamples?.length) {
    fs.writeFileSync(
      path.join(outDir, "yokohama-api-samples.json"),
      JSON.stringify(apiSamples.slice(0, 40), null, 2)
    );
  }
  const sample = rows.find((r) => r.size === "205/55R16") || rows[0];
  const withPhoto = rows.filter((r) => r.image).length;
  console.log(
    `Yokohama: ${rows.length} priced rows from ${raw.length} raw lines in ${Math.round((Date.now() - started) / 1000)}s (${withPhoto} URL photos, ${pictures.length} saved locally)`
  );
  if (lastError) console.log(`Last error: ${lastError}`);
  if (sample) {
    console.log(
      `Sample: ${sample.size} ${sample.brand} ${sample.pattern} ${sample.load_speed || ""} cost $${sample.cost_ex} stock ${sample.stock}${sample.image ? " +photo" : " (no photo URL)"}`
    );
  }
  console.log(`Wrote ${outFile}`);

  const tried = Array.isArray(sizesTried) ? sizesTried.length : sizeList.length;
  if (rows.length < 20 && tried >= 10) {
    console.error(
      `REFUSING zip: only ${rows.length} priced rows for ${tried} sizes. ` +
        `Do not upload this — re-run until you get ~60+ rows.`
    );
    console.log("Screenshots (if any) are in exports\\yokohama-*.png");
    process.exit(2);
  }

  let zipFile = null;
  try {
    zipFile = await writeUploadZip({ outDir, payload, pictures });
  } catch (err) {
    console.log(`Zip failed: ${err.message}`);
  }
  if (zipFile) console.log(`Wrote ${zipFile}`);
  console.log("Screenshots (if any) are in exports\\yokohama-*.png");
  console.log(
    zipFile
      ? "Next: Admin → Tyre prices → Upload exports\\yokohama-tyre-upload.zip → Publish"
      : "Next: Admin → Tyre prices → Upload exports\\yokohama-tyre-price-data.json → Publish"
  );
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

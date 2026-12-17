#!/usr/bin/env node
"use strict";

const assert = require("assert");
const {
  convertYokohamaRow,
  buildUploadPayload,
  parseSizeParts,
  compactSizeQuery,
  filterRowsForSize,
  harvestImagesFromJson,
  normalizeImageUrl,
  isLikelyProductPhoto,
} = require("../data/yokohama-scrape");

{
  assert.deepStrictEqual(parseSizeParts("205/55R16"), { width: "205", profile: "55", rim: "16" });
  assert.deepStrictEqual(parseSizeParts("225/65R17"), { width: "225", profile: "65", rim: "17" });
  assert.strictEqual(parseSizeParts("bad"), null);
  assert.strictEqual(compactSizeQuery("205/55R16"), "2055516");
  assert.strictEqual(compactSizeQuery("205/65R15"), "2056515");
}

{
  const row = convertYokohamaRow({
    sku: "2055516ES",
    size: "205/55R16",
    description: "Yokohama 205/55R16 91H ES32 R2454 (A5) (B5)\nTYREWISE = $6.65",
    cost: "$99.00",
    onHand: "3 More Available",
  });
  assert.strictEqual(row.supplier, "Yokohama");
  assert.strictEqual(row.brand, "Yokohama");
  assert.strictEqual(row.size, "205/55R16");
  assert.strictEqual(row.cost_ex, 99);
  assert.strictEqual(row.stock, "3");
  assert.strictEqual(row.tyrewise_ex, 6.65);
  assert.strictEqual(row.load_speed, "91H");
  assert.ok(/^ES32/i.test(row.pattern), `pattern should start with ES32, got ${row.pattern}`);
}

{
  const row = convertYokohamaRow({
    sku: "",
    size: "",
    description:
      "YOKOHAMA 205/55R16 ES32 R2454 A5 B5 $99.00 $0.00 SKU: 2055516ES TYREWISE = $6.65 1 MORE AVAILABLE ADD TO ORDER 91H",
    cost: "",
    onHand: "",
  });
  assert.ok(row, "messy row should parse");
  assert.strictEqual(row.size, "205/55R16");
  assert.strictEqual(row.sku, "2055516ES");
  assert.strictEqual(row.cost_ex, 99);
  assert.strictEqual(row.stock, "1");
  assert.ok(!/\$/.test(row.pattern), `pattern should be clean, got ${row.pattern}`);
  assert.ok(/ES32/i.test(row.pattern), `pattern ES32, got ${row.pattern}`);
}

{
  const row = convertYokohamaRow({
    sku: "2055516E400",
    size: "205/55R16",
    description: "Yokohama 205/55R16 94V E400 S1181 (TS2)",
    cost: "$70.00",
    onHand: "20+ More Available",
  });
  assert.strictEqual(row.cost_ex, 70);
  assert.strictEqual(row.stock, "20+");
  assert.strictEqual(row.load_speed, "94V");
  assert.strictEqual(row.pattern, "E400");
}

{
  const dual = convertYokohamaRow({
    sku: "1955515ES",
    size: "195/55R15",
    description: "Yokohama 195/55R15 85H/85V ES32 R2438/R2439 (A5) (A6)",
    cost: "$120.00",
    onHand: "20+ More Available",
  });
  assert.strictEqual(dual.pattern, "ES32");
  assert.ok(!dual.pattern.includes("/"), dual.pattern);

  const alliance = convertYokohamaRow({
    sku: "1955515AL",
    size: "195/55R15",
    description: "Alliance 195/55R15 85H AL30 (MADE IN JAPAN) R3068 (E4)",
    cost: "$80.00",
    onHand: "20+",
  });
  assert.strictEqual(alliance.pattern, "AL30");

  const aa = convertYokohamaRow({
    sku: "1756514AA",
    size: "175/65R14",
    description: "Yokohama 175/65R14 82H A AA R3481 (A1)",
    cost: "$90.00",
    onHand: "1",
  });
  assert.strictEqual(aa.pattern, "AA");
}

{
  assert.strictEqual(
    convertYokohamaRow({ sku: "x", size: "205/55R16", description: "Yokohama", cost: "Get Cost ...", onHand: "1" }),
    null
  );
}

{
  const withImg = convertYokohamaRow({
    sku: "2154517AD09",
    size: "215/45R17",
    description: "Yokohama 215/45R17 91W AD09 R7903 (A7)",
    cost: "$150.00",
    onHand: "20+ More Available",
    image: "https://dealers.yokohama.co.nz/media/tyres/ad09.jpg",
  });
  assert.strictEqual(withImg.image, "https://dealers.yokohama.co.nz/media/tyres/ad09.jpg");
  assert.strictEqual(
    convertYokohamaRow({
      sku: "x",
      size: "215/45R17",
      description: "Yokohama 215/45R17 91W AD09",
      cost: "$1",
      onHand: "1",
      image: "data:image/png;base64,xx",
    }).image,
    null
  );
  assert.strictEqual(
    convertYokohamaRow({
      sku: "x",
      size: "215/45R17",
      description: "Yokohama 215/45R17 91W AD09",
      cost: "$1",
      onHand: "1",
      image: "/media/tyres/ad09.jpg",
    }).image,
    "https://dealers.yokohama.co.nz/media/tyres/ad09.jpg"
  );
}

{
  const map = new Map();
  harvestImagesFromJson({ Items: [{ SKU: "2055516ES", ImageUrl: "/content/es32.png" }] }, map);
  assert.strictEqual(map.get("2055516ES"), "https://dealers.yokohama.co.nz/content/es32.png");
  assert.strictEqual(normalizeImageUrl("/images/logo-yokohama.png"), null);
  assert.strictEqual(normalizeImageUrl("https://dealers.yokohama.co.nz/media/brand/banner.jpg"), null);
}

{
  const kept = filterRowsForSize(
    [
      { sku: "A", size: "205/55R16", cost: "$1" },
      { sku: "B", size: "215/70R16", cost: "$2" },
    ],
    "205/55R16"
  );
  assert.strictEqual(kept.length, 1);
  assert.strictEqual(kept[0].sku, "A");
}

{
  const payload = buildUploadPayload(
    [{ supplier: "Yokohama", size: "205/55R16", brand: "Yokohama", cost_ex: 99 }],
    "2026-12-03",
    [{ brand: "Yokohama", pattern: "ES32", file: "yokohama-images\\yokohama-es32.webp" }]
  );
  assert.strictEqual(payload.merge, true);
  assert.strictEqual(payload.picturesOnly, false);
  assert.strictEqual(payload.sources[0].supplier, "Yokohama");
  assert.strictEqual(payload.pictures[0].file, "yokohama-images/yokohama-es32.webp");
}

{
  const photos = buildUploadPayload(
    [{ supplier: "Yokohama", size: "205/55R16", brand: "Yokohama", cost_ex: 99 }],
    "2026-12-06",
    [{ brand: "Yokohama", pattern: "ES32", file: "yokohama-images/yokohama-es32.webp" }],
    { picturesOnly: true }
  );
  assert.strictEqual(photos.picturesOnly, true);
  assert.strictEqual(photos.merge, false);
  assert.strictEqual(photos.rows.length, 0);
  assert.strictEqual(photos.pictures.length, 1);
}

{
  const { validateUpload } = require("../data/tyre-prices");
  const ok = validateUpload({
    picturesOnly: true,
    scrapedOn: "2026-12-06",
    rows: [],
    pictures: [{ brand: "Yokohama", pattern: "ES32", file: "yokohama-images/yokohama-es32.webp" }],
  });
  assert.strictEqual(ok.picturesOnly, true);
  assert.strictEqual(ok.rows.length, 0);
  assert.strictEqual(ok.merge, false);
}

(async () => {
  const sharp = require("sharp");
  const logoBar = await sharp({
    create: { width: 360, height: 360, channels: 3, background: "#ffffff" },
  })
    .composite([
      {
        input: await sharp({
          create: { width: 360, height: 40, channels: 3, background: "#111111" },
        })
          .png()
          .toBuffer(),
        top: 160,
        left: 0,
      },
    ])
    .png()
    .toBuffer();
  assert.strictEqual(await isLikelyProductPhoto(logoBar, sharp), false);

  const tread = await sharp({
    create: { width: 400, height: 400, channels: 3, background: "#555555" },
  })
    .png()
    .toBuffer();
  assert.strictEqual(await isLikelyProductPhoto(tread, sharp), true);

  // Live uploaded Yokohama "photo" was the brand bar (~2KB webp).
  const fs = require("fs");
  if (fs.existsSync("/tmp/yoko-imgs/es32.webp")) {
    assert.strictEqual(await isLikelyProductPhoto(fs.readFileSync("/tmp/yoko-imgs/es32.webp"), sharp), false);
  }

  console.log("test-yokohama-scrape: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

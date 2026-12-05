#!/usr/bin/env node
"use strict";

const assert = require("assert");
const {
  convertYokohamaRow,
  buildUploadPayload,
  parseSizeParts,
  compactSizeQuery,
  filterRowsForSize,
} = require("../data/yokohama-scrape");

{
  assert.deepStrictEqual(parseSizeParts("205/55R16"), { width: "205", profile: "55", rim: "16" });
  assert.deepStrictEqual(parseSizeParts("225/65R17"), { width: "225", profile: "65", rim: "17" });
  assert.strictEqual(parseSizeParts("bad"), null);
  assert.strictEqual(compactSizeQuery("205/55R16"), "2055516");
  assert.strictEqual(compactSizeQuery("205/65R15"), "2056515");
}

{
  const kept = filterRowsForSize(
    [
      { sku: "2157016G033", size: "215/70R16", description: "Yokohama 215/70R16 G033", cost: "$290" },
      { sku: "2055516ES", size: "205/55R16", description: "Yokohama 205/55R16 ES32", cost: "$99" },
    ],
    "205/55R16"
  );
  assert.strictEqual(kept.length, 1);
  assert.strictEqual(kept[0].sku, "2055516ES");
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
  assert.strictEqual(row.image, null);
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
}

{
  assert.strictEqual(
    convertYokohamaRow({ sku: "x", size: "205/55R16", description: "Yokohama", cost: "Get Cost ...", onHand: "1" }),
    null
  );
}

{
  const payload = buildUploadPayload(
    [{ supplier: "Yokohama", size: "205/55R16", brand: "Yokohama", cost_ex: 99 }],
    "2026-12-06"
  );
  assert.strictEqual(payload.merge, true);
  assert.strictEqual(payload.sources[0].supplier, "Yokohama");
  assert.strictEqual(payload.sources[0].count, 1);
}

console.log("test-yokohama-scrape: ok");

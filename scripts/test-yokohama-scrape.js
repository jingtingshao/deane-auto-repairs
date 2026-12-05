#!/usr/bin/env node
"use strict";

const assert = require("assert");
const { convertYokohamaRow, buildUploadPayload, parseSizeParts, compactSizeQuery } = require("../data/yokohama-scrape");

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
  assert.ok(row.load_speed === "91H" || /91H/.test(row.features));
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
}

{
  assert.strictEqual(
    convertYokohamaRow({ sku: "x", size: "205/55R16", description: "Yokohama", cost: "Get Cost ...", onHand: "1" }),
    null
  );
}

{
  const payload = buildUploadPayload([{ supplier: "Yokohama", size: "205/55R16", brand: "Yokohama", cost_ex: 99 }], "2026-12-03");
  assert.strictEqual(payload.merge, true);
  assert.strictEqual(payload.sources[0].supplier, "Yokohama");
}

console.log("test-yokohama-scrape: ok");

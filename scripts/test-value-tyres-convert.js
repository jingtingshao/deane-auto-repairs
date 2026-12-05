#!/usr/bin/env node
"use strict";

const assert = require("assert");
const { convertValueTyres, valueTyresListUrl } = require("../data/tyre-suppliers");

{
  const url = valueTyresListUrl(3);
  assert.ok(url.includes("page=3"), url);
  assert.ok(url.includes("isSpecial=false"), url);
  assert.ok(url.includes("isSales=false"), url);
  assert.ok(url.includes("isClearance=undefined"), url);
  assert.ok(url.includes("sort=recommended"), url);
}

{
  // Unknown portal type must still convert (previously dropped → ~13 rows left).
  const rows = convertValueTyres({
    rows: [
      [
        1,
        "VT1",
        "MAZZINI 205/55R16 91V ECO607",
        "Mazzini",
        null,
        "ECO607",
        "All Season Touring",
        "Directional",
        55,
        null,
        99,
        false,
        null,
        4,
        true,
        6.65,
        false,
        null,
        null,
        "https://example.com/a.jpg",
      ],
      [
        2,
        "VT2",
        "GOODRIDE 185/65R15 88H RP28",
        "Goodride",
        null,
        "RP28",
        "Passenger Car Radial",
        null,
        48,
        null,
        89,
        false,
        null,
        2,
        true,
        6.65,
        false,
        null,
        null,
        "",
      ],
    ],
  });
  assert.strictEqual(rows.length, 2, `expected 2 rows, got ${rows.length}`);
  assert.strictEqual(rows[0].supplier, "Value Tyres");
  assert.strictEqual(rows[0].size, "205/55R16");
  assert.strictEqual(rows[0].brand, "Mazzini");
  assert.strictEqual(rows[0].category, "Car & 4WD");
  assert.strictEqual(rows[1].brand, "Goodride");
}

console.log("test-value-tyres-convert: ok");

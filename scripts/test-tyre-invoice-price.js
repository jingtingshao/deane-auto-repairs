#!/usr/bin/env node
"use strict";

const assert = require("assert");
const tyrePrices = require("../data/tyre-prices");
const catalog = require("../data/catalog");

const settings = { ...tyrePrices.DEFAULT_SETTINGS };

function row(extra) {
  return {
    supplier: "Tyremax",
    size: "175/65R14",
    brand: "Vitora",
    pattern: "CITYLIFE",
    load_speed: "82H",
    cost_ex: 44.5,
    tyrewise_ex: 6.65,
    stock: "10",
    ...extra,
  };
}

function inclSum(parts) {
  return (
    (parts.tyre?.gstInclUnit || 0) + (parts.fee?.gstInclUnit || 0) + (parts.fitting?.gstInclUnit || 0)
  );
}

{
  for (const cost of [44.5, 80, 120, 250, 450]) {
    const sample = row({ cost_ex: cost, brand: "Michelin", pattern: "A" });
    const fitted = tyrePrices.sellPrice(sample, settings);
    const fitting = tyrePrices.fittingInclFor(sample, settings);
    const parts = catalog.fittedInvoiceParts(fitted, settings, fitting);
    assert.strictEqual(Math.round(inclSum(parts) * 100) / 100, fitted, `split of $${fitted}`);
    assert.strictEqual(
      tyrePrices.sellExclFromFitted(fitted, settings, fitting),
      tyrePrices.stockSellExcl(cost, 6.65, settings, sample)
    );
  }

  const r19 = row({ size: "255/50R19", cost_ex: 250, brand: "Michelin", pattern: "A", load_speed: "107W" });
  const r19Fitted = tyrePrices.sellPrice(r19, settings);
  const r19Fit = tyrePrices.fittingInclFor(r19, settings);
  assert.strictEqual(r19Fit, 35);
  assert.strictEqual(Math.round(inclSum(catalog.fittedInvoiceParts(r19Fitted, settings, r19Fit)) * 100) / 100, r19Fitted);

  const runFlat = row({ size: "255/50R19", cost_ex: 250, brand: "Michelin", pattern: "Pilot", variant: "SSR", load_speed: "107W" });
  const rfFitted = tyrePrices.sellPrice(runFlat, settings);
  const rfFit = tyrePrices.fittingInclFor(runFlat, settings);
  assert.strictEqual(rfFit, 60);
  assert.strictEqual(Math.round(inclSum(catalog.fittedInvoiceParts(rfFitted, settings, rfFit)) * 100) / 100, rfFitted);
}

{
  const published = tyrePrices.buildPublic(
    [
      row({}),
      row({ pattern: "SPORTLIFE", cost_ex: 60, load_speed: "84H" }),
      row({ size: "205/55R16", brand: "Linglong", pattern: "COMFORT MASTER", load_speed: "91V", cost_ex: 70 }),
      row({ size: "205/60R16", brand: "Linglong", pattern: "COMFORT MASTER", load_speed: "92H", cost_ex: 75 }),
    ],
    settings,
    "2026-12-15"
  );
  const city = tyrePrices.matchPublishedCard(
    {
      category: "tyre",
      name: "175/65R14 Vitora Citylife 82H",
      brand: "Vitora",
      partNumber: "1328V",
      fitment: "175/65R14 82H",
    },
    published
  );
  assert.ok(city);
  assert.strictEqual(city.size, "175/65R14");
  assert.strictEqual(String(city.pattern).toLowerCase(), "citylife");
  const parts = catalog.fittedInvoiceParts(city.price, settings, city.fitting);
  assert.strictEqual(Math.round(inclSum(parts) * 100) / 100, city.price);

  const choices = tyrePrices.websiteChoices(published, "20555", settings);
  assert.strictEqual(choices.size, "205/55R16");
  assert.strictEqual(choices.rows.length, 1);
  assert.strictEqual(choices.rows[0].brand, "Linglong");
  assert.strictEqual(choices.rows[0].sellPrice, published.brands["205/55R16"][0].price);

  const widths = tyrePrices.websiteChoices(published, "205", settings);
  assert.strictEqual(widths.rows.length, 0);
  assert.deepStrictEqual(
    widths.sizes.map((s) => s.size),
    ["205/55R16", "205/60R16"]
  );

  const items = [
    {
      category: "tyre",
      name: "175/65R14 Vitora Citylife 82H",
      brand: "Vitora",
      partNumber: "1328V",
      fitment: "175/65R14 82H",
      sellPrice: 10,
    },
    { category: "battery", name: "AA", sellPrice: 20 },
  ];
  const updated = tyrePrices.syncStockSellToWebsite(items, published, settings);
  assert.deepStrictEqual(updated, ["1328V"]);
  assert.strictEqual(items[0].sellPrice, tyrePrices.sellExclFromFitted(city.price, settings, city.fitting));
  assert.strictEqual(items[1].sellPrice, 20);

  const ll = tyrePrices.matchPublishedCard(
    {
      category: "tyre",
      name: "205/55R16 LL COMFORT MASTER 91V **",
      partNumber: "LL205556/CM/V",
      brand: "",
      qtyOnHand: 1,
    },
    published
  );
  assert.ok(ll);
  assert.strictEqual(ll.brand, "Linglong");
  assert.strictEqual(ll.size, "205/55R16");

  const stockFor = tyrePrices.workshopTyreStock([
    {
      category: "tyre",
      name: "175/65R14 LL GREEN-MAX ET 82T",
      partNumber: "LL75654GM",
      qtyOnHand: 2,
    },
    {
      category: "tyre",
      name: "LL COMFORT MASTER 94V ** LL215557CM",
      partNumber: "215/55R17",
      qtyOnHand: 2,
    },
    {
      category: "tyre",
      name: "205/55R16 Vitora Sportlife 94W",
      brand: "Vitora",
      qtyOnHand: 4,
    },
  ]);
  assert.strictEqual(stockFor("175/65R14", "Linglong", "GREEN-MAX ET", "82T"), 2);
  assert.strictEqual(stockFor("215/55R17", "Linglong", "Comfort Master", "94V"), 2);
  assert.strictEqual(stockFor("205/55R16", "Vitora", "Sportlife", "94W"), 4);
  assert.strictEqual(stockFor("175/65R14", "Linglong", "Comfort Master", "82H"), 0);
  assert.strictEqual(stockFor("205/55R16", "Mazzini", "ECO307", "91V"), 0);

  const reversed = tyrePrices.matchPublishedCard(
    {
      category: "tyre",
      name: "LL COMFORT MASTER 94V ** LL215557CM",
      partNumber: "215/55R17",
      brand: "",
    },
    tyrePrices.buildPublic(
      [row({ size: "215/55R17", brand: "Linglong", pattern: "COMFORT MASTER", load_speed: "94V", cost_ex: 80 })],
      settings,
      "2026-12-15"
    )
  );
  assert.ok(reversed);
  assert.strictEqual(reversed.size, "215/55R17");
  assert.strictEqual(reversed.brand, "Linglong");
}

console.log("tyre invoice prices ok");

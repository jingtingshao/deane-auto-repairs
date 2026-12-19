#!/usr/bin/env node
"use strict";

const assert = require("assert");
const {
  DEFAULT_SETTINGS,
  WEBSITE_BRANDS_PER_TIER,
  markupPctForCost,
  sellPrice,
  fittingInclFor,
  websitePicks,
  buildPublic,
  diffWebsite,
} = require("../data/tyre-prices");

function row({ brand, pattern, cost_ex, stock = "10", size = "205/55R16", load_speed = "91H" }) {
  return { brand, pattern, cost_ex, usual_ex: cost_ex, stock, size, load_speed, tyrewise_ex: 6.65 };
}

const settings = { ...DEFAULT_SETTINGS };

{
  assert.strictEqual(markupPctForCost(50), 40);
  assert.strictEqual(markupPctForCost(99.99), 40);
  assert.strictEqual(markupPctForCost(100), 30);
  assert.strictEqual(markupPctForCost(149), 30);
  assert.strictEqual(markupPctForCost(150), 25);
  assert.strictEqual(markupPctForCost(199), 25);
  assert.strictEqual(markupPctForCost(200), 20);
  assert.strictEqual(markupPctForCost(299), 20);
  assert.strictEqual(markupPctForCost(300), 18);
  assert.strictEqual(markupPctForCost(399), 18);
  assert.strictEqual(markupPctForCost(400), 15);
  assert.strictEqual(markupPctForCost(800), 15);

  // Fitted price: tyre × 1.15 × (1+markup) + tyrewise 6.65 × 1.15 + fitting $30, rounded up
  assert.strictEqual(sellPrice(row({ brand: "Mazzini", pattern: "A", cost_ex: 80 }), settings), 167);
  assert.strictEqual(sellPrice(row({ brand: "Goodyear", pattern: "A", cost_ex: 120 }), settings), 218);
  assert.strictEqual(sellPrice(row({ brand: "Michelin", pattern: "A", cost_ex: 250 }), settings), 383);
  assert.strictEqual(sellPrice(row({ brand: "Michelin", pattern: "A", cost_ex: 450 }), settings), 633);
  // A supplier special prices from the special cost, not the usual one.
  assert.strictEqual(
    sellPrice({ ...row({ brand: "Vitora", pattern: "Sportlife", cost_ex: 55.9 }), special: true, usual_ex: 96 }, settings),
    128
  );

  assert.strictEqual(fittingInclFor({ size: "205/55R16" }, settings), 30);
  assert.strictEqual(fittingInclFor({ size: "225/45R17" }, settings), 30);
  assert.strictEqual(fittingInclFor({ size: "235/55R18" }, settings), 30);
  assert.strictEqual(fittingInclFor({ size: "255/50R19" }, settings), 35);
  assert.strictEqual(fittingInclFor({ size: "255/45R20" }, settings), 35);
  assert.strictEqual(fittingInclFor({ size: "255/40R21" }, settings), 45);
  assert.strictEqual(fittingInclFor({ size: "285/40R22" }, settings), 45);
  assert.strictEqual(fittingInclFor({ size: "255/50R19", pattern: "SportContact 5 SUV", variant: "SSR MOE" }, settings), 60);
  // R19 fitting is $5 more than the old flat $30.
  assert.strictEqual(sellPrice(row({ brand: "Michelin", pattern: "A", cost_ex: 250, size: "255/50R19" }), settings), 388);
  assert.strictEqual(
    sellPrice(row({ brand: "Michelin", pattern: "Primacy SSR", cost_ex: 250, size: "255/50R19" }), settings),
    413
  );
}

{
  const picks = websitePicks(
    [
      row({ brand: "Mazzini", pattern: "A", cost_ex: 40 }),
      row({ brand: "Achilles", pattern: "B", cost_ex: 42 }),
      row({ brand: "Wanli", pattern: "C", cost_ex: 45 }),
      row({ brand: "OtherBrand", pattern: "D", cost_ex: 50 }),
      row({ brand: "Linglong", pattern: "Eco", cost_ex: 55 }),
      row({ brand: "Hankook", pattern: "Kinergy", cost_ex: 60 }),
      row({ brand: "Kumho", pattern: "Solus", cost_ex: 65 }),
      row({ brand: "Goodyear", pattern: "Opti", cost_ex: 110 }),
      row({ brand: "Michelin", pattern: "Primacy", cost_ex: 130 }),
      row({ brand: "Bridgestone", pattern: "Turanza", cost_ex: 140 }),
    ],
    settings
  );
  assert.strictEqual(WEBSITE_BRANDS_PER_TIER, 3);
  assert.strictEqual(picks.filter((p) => p.tier === "Budget").length, 3);
  assert.strictEqual(picks.filter((p) => p.tier === "Mid-range").length, 3);
  assert.strictEqual(picks.filter((p) => p.tier === "Premium").length, 3);
  assert.deepStrictEqual(
    picks.filter((p) => p.tier === "Budget").map((p) => p.row.brand),
    ["Mazzini", "Achilles", "Wanli"]
  );
}

{
  // Mid-range cheaper than Budget → Budget still listed (brand menu + website cards)
  const picks = websitePicks(
    [
      row({ brand: "Mazzini", pattern: "A", cost_ex: 80 }),
      row({ brand: "Linglong", pattern: "Eco", cost_ex: 50 }),
      row({ brand: "Goodyear", pattern: "Opti", cost_ex: 110 }),
    ],
    settings
  );
  assert.deepStrictEqual(
    picks.map((p) => `${p.tier}:${p.row.brand}`),
    ["Budget:Mazzini", "Mid-range:Linglong", "Premium:Goodyear"]
  );

  const publicPrices = buildPublic(
    [
      row({ brand: "Mazzini", pattern: "ECO307+", cost_ex: 49.3, size: "175/65R15", load_speed: "84H" }),
      row({ brand: "Linglong", pattern: "Comfort Master", cost_ex: 44, size: "175/65R15", load_speed: "84H" }),
      row({ brand: "Goodyear", pattern: "Assurance", cost_ex: 110, size: "175/65R15", load_speed: "84H" }),
    ],
    settings,
    "2026-11-01"
  );
  assert.ok(publicPrices.brands["175/65R15"].some((c) => c.brand === "Mazzini"));
  assert.ok(publicPrices.sizes["175/65R15"].some((c) => c.brand === "Mazzini"));
  const linglong = publicPrices.sizes["175/65R15"].find((c) => c.brand === "Linglong");
  assert.ok(linglong?.special, "Linglong cheaper than Budget should be SPECIAL");
  assert.ok(publicPrices.brands["175/65R15"].find((c) => c.brand === "Linglong")?.special);
}

{
  // Linglong dearer than Budget → no SPECIAL
  const publicPrices = buildPublic(
    [
      row({ brand: "Mazzini", pattern: "A", cost_ex: 40, size: "185/65R15" }),
      row({ brand: "Linglong", pattern: "Eco", cost_ex: 70, size: "185/65R15" }),
    ],
    settings,
    "2026-11-01"
  );
  assert.ok(!publicPrices.sizes["185/65R15"].find((c) => c.brand === "Linglong")?.special);
}

{
  const publicPrices = buildPublic(
    [
      row({ brand: "Linglong", pattern: "Eco", cost_ex: 55, stock: "Out of stock" }),
      row({ brand: "Hankook", pattern: "Kinergy", cost_ex: 60, stock: "5" }),
      row({ brand: "Goodyear", pattern: "Opti", cost_ex: 110, stock: "" }),
      row({ brand: "Goodyear", pattern: "Opti", cost_ex: 110, stock: "2", load_speed: "94W" }),
    ],
    settings,
    "2026-11-01"
  );
  assert.ok(publicPrices.brands["205/55R16"].length >= 3);
  assert.ok(publicPrices.brands["205/55R16"].some((c) => c.brand === "Linglong"));
  assert.ok(publicPrices.sizes["205/55R16"].length >= 2);

  const changed = diffWebsite(
    { sizes: { "205/55R16": [{ tier: "Mid-range", brand: "Linglong", pattern: "Eco", load: "91H", price: 100 }] } },
    publicPrices
  );
  assert.ok(changed.length >= 1);
}

console.log("test-tyre-website-picks: ok");

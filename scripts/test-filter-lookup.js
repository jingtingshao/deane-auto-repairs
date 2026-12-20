/**
 * My2016 Ryco maps, oil-stock matching, and one live plate lookup.
 *   node scripts/test-filter-lookup.js
 */
const assert = require("assert");
const { airPartFor, cabinPartFor, demioAirPart } = require("../data/my2016-filter-crossref");
const { oilFilterMatches, lookupPlate, matchRyco, clearCache } = require("../data/filter-lookup");
const { killBrowser } = require("../data/repco-navigator");

assert.strictEqual(airPartFor("A456"), "S107");
assert.strictEqual(airPartFor("A1822"), "");
assert.strictEqual(cabinPartFor("RCA251P"), "C102");
assert.strictEqual(cabinPartFor("RCA187P"), "C401");
assert.strictEqual(
  demioAirPart({
    make: "MAZDA",
    model: "DEMIO",
    chassis: "DEJFS",
    yearMin: "2011",
    engine: "P3-VPS",
  }),
  "S420"
);
assert.strictEqual(demioAirPart({ make: "MITSUBISHI", model: "DELICA", yearMin: "1994" }), "");

const topstar = {
  category: "oil_filter",
  partNumber: "J-650",
  name: "Oil filter R2620P TOYOTA",
  supplier: "Topstar New Zealand",
};
const makaP = {
  category: "oil_filter",
  partNumber: "Z620P",
  name: "OIL FILTER 2620P",
  supplier: "MAKA",
};
const makaR = {
  category: "oil_filter",
  partNumber: "",
  name: "OIL FILTER R2620",
  supplier: "MAKA",
};
const z386 = {
  category: "oil_filter",
  partNumber: "UJ-1671B",
  name: "Oil filter Z386",
  supplier: "Topstar New Zealand",
};
assert.strictEqual(oilFilterMatches("R2620", topstar), true);
assert.strictEqual(oilFilterMatches("R2620P", topstar), true);
assert.strictEqual(oilFilterMatches("R2620", makaP), true);
assert.strictEqual(oilFilterMatches("R2620P", makaR), true);
assert.strictEqual(oilFilterMatches("Z386", z386), true);
assert.strictEqual(oilFilterMatches("Z372", z386), false);
assert.strictEqual(oilFilterMatches("Z79", { category: "oil_filter", partNumber: "UJ-2775", name: "Oil filter Z79X Z142" }), false);

const airMatch = matchRyco("A1559", [
  { id: "air-1", category: "air_filter", partNumber: "S219", name: "S219 air filter", supplier: "My2016", qtyOnHand: 1, sellPrice: 18 },
]);
assert.strictEqual(airMatch.kind, "air");
assert.strictEqual(airMatch.matches[0].my2016, "S219");
assert.strictEqual(airMatch.matches[0].choices[0].partNumber, "S219");

const cabinMatch = matchRyco("RCA164P", [
  { id: "cabin-1", category: "cabin_filter", partNumber: "C203", name: "C203 cabin filter", supplier: "My2016", qtyOnHand: 1, sellPrice: 16 },
]);
assert.strictEqual(cabinMatch.kind, "cabin");
assert.strictEqual(cabinMatch.matches[0].my2016, "C203");

const cabinPrefix = matchRyco("RCA164", []);
assert.ok(cabinPrefix.matches.some((row) => row.ryco === "RCA164P" && row.my2016 === "C203"));

const oilMatch = matchRyco("R2620P", [topstar, makaP, makaR]);
assert.strictEqual(oilMatch.kind, "oil");
assert.strictEqual(oilMatch.choices.length, 3);

if (process.argv.includes("--live")) {
  clearCache();
  lookupPlate("ABC123", { items: [z386] })
    .then((live) => {
      assert.strictEqual(live.plate, "ABC123");
      assert.ok(live.vehicles.length >= 1, "expected at least one vehicle");
      const first = live.vehicles[0];
      assert.ok(
        (first.oil || []).some((row) => row.ryco === "Z372"),
        JSON.stringify(first.oil)
      );
      assert.ok(
        (first.air || []).some((row) => row.ryco === "A1822"),
        JSON.stringify(first.air)
      );
      console.log(
        `filter lookup ok · ABC123 → ${live.vehicles.length} vehicle(s), oil ${first.oil.map((row) => row.ryco).join("/")}, air ${first.air
          .map((row) => row.ryco)
          .join("/")}`
      );
      killBrowser();
    })
    .catch((err) => {
      console.error(err);
      killBrowser();
      process.exit(1);
    });
} else {
  console.log("filter matching ok");
}

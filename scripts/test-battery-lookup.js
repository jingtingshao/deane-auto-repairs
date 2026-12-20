/**
 * Battery Town size → AA part, and one live plate lookup.
 *   node scripts/test-battery-lookup.js
 */
const assert = require("assert");
const { aaPartFor } = require("../data/battery-crossref");
const { my2016PartFor } = require("../data/my2016-crossref");
const { lookupPlate, clearCache } = require("../data/battery-lookup");

assert.strictEqual(aaPartFor("NS70"), "4503");
assert.strictEqual(aaPartFor("NS70/15"), "4503");
assert.strictEqual(aaPartFor("NS70L"), "4504");
assert.strictEqual(aaPartFor("NS70U"), "4503");
assert.strictEqual(aaPartFor("55D23L"), "2544");
assert.strictEqual(aaPartFor("MF55D23R"), "2543");
assert.strictEqual(aaPartFor("55D23L", "EFB"), "4032");
assert.strictEqual(aaPartFor("Q85", "Flooded Calcium"), "4032");
assert.strictEqual(aaPartFor("DIN55LH", "AGM"), "5526");
assert.strictEqual(aaPartFor("DIN55LH"), "3554");
assert.strictEqual(aaPartFor("DIN55LAGM", "AGM Starting"), "5526");
assert.strictEqual(aaPartFor("DIN55L", "AGM"), "5526");
assert.strictEqual(aaPartFor("DIN55L", "AGM Starting") === "3552", false);
assert.strictEqual(aaPartFor("55D23L", "EFB") === "2544", false);
assert.strictEqual(aaPartFor("34B17L"), "6615");
assert.strictEqual(aaPartFor("NS60ALPP"), "2136N");
assert.strictEqual(aaPartFor("NS60ALPPSC"), "2136N");
assert.strictEqual(aaPartFor("NS60L"), "2136N");
assert.strictEqual(aaPartFor("NS60"), "2135N");
assert.strictEqual(aaPartFor("NOT-A-BATTERY"), "");
assert.strictEqual(my2016PartFor("NS60ALPP"), "X4");
assert.strictEqual(my2016PartFor("NS70L"), "X7");
assert.strictEqual(my2016PartFor("55D23L"), "X1");
assert.strictEqual(my2016PartFor("55D23L", "EFB"), "X3");
assert.strictEqual(my2016PartFor("Q85", "EFB"), "X3");
assert.strictEqual(my2016PartFor("N70ZL"), "");
assert.strictEqual(my2016PartFor("N70ZL", "EFB"), "X2");
assert.strictEqual(my2016PartFor("95D31R", "EFB"), "");
assert.strictEqual(my2016PartFor("DIN65LH"), "X12");
assert.strictEqual(my2016PartFor("DIN65LH", "AGM"), "X10");
assert.strictEqual(my2016PartFor("NS40L"), "X11");
assert.strictEqual(my2016PartFor("DIN65LH") === "X11", false);

clearCache();
lookupPlate("ABC123", { items: [] })
  .then((live) => {
    assert.strictEqual(live.plate, "ABC123");
    assert.ok(live.vehicles.length >= 1, "expected at least one vehicle");
    assert.ok(live.needsChoice || live.batteries.length, "expected a choice or batteries");
    const batteries = live.vehicles.flatMap((row) => row.batteries);
    assert.ok(
      batteries.some((row) => row.partNo === "NS70" && row.aaPart === "4503"),
      JSON.stringify(batteries)
    );
    console.log(`battery lookup ok · ABC123 → ${live.vehicles.length} vehicle(s), NS70 = AA 4503`);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

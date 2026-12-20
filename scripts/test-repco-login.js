/**
 * Navigator Pro oil-grade parsing, plus one live plate lookup.
 *   node scripts/test-repco-login.js
 *   node scripts/test-repco-login.js --live NUZ839
 */
require("dotenv").config();
const assert = require("assert");
const { gradeFromName, litresFromComments, searchPlate, partsForVehicle, killBrowser } = require("../data/repco-navigator");

assert.strictEqual(gradeFromName("Penrite Enviro+ Full Synthetic 0W-20 Engine Oil 5L"), "0W-20");
assert.strictEqual(gradeFromName("Castrol Magnatec 5W-30 A Engine Oil 5L"), "5W-30");
assert.strictEqual(litresFromComments("Oil fill quantity with engine oil filter [l]: 4.2"), 4.2);
assert.strictEqual(litresFromComments("4.2L Capacity"), 4.2);

if (!process.argv.includes("--live")) {
  console.log("repco navigator parsing ok");
  process.exit(0);
}

const plate = String(process.argv[3] || process.argv[2] || "NUZ839")
  .toUpperCase()
  .replace(/[^A-Z0-9]/g, "");

searchPlate(plate)
  .then(async (vehicles) => {
    assert.ok(vehicles.length >= 1, "expected a vehicle");
    const first = await partsForVehicle(vehicles[0]);
    assert.ok(first.oilGrade, JSON.stringify(first));
    assert.ok(first.oilLitres > 0, JSON.stringify(first));
    assert.ok(first.oil.length, JSON.stringify(first.oil));
    console.log(
      `${plate} → ${first.oilGrade} ${first.oilLitres}L, oil ${first.oil.map((row) => row.partNo).join("/")}, air ${first.air
        .map((row) => row.partNo)
        .join("/")}`
    );
    killBrowser();
  })
  .catch((err) => {
    console.error(err);
    killBrowser();
    process.exit(1);
  });

/**
 * Order list: one part can be cleared without the rest of that supplier.
 *   node scripts/test-reorder.js
 */
const assert = require("assert");
const { buildReorderList } = require("../data/reorder");

function item(id, supplier, name) {
  return { id, supplier, name, partNumber: id, unit: "each", qtyOnHand: 4 };
}

function used(itemId, at, qty = 1) {
  return { itemId, createdAt: at, qtyDelta: -qty, jobId: "job-1", note: "Job" };
}

const items = [
  item("bulb", "MAKA", "BULB"),
  item("wiper", "MAKA", "WIPER"),
  item("city", "AUCKLAND", "CITY PART"),
];

const base = buildReorderList({
  items,
  movements: [
    used("bulb", "2026-12-01T00:00:00.000Z", 10),
    used("wiper", "2026-12-01T00:00:00.000Z", 8),
    used("city", "2026-12-01T00:00:00.000Z", 3),
  ],
  resets: [],
});
const maka = base.suppliers.find((row) => row.supplier === "MAKA");
assert.ok(maka, "MAKA is on the order list");
assert.deepStrictEqual(
  maka.lines.map((line) => [line.name, line.qtyUsed]),
  [
    ["BULB", 10],
    ["WIPER", 8],
  ]
);
assert.ok(
  !base.suppliers.some((row) => row.supplier === "AUCKLAND"),
  "AUCKLAND is a city on the invoice, not a supplier card"
);
const noSupplier = base.suppliers.find((row) => row.supplier === "No supplier");
assert.strictEqual(noSupplier.lines[0].name, "CITY PART");
assert.strictEqual(noSupplier.lines[0].qtyUsed, 3);

const oneLine = buildReorderList({
  items,
  movements: [
    used("bulb", "2026-12-01T00:00:00.000Z", 10),
    used("wiper", "2026-12-01T00:00:00.000Z", 8),
    used("bulb", "2026-12-08T02:00:00.000Z", 2),
  ],
  resets: [{ supplier: "MAKA", itemId: "bulb", at: "2026-12-08T01:00:00.000Z" }],
});
const makaLeft = oneLine.suppliers.find((row) => row.supplier === "MAKA");
assert.deepStrictEqual(
  makaLeft.lines.map((line) => [line.id, line.qtyUsed]),
  [
    ["wiper", 8],
    ["bulb", 2],
  ]
);
assert.strictEqual(makaLeft.lastOrderedAt, "");

const clearedCity = buildReorderList({
  items,
  movements: [used("city", "2026-12-01T00:00:00.000Z", 3)],
  resets: [{ supplier: "AUCKLAND", at: "2026-12-08T09:57:00.000Z" }],
});
assert.deepStrictEqual(clearedCity.suppliers, []);

const whole = buildReorderList({
  items,
  movements: [
    used("bulb", "2026-12-01T00:00:00.000Z", 10),
    used("wiper", "2026-12-08T03:00:00.000Z", 1),
  ],
  resets: [{ supplier: "MAKA", at: "2026-12-08T02:00:00.000Z" }],
});
const makaAgain = whole.suppliers.find((row) => row.supplier === "MAKA");
assert.deepStrictEqual(
  makaAgain.lines.map((line) => line.id),
  ["wiper"]
);
assert.strictEqual(makaAgain.lastOrderedAt, "2026-12-08T02:00:00.000Z");

console.log("reorder ok");

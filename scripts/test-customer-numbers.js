/**
 * A second car must not swallow the next customer number.
 *   node scripts/test-customer-numbers.js
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

function loadUniqueDisplaySeq() {
  const src = fs.readFileSync(path.join(__dirname, "../admin/customers.js"), "utf8");
  const start = src.indexOf("function uniqueDisplaySeq");
  assert.ok(start >= 0, "uniqueDisplaySeq not found");
  let depth = 0;
  let end = -1;
  for (let i = src.indexOf("{", start); i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  assert.ok(end > start, "uniqueDisplaySeq did not close");
  return new Function(`${src.slice(start, end)}; return uniqueDisplaySeq;`)();
}

const uniqueDisplaySeq = loadUniqueDisplaySeq();

function row(id, seq, createdAt, plate) {
  return {
    customerId: id,
    customerSeq: seq,
    dailySeq: seq,
    createdAt,
    registration: plate,
    key: `${id}:${plate}`,
  };
}

const twoCars = uniqueDisplaySeq([
  row("a", 169, "2026-01-01", "AAA111"),
  row("b", 170, "2026-01-02", "BBB111"),
  row("b", 170, "2026-01-02", "BBB222"),
  row("c", 171, "2026-01-03", "CCC111"),
]);
assert.deepStrictEqual(
  twoCars.map((r) => r.customerSeq),
  [169, 170, 170, 171],
  "second car shares 170 and does not hide 171"
);

const deleted = uniqueDisplaySeq([
  row("a", 169, "2026-01-01", "AAA111"),
  row("c", 174, "2026-01-03", "CCC111"),
  row("d", 175, "2026-01-04", "DDD111"),
]);
assert.deepStrictEqual(
  deleted.map((r) => r.customerSeq),
  [169, 174, 175],
  "a deleted customer still leaves a real gap"
);

const duplicateSeq = uniqueDisplaySeq([
  row("a", 5, "2026-01-01", "AAA111"),
  row("a", 5, "2026-01-01", "AAA222"),
  row("b", 5, "2026-01-02", "BBB111"),
]);
assert.deepStrictEqual(
  duplicateSeq.map((r) => r.customerSeq),
  [1, 1, 2],
  "duplicate numbers are repaired per customer, not per car"
);

console.log("customer number tests passed");

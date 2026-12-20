/** My2016 battery consignment — blue rows on the My 2016 Ltd sheet (10 pcs).
 * Sheet column is Price + GST (buy, incl GST). Stock stores cost ex GST.
 * Opening qty is 1 of each consignment code.
 * Retail is the stock markup band minimum, same as Add to stock.
 * Warranty on the sheet: Private 24 months / Commercial 12 / Taxi 6.
 */

const inventoryLib = require("./inventory");
const supplierNames = require("./supplier-names");

const IMPORT_ID = "my2016-batteries-consignment-2026-12";
const SUPPLIER = "My2016";
const QTY = 1;
const WARRANTY = "Private 24 months · Commercial 12 · Taxi 6";

// [part, buy incl GST]
const BATTERIES = [
  ["X1", 94],
  ["X3", 178],
  ["X4", 84],
  ["X5", 98],
  ["X6", 154],
  ["X7", 122],
  ["X8", 122],
  ["X11", 73],
  ["X16", 73],
  ["X17", 84],
];

const crossref = require("./my2016-crossref");

function buyEx(incl) {
  return inventoryLib.roundMoney(Number(incl) / (1 + inventoryLib.GST_RATE));
}

function lineForPart(part) {
  const row = crossref.catalogueLine(part);
  if (!row) return null;
  const [partNumber, buyIncl, cca] = row;
  const cost = buyEx(buyIncl);
  return {
    partNumber,
    name: `${partNumber} battery`,
    fitment: `${cca} CCA · ${WARRANTY}`,
    sellPrice: inventoryLib.suggestPrice(cost, "battery").sell,
  };
}

function stockLine([part, buyIncl]) {
  const cost = buyEx(buyIncl);
  return {
    category: "battery",
    name: `${part} battery`,
    partNumber: part,
    brand: "My2016",
    supplier: SUPPLIER,
    fitment: WARRANTY,
    costPrice: cost,
    sellPrice: inventoryLib.suggestPrice(cost, "battery").sell,
    qtyOnHand: QTY,
    notes: `Consignment · sheet $${Number(buyIncl).toFixed(2)} incl GST`,
  };
}

function samePart(item, part) {
  return String(item.partNumber || "").replace(/\s+/g, "").toUpperCase() === part.toUpperCase();
}

/** Add the batteries to stock. A My2016 part already in stock keeps its qty; only prices and details are updated. */
function applyToStock(items, movements, now, newId) {
  const added = [];
  const updated = [];
  for (const row of BATTERIES) {
    const line = stockLine(row);
    const existing = items.find(
      (item) =>
        item.category === "battery" &&
        samePart(item, line.partNumber) &&
        supplierNames.supplierMatchKey(item.supplier) === supplierNames.supplierMatchKey(SUPPLIER)
    );
    if (existing) {
      Object.assign(existing, { ...line, qtyOnHand: existing.qtyOnHand, updatedAt: now });
      updated.push(line.partNumber);
      continue;
    }
    const item = inventoryLib.normalizeItem({ ...line, id: newId(), createdAt: now, updatedAt: now });
    items.push(item);
    added.push(line.partNumber);
    if (item.qtyOnHand > 0) {
      movements.push({
        id: newId(),
        itemId: item.id,
        qtyDelta: item.qtyOnHand,
        qtyAfter: item.qtyOnHand,
        costPrice: item.costPrice,
        supplier: item.supplier,
        invoiceNo: "",
        supplierInvoiceId: "",
        candidateId: "",
        note: "Opening stock (consignment)",
        createdAt: now,
      });
    }
  }
  return { added, updated };
}

module.exports = {
  IMPORT_ID,
  BATTERIES,
  QTY,
  WARRANTY,
  buyEx,
  stockLine,
  lineForPart,
  applyToStock,
};

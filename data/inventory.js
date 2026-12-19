/** Workshop stock and the sell-price bands used on quotes.
 * Cost and sell prices are excl. GST, same as quote lines.
 * A cost that lands on a band edge stays in the lower band ($10 uses $0–$10).
 */

const CATEGORIES = [
  { id: "oil_filter", label: "Oil filters", unit: "each", group: "parts" },
  { id: "air_filter", label: "Air filters", unit: "each", group: "parts" },
  { id: "cabin_filter", label: "Cabin filters", unit: "each", group: "parts" },
  { id: "spark_plug", label: "Spark plugs", unit: "each", group: "parts" },
  { id: "brake_pad", label: "Brake pads", unit: "each", group: "parts" },
  { id: "wiper_blade", label: "Wiper blades", unit: "each", group: "parts" },
  { id: "battery", label: "Batteries", unit: "each", group: "parts" },
  { id: "belt", label: "Belts", unit: "each", group: "parts" },
  { id: "bulb", label: "Bulbs", unit: "each", group: "parts" },
  { id: "tyre", label: "Tyres", unit: "each", group: "parts" },
  { id: "engine_oil", label: "Engine oil", unit: "litre", group: "fluids" },
  { id: "coolant", label: "Coolant", unit: "litre", group: "fluids" },
  { id: "brake_fluid", label: "Brake fluid", unit: "litre", group: "fluids" },
  { id: "atf", label: "ATF", unit: "litre", group: "fluids" },
  { id: "power_steering", label: "Power steering fluid", unit: "litre", group: "fluids" },
  { id: "adblue", label: "AdBlue", unit: "litre", group: "fluids" },
];

const BANDS = [
  { max: 10, minPct: 100, maxPct: 150, label: "$0–$10" },
  { max: 25, minPct: 100, maxPct: 120, label: "$10–$25" },
  { max: 50, minPct: 80, maxPct: 100, label: "$25–$50" },
  { max: 100, minPct: 60, maxPct: 80, label: "$50–$100" },
  { max: 250, minPct: 50, maxPct: 60, label: "$100–$250" },
  { max: 500, minPct: 40, maxPct: 50, label: "$250–$500" },
  { max: null, minPct: 25, maxPct: 40, label: "$500+" },
];

/** These categories sell at one markup, not the cost bands. */
const FILTER_CATEGORIES = new Set(["oil_filter", "air_filter", "cabin_filter"]);
const BRAKE_PAD_CATEGORY = "brake_pad";
const WIPER_CATEGORY = "wiper_blade";
const FILTER_MARKUP = 150;
const FIXED_MARKUP = {
  oil_filter: 150,
  air_filter: 150,
  cabin_filter: 150,
  wiper_blade: 200,
};
/** Customer price for one axle (a pair), GST included. Stock stores the ex GST amount. */
const BRAKE_PAD_INCL = { jap: 149, euro: 189 };

const GST_RATE = 0.15;
const tyreStewardship = require("./tyre-stewardship");
const tyrePrices = require("./tyre-prices");
const supplierNames = require("./supplier-names");

/** Website tyre price settings (fitting, Tyrewise); the server keeps this in step with Admin → Tyre prices. */
let tyreSettings = tyrePrices.normalizeSettings({});

function setTyreSettings(settings) {
  tyreSettings = tyrePrices.normalizeSettings(settings || {});
}

/** Tyres sell at the website price less fitting, so tyre + fitting on an invoice matches the website. */
function tyreSellPrice(item) {
  const fee = Number(item?.stewardshipFee) > 0 ? Number(item.stewardshipFee) : 0;
  const tyreCost = fee > 0 && Number(item?.tyrePrice) > 0 ? Number(item.tyrePrice) : Number(item?.costPrice) || 0;
  if (!(tyreCost > 0)) return 0;
  return tyrePrices.stockSellExcl(tyreCost, fee, tyreSettings, item);
}

const GUESS_RULES = [
  ["adblue", "adblue"],
  ["ad blue", "adblue"],
  ["power steering", "power_steering"],
  ["brake fluid", "brake_fluid"],
  ["dot 4", "brake_fluid"],
  ["dot4", "brake_fluid"],
  ["dot 3", "brake_fluid"],
  ["atf", "atf"],
  ["transmission fluid", "atf"],
  ["coolant", "coolant"],
  ["antifreeze", "coolant"],
  ["engine oil", "engine_oil"],
  ["5w-30", "engine_oil"],
  ["5w30", "engine_oil"],
  ["5w-40", "engine_oil"],
  ["10w-40", "engine_oil"],
  ["10w40", "engine_oil"],
  ["0w-20", "engine_oil"],
  ["0w20", "engine_oil"],
  ["15w-40", "engine_oil"],
  ["cabin filter", "cabin_filter"],
  ["pollen filter", "cabin_filter"],
  ["air filter", "air_filter"],
  ["oil filter", "oil_filter"],
  ["spark plug", "spark_plug"],
  ["brake pad", "brake_pad"],
  ["disc pad", "brake_pad"],
  ["wiper", "wiper_blade"],
  ["battery", "battery"],
  ["belt", "belt"],
  ["bulb", "bulb"],
  ["globe", "bulb"],
  ["tyre", "tyre"],
  ["tire", "tyre"],
];

function stockError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function roundQty(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

function categoryById(id) {
  return CATEGORIES.find((row) => row.id === id) || null;
}

function bandFor(cost) {
  const c = roundMoney(cost);
  for (const band of BANDS) {
    if (band.max == null || c <= band.max) return band;
  }
  return BANDS[BANDS.length - 1];
}

function isFilterCategory(category) {
  return FILTER_CATEGORIES.has(category);
}

function fixedMarkupPercent(category) {
  const pct = FIXED_MARKUP[category];
  return Number.isFinite(pct) ? pct : null;
}

function fixedMarkupBand(category) {
  if (category === WIPER_CATEGORY) return "Wiper blades";
  if (isFilterCategory(category)) return "Filters";
  return "Fixed";
}

/** Jap, Euro, or both, from a fitment note such as "Euro · BMW" or "Jap/Euro". */
function brakePadRange(text) {
  const hay = String(text || "");
  const euro = /\beuro(?:pean)?\b/i.test(hay);
  const jap = /\bjap(?:anese)?\b/i.test(hay);
  if (euro && jap) return "both";
  if (euro) return "euro";
  if (jap) return "jap";
  return "";
}

/** Flat retail for a brake-pad set. A part that fits both ranges uses the Japanese price. */
function brakePadRetail(range) {
  const euro = range === "euro";
  const incl = euro ? BRAKE_PAD_INCL.euro : BRAKE_PAD_INCL.jap;
  return {
    range: euro ? "euro" : "jap",
    incl,
    sell: roundMoney(incl / (1 + GST_RATE)),
    band: euro ? "European brake pads" : "Japanese brake pads",
  };
}

function suggestPrice(cost, category, fitment) {
  const c = roundMoney(Math.max(0, Number(cost) || 0));
  if (category === BRAKE_PAD_CATEGORY) {
    const pad = brakePadRetail(brakePadRange(fitment));
    const markup = c > 0 ? Math.round((pad.sell / c - 1) * 1000) / 10 : 0;
    return {
      cost: c,
      band: pad.band,
      markupMin: markup,
      markupMax: markup,
      sellMin: pad.sell,
      sellMax: pad.sell,
      sell: pad.sell,
      sellMinIncl: pad.incl,
      sellMaxIncl: pad.incl,
      sellIncl: pad.incl,
      flatIncl: pad.incl,
    };
  }
  const fixed = fixedMarkupPercent(category);
  if (fixed != null) {
    const sell = c > 0 ? roundMoney(c * (1 + fixed / 100)) : 0;
    const incl = roundMoney(sell * (1 + GST_RATE));
    return {
      cost: c,
      band: fixedMarkupBand(category),
      markupMin: fixed,
      markupMax: fixed,
      sellMin: sell,
      sellMax: sell,
      sell,
      sellMinIncl: incl,
      sellMaxIncl: incl,
      sellIncl: incl,
    };
  }
  const band = bandFor(c);
  const sellMin = c > 0 ? roundMoney(c * (1 + band.minPct / 100)) : 0;
  const sellMax = c > 0 ? roundMoney(c * (1 + band.maxPct / 100)) : 0;
  return {
    cost: c,
    band: band.label,
    markupMin: band.minPct,
    markupMax: band.maxPct,
    sellMin,
    sellMax,
    sell: sellMin,
    sellMinIncl: roundMoney(sellMin * (1 + GST_RATE)),
    sellMaxIncl: roundMoney(sellMax * (1 + GST_RATE)),
    sellIncl: roundMoney(sellMin * (1 + GST_RATE)),
  };
}

function repriceCategory(items, match) {
  const updated = [];
  for (const item of items || []) {
    if (!match(item?.category)) continue;
    const sell = suggestPrice(item.costPrice, item.category).sell;
    if (!(Number(item.costPrice) > 0) || sell === item.sellPrice) continue;
    item.sellPrice = sell;
    updated.push(item.partNumber || item.name);
  }
  return { added: [], updated };
}

/** Set every oil, air, and cabin filter to cost × 2.5. Other stock is left alone. */
function repriceFilters(items) {
  return repriceCategory(items, isFilterCategory);
}

/** Japanese brake pads $149 incl GST, European $189. Parts with no Jap/Euro fitment are left alone. */
function repriceBrakePads(items) {
  const updated = [];
  for (const item of items || []) {
    if (item?.category !== BRAKE_PAD_CATEGORY) continue;
    const range = brakePadRange(item.fitment);
    if (!range) continue;
    const sell = brakePadRetail(range).sell;
    if (sell === item.sellPrice) continue;
    item.sellPrice = sell;
    updated.push(item.partNumber || item.name);
  }
  return { added: [], updated };
}

/** Set every wiper blade to cost × 3. Other stock is left alone. */
function repriceWipers(items) {
  return repriceCategory(items, (category) => category === WIPER_CATEGORY);
}

function guessCategory(text) {
  const hay = String(text || "").toLowerCase();
  for (const [needle, id] of GUESS_RULES) {
    if (hay.includes(needle)) return id;
  }
  if (/\b\d{3}\s*\/\s*\d{2}\s*r\s*\d{2}\b/i.test(hay) || /\b\d{3}\s*r\s*\d{2}\s*c?\b/i.test(hay)) return "tyre";
  if (/\bbat\b/.test(hay)) return "battery";
  return "";
}

function cleanText(value, max) {
  return String(value || "").trim().slice(0, max);
}

function normalizeItem(raw) {
  const category = categoryById(raw?.category);
  const split = tyreStewardship.tyreCostFields(raw);
  const costPrice = split.costPrice;
  const sellRaw = raw?.sellPrice;
  const sellPrice =
    sellRaw == null || sellRaw === ""
      ? category?.id === "tyre"
        ? tyreSellPrice({ ...raw, ...split, costPrice })
        : suggestPrice(costPrice, category?.id, raw?.fitment).sell
      : roundMoney(Math.max(0, Number(sellRaw) || 0));
  return {
    id: cleanText(raw?.id, 80),
    category: category ? category.id : "",
    name: cleanText(raw?.name, 160),
    partNumber: cleanText(raw?.partNumber, 80),
    brand: cleanText(raw?.brand, 80),
    supplier: supplierNames.canonicalSupplierName(cleanText(raw?.supplier, 120)),
    fitment: cleanText(raw?.fitment, 240),
    unit: category ? category.unit : "each",
    qtyOnHand: Math.max(0, roundQty(raw?.qtyOnHand)),
    tyrePrice: split.tyrePrice,
    stewardshipFee: split.stewardshipFee,
    costPrice,
    sellPrice,
    notes: cleanText(raw?.notes, 400),
    createdAt: cleanText(raw?.createdAt, 40),
    updatedAt: cleanText(raw?.updatedAt, 40),
  };
}

function presentItem(item) {
  const category = categoryById(item.category);
  let price = suggestPrice(item.costPrice, item.category, item.fitment);
  if (item.category === "tyre") {
    const sell = tyreSellPrice(item);
    const incl = roundMoney(sell * (1 + GST_RATE));
    price = { ...price, band: "tyre", sell, sellMin: sell, sellMax: sell, sellIncl: incl, sellMinIncl: incl, sellMaxIncl: incl };
  }
  return {
    ...item,
    categoryLabel: category ? category.label : "",
    unit: category ? category.unit : item.unit || "each",
    price,
  };
}

function partKey(value) {
  return String(value || "").replace(/\s+/g, "").toUpperCase();
}

function nameKey(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function leadingPartCode(value) {
  const match = String(value || "")
    .trim()
    .match(/^([A-Za-z]?\d{3,6}[A-Za-z]?)\b/);
  return match ? partKey(match[1]) : "";
}

function sameSupplier(a, b) {
  const left = supplierNames.supplierMatchKey(a);
  const right = supplierNames.supplierMatchKey(b);
  return !left || !right || left === right;
}

/** Invoice supplier "AA" is the same company as "AA Battery Service". */
function batterySuppliersCompatible(a, b) {
  if (sameSupplier(a, b)) return true;
  const keys = [supplierNames.supplierMatchKey(a), supplierNames.supplierMatchKey(b)].sort();
  return keys[0] === "aa" && keys[1].startsWith("aabattery");
}

function batteryGroupSupplier(supplier) {
  const key = supplierNames.supplierMatchKey(supplier);
  if (key === "aa" || key.startsWith("aabattery")) return "aabattery";
  return key;
}

function keepRicherSupplier(current, incoming) {
  if (!incoming) return current || "";
  if (!current) return incoming;
  const cur = supplierNames.supplierMatchKey(current);
  const inc = supplierNames.supplierMatchKey(incoming);
  if (inc === "aa" && cur.startsWith("aabattery")) return current;
  return incoming;
}

function batteryPartKey(input, items) {
  const codes = [
    partKey(input?.partNumber),
    leadingPartCode(input?.name),
    leadingPartCode(input?.rawLineText),
  ].filter(Boolean);
  for (const code of codes) {
    if ((items || []).some((row) => row.category === "battery" && partKey(row.partNumber) === code)) return code;
  }
  return String(input?.category || "") === "battery" ? partKey(input?.partNumber) : "";
}

function looksLikeBattery(input, items) {
  const blob = `${input?.name || ""} ${input?.partNumber || ""} ${input?.rawLineText || ""}`;
  if (/\bbattery\b/i.test(blob) || /\bbat\b/i.test(blob)) return true;
  return Boolean(batteryPartKey(input, items));
}

/** Tyres reuse one part code across sizes, so a tyre also needs the same name to be the same stock line. */
function nameMustMatch(category) {
  return category === "tyre";
}

const MAZZINI_225_NAME = "225/65R17(102H) H/T MAZZINI ECOSAVER ND";
const MAZZINI_225_PART = "225/65R17";

/** The two Wing Tyre lines for this size are the same Ecosaver, split by a duplicated invoice name. */
function isWingMazzini225(item) {
  if (item?.category !== "tyre") return false;
  if (supplierNames.supplierMatchKey(item.supplier) !== supplierNames.supplierMatchKey("Wing Tyre")) return false;
  const hay = `${item.name || ""} ${item.partNumber || ""}`.toLowerCase().replace(/\s+/g, "");
  return hay.includes("225/65r17") && hay.includes("mazzini");
}

function planMazzini225Merge(items, referencedIds) {
  const hits = (items || []).filter(isWingMazzini225);
  if (!hits.length) return null;
  const referenced = referencedIds instanceof Set ? referencedIds : new Set(referencedIds || []);
  const keeper =
    hits.find((item) => referenced.has(item.id)) ||
    hits.slice().sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")))[0];
  const dropIds = hits.filter((item) => item.id !== keeper.id).map((item) => item.id);
  const qty = roundQty(hits.reduce((sum, item) => sum + (Number(item.qtyOnHand) || 0), 0));
  const tidy =
    keeper.name !== MAZZINI_225_NAME ||
    String(keeper.partNumber || "") !== MAZZINI_225_PART ||
    roundQty(keeper.qtyOnHand) !== qty;
  if (!dropIds.length && !tidy) return null;
  return {
    keeperId: keeper.id,
    dropIds,
    qty,
    name: MAZZINI_225_NAME,
    partNumber: MAZZINI_225_PART,
  };
}

/** Exact name and category. Engine oil and every other category stay on this path. */
function findMatchExact(items, input) {
  const list = items || [];
  const category = String(input?.category || "");
  const key = partKey(input?.partNumber);
  const name = nameKey(input?.name);
  if (key) {
    const hits = list.filter((row) => {
      if (row.category !== category || partKey(row.partNumber) !== key) return false;
      if (nameMustMatch(category) && name && nameKey(row.name) !== name) return false;
      return true;
    });
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) {
      const supplier = nameKey(input?.supplier);
      return (
        hits.find((row) => nameKey(row.supplier) === supplier && nameKey(row.name) === name) ||
        hits.find((row) => nameKey(row.supplier) === supplier) ||
        hits[0]
      );
    }
    return null;
  }
  const supplier = nameKey(input?.supplier);
  if (!name) return null;
  return (
    list.find(
      (row) =>
        row.category === category &&
        nameKey(row.name) === name &&
        nameKey(row.supplier) === supplier
    ) || null
  );
}

/**
 * A battery part number wins over the short invoice wording.
 * "BAT Calcium" for 3224 joins the consignment battery instead of a second line.
 */
function findBatteryMatch(items, input) {
  const list = items || [];
  const key = batteryPartKey(input, list);
  const name = nameKey(input?.name);
  const supplier = supplierNames.supplierMatchKey(input?.supplier);
  if (key) {
    let hits = list.filter((row) => row.category === "battery" && partKey(row.partNumber) === key);
    const supplied = hits.filter((row) => sameSupplier(row.supplier, input?.supplier));
    if (supplied.length) hits = supplied;
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) {
      return (
        hits.find((row) => supplierNames.supplierMatchKey(row.supplier) === supplier && nameKey(row.name) === name) ||
        hits.find((row) => /consignment/i.test(row.notes || "")) ||
        hits[0]
      );
    }
  }
  if (!name) return null;
  return (
    list.find(
      (row) =>
        row.category === "battery" &&
        nameKey(row.name) === name &&
        sameSupplier(row.supplier, input?.supplier)
    ) || null
  );
}

/** "5W30", "5W-30" and "5w 30" are the same grade. */
function oilGrade(text) {
  const match = String(text || "").match(/(\d{1,2})\s*w\s*[- ]?\s*(\d{2})\b/i);
  if (!match) return "";
  return `${Number(match[1])}W-${match[2]}`;
}

function oilGradeText(row) {
  return `${row?.name || ""} ${row?.partNumber || ""} ${row?.notes || ""}`;
}

function oilsForGrade(items, grade) {
  if (!grade) return [];
  return (items || []).filter((row) => {
    if (!row || oilGrade(oilGradeText(row)) !== grade) return false;
    return row.category === "engine_oil" || row.unit === "litre";
  });
}

function blankSupplier(value) {
  return !supplierNames.supplierMatchKey(value);
}

/**
 * Same grade and same supplier share one stock line.
 * A different supplier is a different line.
 * A workshop invoice that does not name the supplier uses the newest drum that still has oil.
 */
function pickEngineOil(items, grade, supplier) {
  const hits = oilsForGrade(items, grade);
  if (!hits.length) return null;
  const wanted = supplierNames.supplierMatchKey(supplier);
  if (wanted) {
    const supplied = hits.filter((row) => {
      const key = supplierNames.supplierMatchKey(row.supplier);
      return Boolean(key) && key === wanted;
    });
    if (supplied.length === 1) return supplied[0];
    if (supplied.length > 1) return null;
    const awaiting = hits.filter((row) => blankSupplier(row.supplier));
    return awaiting.length === 1 ? awaiting[0] : null;
  }
  if (hits.length === 1) return hits[0];
  const suppliers = new Set(hits.map((row) => supplierNames.supplierMatchKey(row.supplier)));
  if (suppliers.size < 2) return null;
  const inStock = hits.filter((row) => Number(row.qtyOnHand) > 0);
  const pool = inStock.length ? inStock : hits;
  if (pool.length === 1) return pool[0];
  return pool
    .slice()
    .sort((a, b) => String(b.createdAt || b.updatedAt || "").localeCompare(String(a.createdAt || a.updatedAt || "")))[0];
}

function matchEngineOil(items, text, supplier) {
  const grade = oilGrade(text);
  const hits = oilsForGrade(items, grade);
  let wanted = supplier;
  if (blankSupplier(wanted)) {
    const mentioned = hits.filter((row) => {
      const name = String(row.supplier || "").trim();
      return name.length >= 3 && String(text || "").toLowerCase().includes(name.toLowerCase());
    });
    if (mentioned.length === 1) wanted = mentioned[0].supplier;
  }
  return pickEngineOil(items, grade, wanted);
}

/**
 * A $0 invoice line often says "5W-30 6.9L" with qty 1.
 * The litres in the wording are what left the drum. A priced line keeps its qty.
 */
function oilFillQty(line) {
  const qty = roundQty(Math.max(0, Number(line?.qty) || 0));
  const price = Number(line?.unitPriceIncl) || Number(line?.gstInclUnit) || 0;
  if (price > 0) return qty;
  const text = `${line?.description || ""} ${line?.partNumber || ""}`;
  if (!oilGrade(text) && !/机油|engine oil|magnatec/i.test(text)) return qty;
  const fills = [];
  const re = /(\d+(?:\.\d+)?)\s*(?:l|litres?|ltr)\b/gi;
  let found;
  while ((found = re.exec(text))) fills.push(Number(found[1]));
  const fill = fills.find((n) => n >= 0.5 && n <= 12);
  if (fill != null && (qty === 0 || qty === 1)) return roundQty(fill);
  return qty;
}

/** A supplier line for one 205L drum is 205 litres, not 1 each. Qty already in litres is left as entered. */
function expandOilDrumPurchase(input) {
  const text = `${input?.name || ""} ${input?.partNumber || ""} ${input?.rawLineText || ""} ${input?.notes || ""}`;
  const grade = oilGrade(text);
  if (!grade) return input || {};
  const pack = text.match(/(\d{2,3}(?:\.\d+)?)\s*(?:l|litres?|ltr)\b/i);
  if (!pack) return input || {};
  const packLitres = Number(pack[1]);
  if (!(packLitres >= 20)) return input || {};
  const drums = roundQty(input?.qty);
  if (!(drums > 0) || drums > 10) return input || {};
  const litres = roundQty(drums * packLitres);
  const drumCost = Number(input?.costPrice) || 0;
  return {
    ...input,
    category: input?.category || "engine_oil",
    qty: litres,
    costPrice: drumCost > 40 ? roundMoney(drumCost / litres) : drumCost,
  };
}

/** Cost and sell from the latest oil receipt. The same grade wins over a different grade. */
function lastOilPurchase(items, movements, grade) {
  const oils = (items || []).filter(
    (row) => row && (row.category === "engine_oil" || row.unit === "litre") && oilGrade(oilGradeText(row))
  );
  const byId = new Map(oils.map((row) => [row.id, row]));
  const receipts = (movements || [])
    .filter((row) => byId.has(row.itemId) && Number(row.qtyDelta) > 0 && Number(row.costPrice) > 0)
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  const picked =
    receipts.find((row) => oilGrade(oilGradeText(byId.get(row.itemId))) === grade) || receipts[0];
  const fromStock = () => {
    const priced = oils.filter((row) => Number(row.costPrice) > 0);
    return (
      priced.find((row) => oilGrade(oilGradeText(row)) === grade) ||
      priced.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))[0] ||
      null
    );
  };
  const item = picked ? byId.get(picked.itemId) : fromStock();
  if (!item || !(Number(item.costPrice) > 0 || (picked && Number(picked.costPrice) > 0))) return null;
  const costPrice = roundMoney(picked ? picked.costPrice : item.costPrice);
  const sellPrice = Number(item.sellPrice) > 0 ? roundMoney(item.sellPrice) : suggestPrice(costPrice, "engine_oil").sell;
  return {
    costPrice,
    sellPrice,
    supplier: item.supplier || (picked && picked.supplier) || "",
    brand: item.brand || "",
  };
}

function oilOpeningMovement(row) {
  return /before supplier invoice/i.test(row?.note || "") && Number(row?.qtyDelta) >= 20;
}

/** This grade was already booked before its supplier invoice, even if the supplier was filled in later. */
function gradeHasOilOpening(items, movements, grade) {
  const ids = new Set(oilsForGrade(items, grade).map((row) => row.id));
  return (movements || []).some((row) => ids.has(row.itemId) && oilOpeningMovement(row));
}

/**
 * Two server starts can each add a 205L drum when the first line's supplier is filled in
 * between them. Keep the earliest opening and drop a later line that was never used.
 */
function collapseDuplicateOilOpenings(items, movements) {
  const groups = new Map();
  for (const movement of movements || []) {
    if (!oilOpeningMovement(movement)) continue;
    const item = (items || []).find((row) => row.id === movement.itemId);
    if (!item) continue;
    const grade = oilGrade(oilGradeText(item));
    if (!grade) continue;
    if (!groups.has(grade)) groups.set(grade, []);
    const list = groups.get(grade);
    if (!list.some((entry) => entry.item.id === item.id)) list.push({ item, movement });
  }
  const removed = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => String(a.movement.createdAt || "").localeCompare(String(b.movement.createdAt || "")));
    const keeper = list[0].item;
    for (const extra of list.slice(1)) {
      const used = (movements || []).some(
        (row) => row.itemId === extra.item.id && !oilOpeningMovement(row)
      );
      if (used) continue;
      const index = items.indexOf(extra.item);
      if (index >= 0) items.splice(index, 1);
      for (let i = movements.length - 1; i >= 0; i -= 1) {
        if (movements[i].itemId === extra.item.id) movements.splice(i, 1);
      }
      removed.push({ id: extra.item.id, keeperId: keeper.id });
    }
  }
  return removed;
}

/**
 * Book a drum that is already in use before its supplier invoice arrives.
 * A different supplier gets its own stock line. Cost and sell are copied from the last
 * oil purchase; the supplier name stays blank until that invoice is added.
 * A later receipt of the same litres updates the cost and does not add the drum again.
 */
function addBulkOilOpening(items, movements, spec, now) {
  const grade = oilGrade(spec?.grade) || "";
  const litres = roundQty(spec?.litres);
  if (!grade || !(litres >= 20)) return null;
  if (gradeHasOilOpening(items, movements, grade)) return null;
  const awaiting = oilsForGrade(items, grade).filter((row) => blankSupplier(row.supplier));
  if (awaiting.length > 1) return null;
  const existing = awaiting[0] || null;
  let item = existing;
  let created = false;
  const prior = lastOilPurchase(items, movements, grade);
  if (!item) {
    created = true;
    item = normalizeItem({
      id: cleanText(spec?.id, 80),
      category: "engine_oil",
      name: cleanText(spec?.name, 160) || `Engine oil ${grade}`,
      partNumber: grade,
      supplier: "",
      qtyOnHand: 0,
      costPrice: prior?.costPrice || 0,
      sellPrice: prior?.sellPrice || 0,
      notes: "Supplier invoice not in yet",
      createdAt: now,
      updatedAt: now,
    });
    if (!item.id) return null;
    items.push(item);
  } else if (!(Number(item.costPrice) > 0) && prior) {
    item.costPrice = prior.costPrice;
    if (!(Number(item.sellPrice) > 0)) item.sellPrice = prior.sellPrice;
  }
  item.qtyOnHand = roundQty(item.qtyOnHand + litres);
  item.updatedAt = now;
  const movement = {
    id: cleanText(spec?.movementId, 80),
    itemId: item.id,
    qtyDelta: litres,
    qtyAfter: item.qtyOnHand,
    costPrice: item.costPrice,
    supplier: item.supplier || "",
    invoiceNo: "",
    supplierInvoiceId: "",
    candidateId: "",
    note: `${litres} L received before supplier invoice`,
    createdAt: now,
  };
  movements.push(movement);
  return { item, movement, created };
}

/** The supplier invoice for a drum already on the shelf: save the cost, keep the litres. */
function settleAwaitingOilInvoice(item, movements, input, now) {
  const invoiceNo = cleanText(input?.invoiceNo, 80);
  const supplierInvoiceId = cleanText(input?.supplierInvoiceId, 80);
  if (!item || (!invoiceNo && !supplierInvoiceId)) return null;
  const litres = roundQty(input?.qty);
  const movement = (movements || []).find(
    (row) =>
      row.itemId === item.id &&
      !String(row.invoiceNo || "").trim() &&
      !String(row.supplierInvoiceId || "").trim() &&
      /before supplier invoice/i.test(row.note || "") &&
      Math.abs(roundQty(row.qtyDelta) - litres) < 0.05
  );
  if (!movement) return null;
  if (Number(input?.costPrice) > 0) item.costPrice = roundMoney(input.costPrice);
  if (input?.sellPrice != null && input.sellPrice !== "" && !(Number(item.sellPrice) > 0)) {
    item.sellPrice = roundMoney(input.sellPrice);
  }
  if (input?.supplier) item.supplier = keepRicherSupplier(item.supplier, cleanText(input.supplier, 120));
  if (!item.partNumber && input?.partNumber) item.partNumber = cleanText(input.partNumber, 80);
  item.updatedAt = now;
  movement.invoiceNo = invoiceNo;
  movement.supplierInvoiceId = supplierInvoiceId;
  movement.candidateId = cleanText(input?.candidateId, 80);
  movement.costPrice = item.costPrice;
  movement.supplier = item.supplier || "";
  return movement;
}

function findMatch(items, input) {
  const category = String(input?.category || "");
  const text = `${input?.name || ""} ${input?.partNumber || ""} ${input?.rawLineText || ""}`;
  if (category === "engine_oil" || oilGrade(text)) {
    const byGrade = matchEngineOil(items, text, input?.supplier);
    if (byGrade) return byGrade;
    if (category === "engine_oil") return findMatchExact(items, input);
  }
  if (category === "battery" || looksLikeBattery(input, items)) {
    return findBatteryMatch(items, input);
  }
  return findMatchExact(items, input);
}

/** Fold extra battery lines that share a supplier part number. Engine oil is left as stored. */
function planSamePartMerge(items, referencedIds) {
  const referenced = referencedIds instanceof Set ? referencedIds : new Set(referencedIds || []);
  const groups = new Map();
  for (const item of items || []) {
    if (!item || item.category !== "battery") continue;
    const key = partKey(item.partNumber);
    if (key.length < 3) continue;
    const bucket = `${batteryGroupSupplier(item.supplier)}::${key}`;
    if (!groups.has(bucket)) groups.set(bucket, []);
    groups.get(bucket).push(item);
  }
  const plans = [];
  for (const hits of groups.values()) {
    if (hits.length < 2) continue;
    const categories = new Set(hits.map((item) => item.category));
    const consignment = hits.filter((item) => /consignment/i.test(item.notes || ""));
    if (categories.size > 1) continue;
    const keeper =
      (consignment.length === 1 ? consignment[0] : null) ||
      hits.find((item) => referenced.has(item.id)) ||
      hits
        .slice()
        .sort(
          (a, b) =>
            (b.name || "").length - (a.name || "").length ||
            String(a.createdAt || "").localeCompare(String(b.createdAt || ""))
        )[0];
    const dropIds = hits.filter((item) => item.id !== keeper.id).map((item) => item.id);
    if (!dropIds.length) continue;
    plans.push({
      keeperId: keeper.id,
      dropIds,
      qty: roundQty(hits.reduce((sum, item) => sum + (Number(item.qtyOnHand) || 0), 0)),
    });
  }
  const dropping = new Set(plans.flatMap((plan) => plan.dropIds));
  for (const item of items || []) {
    if (!item || dropping.has(item.id) || partKey(item.partNumber) || item.category !== "battery") continue;
    const code = leadingPartCode(item.name);
    if (!code) continue;
    const peers = (items || []).filter(
      (row) =>
        row !== item &&
        !dropping.has(row.id) &&
        partKey(row.partNumber) === code &&
        batterySuppliersCompatible(row.supplier, item.supplier) &&
        row.category === "battery"
    );
    if (peers.length !== 1) continue;
    const keeper = peers[0];
    const qty = roundQty((Number(keeper.qtyOnHand) || 0) + (Number(item.qtyOnHand) || 0));
    const existing = plans.find((plan) => plan.keeperId === keeper.id);
    if (existing) {
      existing.dropIds.push(item.id);
      existing.qty = roundQty(existing.qty + (Number(item.qtyOnHand) || 0));
    } else {
      plans.push({ keeperId: keeper.id, dropIds: [item.id], qty });
    }
    dropping.add(item.id);
  }
  return plans;
}

function assertItem(item) {
  if (!categoryById(item.category)) throw stockError("Choose a category.");
  if (!item.name) throw stockError("Enter a part name.");
  if (!(item.costPrice >= 0)) throw stockError("Enter a cost price.");
}

function searchItems(items, query, category) {
  const cat = String(category || "").trim();
  let rows = items.filter((row) => row.category && row.name);
  if (cat) rows = rows.filter((row) => row.category === cat);
  const q = String(query || "").trim().toLowerCase();
  if (!q) {
    return rows.sort((a, b) => a.name.localeCompare(b.name) || a.partNumber.localeCompare(b.partNumber));
  }
  const terms = q.split(/\s+/).filter(Boolean);
  const qFlat = q.replace(/\s+/g, "");
  const scored = [];
  for (const item of rows) {
    const label = categoryById(item.category)?.label || "";
    const hay = [item.name, item.partNumber, item.brand, item.supplier, item.fitment, item.notes, label]
      .join(" ")
      .toLowerCase();
    if (!terms.every((term) => hay.includes(term))) continue;
    const pn = partKey(item.partNumber).toLowerCase();
    let score = 0;
    if (pn && pn === qFlat) score += 100;
    else if (pn && pn.includes(qFlat)) score += 40;
    if (item.name.toLowerCase().includes(q)) score += 20;
    if (String(item.fitment || "").toLowerCase().includes(q)) score += 15;
    if (label.toLowerCase().includes(q)) score += 5;
    scored.push({ item, score });
  }
  scored.sort(
    (a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name)
  );
  return scored.map((row) => row.item);
}

function applyReceive(items, movements, input, now) {
  const source = expandOilDrumPurchase(input);
  const guessed = guessCategory(`${source?.name || ""} ${source?.partNumber || ""} ${source?.notes || ""}`);
  const draft = normalizeItem({
    ...source,
    category: source?.category || guessed,
    qtyOnHand: 0,
  });
  assertItem(draft);
  const qty = roundQty(source?.qty);
  if (!(qty > 0)) throw stockError("Enter a quantity greater than 0.");
  const candidateId = cleanText(source?.candidateId, 80);
  const priorReceipt = liveInvoiceReceipt(items, movements, source);
  if (priorReceipt) {
    return {
      item: priorReceipt.item,
      created: false,
      already: true,
      movement: priorReceipt.movement,
    };
  }
  let item = findMatch(items, { ...draft, rawLineText: source?.rawLineText });
  if (item) {
    const settled = settleAwaitingOilInvoice(item, movements, source, now);
    if (settled) {
      return { item, created: false, already: true, settled: true, movement: settled };
    }
  }
  let created = false;
  if (!item) {
    created = true;
    item = {
      ...draft,
      id: cleanText(input?.id, 80),
      qtyOnHand: 0,
      createdAt: now,
    };
    if (!item.id) throw stockError("Could not create this stock line.");
    items.push(item);
  }
  item.name = item.name || draft.name;
  item.partNumber = draft.partNumber || item.partNumber;
  item.brand = draft.brand || item.brand;
  item.supplier = created ? draft.supplier || item.supplier : keepRicherSupplier(item.supplier, draft.supplier);
  if (draft.fitment) item.fitment = draft.fitment;
  item.tyrePrice = draft.tyrePrice;
  item.stewardshipFee = draft.stewardshipFee;
  item.costPrice = draft.costPrice;
  if (input?.sellPrice != null && input.sellPrice !== "") item.sellPrice = draft.sellPrice;
  else if (created) item.sellPrice = draft.sellPrice;
  item.unit = categoryById(item.category)?.unit || item.unit;
  item.qtyOnHand = roundQty(item.qtyOnHand + qty);
  item.updatedAt = now;
  const movement = {
    id: cleanText(input?.movementId, 80),
    itemId: item.id,
    qtyDelta: qty,
    qtyAfter: item.qtyOnHand,
    costPrice: item.costPrice,
    supplier: item.supplier,
    invoiceNo: cleanText(input?.invoiceNo, 80),
    supplierInvoiceId: cleanText(input?.supplierInvoiceId, 80),
    candidateId,
    note: cleanText(input?.note, 160) || "Received",
    createdAt: now,
  };
  return { item, created, already: false, movement };
}

function liveInvoiceReceipt(items, movements, input) {
  const candidateId = cleanText(input?.candidateId, 80);
  const invoiceId = cleanText(input?.supplierInvoiceId, 80);
  const part = partKey(input?.partNumber);
  const name = nameKey(input?.name);
  const live = new Map((items || []).map((row) => [row.id, row]));
  for (const movement of movements || []) {
    const item = live.get(movement.itemId);
    if (!item) continue;
    const nameOk = (itemName) =>
      !name || itemName === name || (Boolean(part) && !nameMustMatch(item.category));
    if (candidateId && String(movement.candidateId || "") === candidateId) {
      const itemGrade = oilGrade(oilGradeText(item));
      const lineGrade = oilGrade(`${input?.name || ""} ${input?.partNumber || ""} ${input?.rawLineText || ""}`);
      if (itemGrade && itemGrade === lineGrade) return { item, movement };
      const itemPart = partKey(item.partNumber);
      const samePart = !part || itemPart === part;
      if (samePart && nameOk(nameKey(item.name))) return { item, movement };
      continue;
    }
    if (!invoiceId || String(movement.supplierInvoiceId || "") !== invoiceId) continue;
    const itemPart = partKey(item.partNumber);
    const itemName = nameKey(item.name);
    if (part && itemPart === part && nameOk(itemName)) return { item, movement };
    if (!part && !itemPart && name && itemName === name) return { item, movement };
  }
  return null;
}

function stockedCandidateIdSet(candidates, items, movements) {
  const live = new Map((items || []).map((row) => [row.id, row]));
  const receipts = [];
  for (const movement of movements || []) {
    const item = live.get(movement.itemId);
    if (!item) continue;
    receipts.push({
      candidateId: String(movement.candidateId || "").trim(),
      invoiceId: String(movement.supplierInvoiceId || "").trim(),
      part: partKey(item.partNumber),
      name: nameKey(item.name),
      category: item.category,
      grade: oilGrade(oilGradeText(item)),
    });
  }
  const ids = new Set();
  for (const row of candidates || []) {
    const invoiceId = String(row.supplierInvoiceId || "").trim();
    const part = partKey(row.partNumberCandidate);
    const name = nameKey(row.descriptionCandidate);
    const lineGrade = oilGrade(
      `${row.descriptionCandidate || ""} ${row.partNumberCandidate || ""} ${row.rawLineText || ""}`
    );
    const hit = receipts.some((receipt) => {
      const sameOil =
        Boolean(lineGrade) && receipt.grade === lineGrade && receipt.candidateId && receipt.candidateId === row.id;
      const samePart =
        Boolean(part) &&
        receipt.part === part &&
        (receipt.name === name || !nameMustMatch(receipt.category));
      const sameBlankPart = !part && !receipt.part && Boolean(name) && receipt.name === name;
      if (!samePart && !sameBlankPart && !sameOil) return false;
      if (receipt.candidateId && receipt.candidateId === row.id) return true;
      return Boolean(receipt.invoiceId) && receipt.invoiceId === invoiceId;
    });
    if (hit) ids.add(row.id);
  }
  return ids;
}

function findByPartNumber(items, partNumber, supplier) {
  const key = partKey(partNumber);
  if (!key) return null;
  const hits = (items || []).filter((row) => partKey(row.partNumber) === key);
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    const supplierKey = nameKey(supplier);
    return hits.find((row) => nameKey(row.supplier) === supplierKey) || null;
  }
  return null;
}

/** Lines ignored or marked as tools stay off the shelf. */
function lineCountsAsStock(decision) {
  const value = String(decision || "pending");
  return value !== "rejected" && value !== "tool";
}

/**
 * Receive supplier-invoice lines into stock.
 * The same candidate is only added once, so saving the invoice again does not double the qty.
 */
function receiveSupplierInvoice(items, movements, invoice, candidates, now, newId) {
  const added = [];
  const already = [];
  const skipped = [];
  const overrides = new Map(
    (invoice?.lines || []).map((row) => [String(row.id || ""), row])
  );
  const paired = tyreStewardship.pairStewardshipFees(candidates);
  for (const line of paired) {
    const id = String(line?.id || "");
    const decision = String(line?.decision || "pending");
    const override = overrides.get(id) || {};
    const name = String(override.name || line?.descriptionCandidate || "").trim();
    const partNumber = String(override.partNumber || line?.partNumberCandidate || "").trim();
    if (!lineCountsAsStock(decision)) continue;
    const qty = roundQty(override.qty != null ? override.qty : line?.qtyCandidate);
    if (!name || !(qty > 0)) {
      skipped.push({ id, name: name || partNumber || "Line", reason: "Missing part name or qty" });
      continue;
    }
    if (tyreStewardship.isStewardshipCandidate(line)) {
      skipped.push({ id, name, reason: "Stewardship is added onto the tyre" });
      continue;
    }
    const supplier = String(invoice?.supplier || line?.supplierCandidate || "").trim();
    const guessed = guessCategory(`${name} ${partNumber} ${line?.rawLineText || ""}`);
    const existing = findMatch(items, {
      category: guessed,
      name,
      partNumber,
      supplier,
      rawLineText: line?.rawLineText,
    });
    const category = guessed || existing?.category || "";
    if (!category) {
      skipped.push({ id, name, reason: "Category not recognised" });
      continue;
    }
    let result;
    try {
      result = applyReceive(
        items,
        movements,
        {
          id: newId(),
          movementId: newId(),
          category,
          name,
          partNumber,
          supplier,
          rawLineText: line?.rawLineText,
          qty,
          tyrePrice: line?.tyrePriceCandidate,
          stewardshipFee: line?.stewardshipFeeCandidate,
          costPrice:
            override.costPrice != null
              ? override.costPrice
              : line?.stewardshipFeeCandidate > 0
                ? line.stockCostCandidate
                : line?.costPriceCandidate,
          candidateId: id,
          supplierInvoiceId: String(invoice?.id || ""),
          invoiceNo: String(invoice?.invoiceNo || ""),
          note: invoice?.invoiceNo ? `Invoice ${invoice.invoiceNo}` : "Supplier invoice",
        },
        now
      );
    } catch (err) {
      skipped.push({ id, name, reason: err.message || "Could not add to stock" });
      continue;
    }
    if (result.already) {
      already.push({ id, name: result.item?.name || name });
      continue;
    }
    if (result.movement) movements.push(result.movement);
    added.push({
      id,
      name: result.item?.name || name,
      qty,
      created: result.created,
    });
  }
  return { added, already, skipped };
}

/**
 * Carry a part number / name correction on a stocked invoice line over to stock.
 * A stock item only this line received is renamed; if the item is shared with other
 * receipts, or the corrected part already exists, this line's qty moves to the right item.
 */
function syncEditedInvoiceLine(items, movements, before, after, now, newId) {
  const candidateId = cleanText(after?.id, 80);
  const oldPart = partKey(before?.partNumberCandidate);
  const oldName = nameKey(before?.descriptionCandidate);
  const newPartNumber = cleanText(after?.partNumberCandidate, 80);
  const newName = cleanText(after?.descriptionCandidate, 160);
  if (!candidateId) return [];
  if (oldPart === partKey(newPartNumber) && oldName === nameKey(newName)) return [];
  const changed = [];
  for (const movement of movements) {
    if (String(movement.candidateId || "") !== candidateId || !(Number(movement.qtyDelta) > 0)) continue;
    const item = items.find((row) => row.id === movement.itemId);
    if (!item) continue;
    const partNumber = partKey(item.partNumber) === oldPart ? newPartNumber : item.partNumber;
    const name = newName && nameKey(item.name) === oldName ? newName : item.name;
    if (partNumber === item.partNumber && name === item.name) continue;
    const others = movements.filter((row) => row !== movement && row.itemId === item.id);
    const shared = others.some((row) => Number(row.qtyDelta) > 0);
    const target = findMatch(
      items.filter((row) => row.id !== item.id),
      { category: item.category, partNumber, name, supplier: item.supplier }
    );
    if (!shared && !target) {
      item.partNumber = partNumber;
      item.name = name;
      item.updatedAt = now;
      changed.push(item);
      continue;
    }
    const qty = Math.min(roundQty(movement.qtyDelta), item.qtyOnHand);
    item.qtyOnHand = roundQty(item.qtyOnHand - qty);
    item.updatedAt = now;
    let dest = target;
    if (!dest) {
      dest = { ...item, id: newId(), partNumber, name, qtyOnHand: 0, createdAt: now };
      items.push(dest);
    }
    dest.qtyOnHand = roundQty(dest.qtyOnHand + qty);
    dest.updatedAt = now;
    movement.itemId = dest.id;
    movement.qtyAfter = dest.qtyOnHand;
    changed.push(item, dest);
    if (!others.length && item.qtyOnHand === 0) {
      items.splice(items.indexOf(item), 1);
    }
  }
  return changed;
}

function applyAdjust(item, input, now) {
  const delta = roundQty(input?.qtyDelta);
  if (!delta) throw stockError("Enter a quantity change.");
  const next = roundQty(item.qtyOnHand + delta);
  if (next < 0) {
    const onHand = item.unit === "litre" ? `${item.qtyOnHand} L` : String(item.qtyOnHand);
    throw stockError(`Only ${onHand} on hand.`);
  }
  item.qtyOnHand = next;
  item.updatedAt = now;
  return {
    id: cleanText(input?.movementId, 80),
    itemId: item.id,
    qtyDelta: delta,
    qtyAfter: item.qtyOnHand,
    costPrice: item.costPrice,
    supplier: item.supplier,
    invoiceNo: "",
    supplierInvoiceId: "",
    candidateId: "",
    note: cleanText(input?.note, 160) || (delta < 0 ? "Used" : "Added"),
    createdAt: now,
  };
}

module.exports = {
  CATEGORIES,
  BANDS,
  FILTER_MARKUP,
  GST_RATE,
  stockError,
  roundMoney,
  categoryById,
  isFilterCategory,
  BRAKE_PAD_INCL,
  brakePadRange,
  brakePadRetail,
  suggestPrice,
  repriceFilters,
  repriceBrakePads,
  repriceWipers,
  setTyreSettings,
  tyreSellPrice,
  guessCategory,
  oilGrade,
  matchEngineOil,
  oilFillQty,
  addBulkOilOpening,
  collapseDuplicateOilOpenings,
  normalizeItem,
  planMazzini225Merge,
  planSamePartMerge,
  findMatch,
  presentItem,
  searchItems,
  applyReceive,
  stockedCandidateIdSet,
  applyAdjust,
  lineCountsAsStock,
  receiveSupplierInvoice,
  syncEditedInvoiceLine,
  pairStewardshipFees: tyreStewardship.pairStewardshipFees,
  isStewardshipCandidate: tyreStewardship.isStewardshipCandidate,
  landedUnitCost: tyreStewardship.landedUnitCost,
  parseTyreOrderLines: tyreStewardship.parseTyreOrderLines,
};

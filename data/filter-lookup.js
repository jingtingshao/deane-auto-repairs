/** Plate → Navigator Pro oil / air / cabin filters → My2016 and workshop oil stock. */

const inventoryLib = require("./inventory");
const supplierNames = require("./supplier-names");
const crossref = require("./my2016-filter-crossref");
const repcoNavigator = require("./repco-navigator");

const SITE_URL = "https://ryco.co.nz/";
const CACHE_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 15000;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const cache = new Map();
let buildId = "";
let buildAt = 0;

function lookupError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function cleanPlate(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}

function fittedIncl(sellEx) {
  return money((Number(sellEx) || 0) * (1 + inventoryLib.GST_RATE));
}

function compact(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function yearLabel(details) {
  const min = String(details.yearMin || "").trim();
  const max = String(details.yearMax || "").trim();
  if (min && max && min !== max) return `${min}–${max}`;
  return min || max || "";
}

function vehicleFromDetails(id, details, fallbackLabel) {
  const year = yearLabel(details);
  const make = String(details.make || "").trim();
  const model = [details.model, details.subModel].filter(Boolean).join(" ").trim();
  const engine = String(details.engineDetails || details.engine || "").replace(/\s+/g, " ").trim();
  return {
    id,
    make,
    model,
    year,
    chassis: String(details.chassis || "").trim(),
    engine,
    details: String(details.vehicleDescription || fallbackLabel || "").replace(/\s+/g, " ").trim(),
    label: [make, model, year, engine].filter(Boolean).join(" · ") || fallbackLabel || "Vehicle",
    yearMin: details.yearMin || "",
    yearMax: details.yearMax || "",
    subModel: details.subModel || "",
    engineDetails: details.engineDetails || "",
  };
}

function groupProducts(groups, name) {
  const group = (groups || []).find((row) => String(row.name || "") === name);
  return (group?.products || [])
    .map((row) => ({
      partNo: String(row.partNo || "").trim(),
      grade: String(row.grade || "").trim(),
      note: String(row.footnote || "").trim(),
    }))
    .filter((row) => row.partNo);
}

function notFitted(products) {
  return products.some((row) => /^not fitted$/i.test(row.partNo));
}

function stockRows(items, category, partNumber) {
  const key = compact(partNumber);
  return (items || []).filter(
    (row) => row.category === category && compact(row.partNumber) === key
  );
}

function stockOffer(partNumber, items, category, name) {
  if (!partNumber) return null;
  const rows = stockRows(items, category, partNumber);
  const qty = rows.reduce((sum, row) => sum + (Number(row.qtyOnHand) || 0), 0);
  const priced = rows.find((row) => Number(row.sellPrice) > 0) || rows[0];
  return {
    partNumber,
    name: priced?.name || name || partNumber,
    qtyOnHand: qty,
    sellEx: Number(priced?.sellPrice) || 0,
    fittedIncl: fittedIncl(priced?.sellPrice),
    inStock: qty > 0,
    stockIds: rows.map((row) => row.id),
  };
}

function oilTokens(value) {
  const text = String(value || "").toUpperCase();
  const found = text.match(/[A-Z]{0,3}\d{2,5}[A-Z]{0,3}/g) || [];
  return found
    .map((token) => compact(token))
    .filter((token) => token && !/^U?J\d/.test(token) && !/^UJ/.test(token));
}

function oilKeys(rycoPart) {
  const raw = compact(rycoPart).replace(/ST$/, "");
  const keys = new Set([raw, compact(rycoPart)]);
  const spin = raw.match(/^R?(\d{3,5})(P?)$/);
  if (spin) {
    keys.add(spin[1]);
    keys.add(`${spin[1]}P`);
    keys.add(`R${spin[1]}`);
    keys.add(`R${spin[1]}P`);
  }
  const cartridge = raw.match(/^(Z\d+[A-Z]?)$/);
  if (cartridge) keys.add(cartridge[1]);
  return [...keys].filter(Boolean);
}

function oilFilterMatches(rycoPart, item) {
  if (!item || item.category !== "oil_filter") return false;
  const keys = new Set(oilKeys(rycoPart));
  const tokens = oilTokens(`${item.partNumber || ""} ${item.name || ""}`);
  if (keys.has(compact(item.partNumber))) return true;
  return tokens.some((token) => keys.has(token) || keys.has(token.replace(/ST$/, "")));
}

function oilStockMatches(rycoParts, items) {
  const parts = [...new Set((rycoParts || []).map((row) => String(row.partNo || row || "").trim()).filter(Boolean))];
  const hits = [];
  for (const item of items || []) {
    if (item.category !== "oil_filter") continue;
    const matched = parts.filter((part) => oilFilterMatches(part, item));
    if (!matched.length) continue;
    hits.push({
      id: item.id,
      partNumber: item.partNumber || "",
      name: item.name || "",
      supplier: item.supplier || "",
      supplierKey: supplierNames.supplierMatchKey(item.supplier),
      qtyOnHand: Number(item.qtyOnHand) || 0,
      sellEx: Number(item.sellPrice) || 0,
      fittedIncl: fittedIncl(item.sellPrice),
      matchedRyco: matched,
    });
  }
  hits.sort((a, b) => {
    const aq = a.qtyOnHand > 0 ? 0 : 1;
    const bq = b.qtyOnHand > 0 ? 0 : 1;
    if (aq !== bq) return aq - bq;
    return String(a.supplier).localeCompare(String(b.supplier)) || String(a.partNumber).localeCompare(String(b.partNumber));
  });
  return hits;
}

async function fetchJson(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": BROWSER_UA,
      Referer: SITE_URL,
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) {
    throw lookupError("Ryco did not return filters for that car.", 502);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw lookupError("Ryco did not return filters for that car.", 502);
  }
}

async function currentBuildId(fetchImpl, force) {
  if (!force && buildId && Date.now() - buildAt < 30 * 60 * 1000) return buildId;
  const response = await fetchImpl(SITE_URL, {
    headers: { Accept: "text/html", "User-Agent": BROWSER_UA },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const html = await response.text();
  const match = html.match(/"buildId":"([^"]+)"/);
  if (!match) throw lookupError("Ryco did not load.", 502);
  buildId = match[1];
  buildAt = Date.now();
  return buildId;
}

async function resultsForVehicle(vehicleId, fetchImpl) {
  const id = String(vehicleId || "").trim();
  if (!id) throw lookupError("That vehicle is not on this plate. Search again.", 400);
  let build = await currentBuildId(fetchImpl, false);
  const urlFor = (stamp) =>
    `${SITE_URL}_next/data/${stamp}/results/${encodeURIComponent(id)}.json?vehicleid=${encodeURIComponent(id)}`;
  try {
    return await fetchJson(urlFor(build), fetchImpl);
  } catch (err) {
    build = await currentBuildId(fetchImpl, true);
    return fetchJson(urlFor(build), fetchImpl);
  }
}

function presentFilters(payload, items, vehicleHint) {
  const data = payload?.pageProps?.data || payload || {};
  const details = data.vehicleDetails || {};
  const groups = data.groups || [];
  const oil = groupProducts(groups, "Oil Filter").filter((row) => !/^not fitted$/i.test(row.partNo));
  const air = groupProducts(groups, "Air Filter").filter((row) => !/^not fitted$/i.test(row.partNo));
  const cabin = groupProducts(groups, "Cabin Air Filter");
  const vehicle = vehicleFromDetails("", details, vehicleHint);
  const demio = crossref.demioAirPart({ ...details, ...vehicle });

  const airRows = air.map((row) => {
    const my2016 = crossref.airPartFor(row.partNo) || "";
    return {
      ryco: row.partNo,
      grade: row.grade,
      my2016,
      stock: my2016 ? stockOffer(my2016, items, "air_filter", `${my2016} air filter`) : null,
    };
  });
  if (demio && !airRows.some((row) => row.my2016 === "S420")) {
    airRows.push({
      ryco: "",
      grade: "Mazda Demio DEJFS",
      my2016: "S420",
      stock: stockOffer("S420", items, "air_filter", "S420 air filter"),
    });
  }

  const cabinFitted = !notFitted(cabin);
  const cabinRows = cabinFitted
    ? cabin
        .filter((row) => !/^not fitted$/i.test(row.partNo))
        .map((row) => {
          const my2016 = crossref.cabinPartFor(row.partNo) || "";
          return {
            ryco: row.partNo,
            grade: row.grade,
            my2016,
            stock: my2016 ? stockOffer(my2016, items, "cabin_filter", `${my2016} cabin filter`) : null,
          };
        })
    : [];

  const oilRows = oil.map((row) => ({
    ryco: row.partNo,
    grade: row.grade,
    stock: oilStockMatches([row.partNo], items),
  }));

  return {
    vehicle,
    oil: oilRows,
    air: airRows,
    cabin: cabinRows,
    cabinNotFitted: !cabinFitted,
    oilStock: oilStockMatches(
      oil.map((row) => row.partNo),
      items
    ),
  };
}

async function lookupPlate(plateInput, options = {}) {
  const plate = cleanPlate(plateInput);
  if (!plate || plate.length > 8) {
    throw lookupError("Enter the registration, for example ABC123.", 400);
  }
  const items = options.items || [];
  const vehicleId = String(options.vehicleId || "").trim();
  const searchImpl = options.searchPlate || repcoNavigator.searchPlate;
  const partsImpl = options.partsForVehicle || repcoNavigator.partsForVehicle;
  const cacheKey = plate;
  const hit = cache.get(cacheKey);
  const fresh = hit && Date.now() - hit.at < CACHE_MS ? hit.value : null;

  let value = fresh;
  if (!value) {
    let found;
    try {
      found = await searchImpl(plate);
    } catch (err) {
      if (err.status) throw err;
      throw lookupError("Navigator Pro did not answer. Try the plate again.", 502);
    }
    if (!found.length) {
      throw lookupError("No car found for that plate. Check the registration.", 404);
    }
    const vehicles = [];
    for (const row of found) {
      const presented = await partsImpl(row);
      const oil = (presented.oil || []).map((item) => ({
        ryco: item.partNo,
        grade: item.grade || "",
      }));
      const air = (presented.air || []).map((item) => ({
        ryco: item.partNo,
        grade: item.grade || "",
        my2016: crossref.airPartFor(item.partNo) || "",
      }));
      const cabin = (presented.cabin || []).map((item) => ({
        ryco: item.partNo,
        grade: item.grade || "",
        my2016: crossref.cabinPartFor(item.partNo) || "",
      }));
      vehicles.push({
        ...row,
        id: row.id,
        label: row.label,
        oilGrade: presented.oilGrade || "",
        oilGrades: presented.oilGrades || [],
        oilLitres: Number(presented.oilLitres) || 0,
        oil,
        air,
        cabin,
        cabinNotFitted: !cabin.length,
      });
    }
    value = { plate, vehicles, checkedAt: new Date().toISOString() };
    cache.set(cacheKey, { at: Date.now(), value });
  }

  const withStock = value.vehicles.map((vehicle) => {
    const oil = (vehicle.oil || []).map((row) => ({
      ...row,
      stock: oilStockMatches([row.ryco], items),
    }));
    const air = (vehicle.air || []).map((row) => ({
      ...row,
      stock: row.my2016 ? stockOffer(row.my2016, items, "air_filter", `${row.my2016} air filter`) : null,
    }));
    const cabin = (vehicle.cabin || []).map((row) => ({
      ...row,
      stock: row.my2016 ? stockOffer(row.my2016, items, "cabin_filter", `${row.my2016} cabin filter`) : null,
    }));
    return {
      ...vehicle,
      oil,
      air,
      cabin,
      oilStock: oilStockMatches(
        oil.map((row) => row.ryco),
        items
      ),
    };
  });

  const selected =
    (vehicleId && withStock.find((row) => row.id === vehicleId)) ||
    (withStock.length === 1 ? withStock[0] : null);
  if (vehicleId && !selected) {
    throw lookupError("That vehicle is not on this plate. Search again.", 400);
  }
  return {
    plate,
    vehicles: withStock,
    selectedId: selected?.id || "",
    needsChoice: !selected,
    oil: selected?.oil || [],
    air: selected?.air || [],
    cabin: selected?.cabin || [],
    cabinNotFitted: Boolean(selected?.cabinNotFitted),
    oilGrade: selected?.oilGrade || "",
    oilGrades: selected?.oilGrades || [],
    oilLitres: Number(selected?.oilLitres) || 0,
    oilStock: selected?.oilStock || [],
    cached: Boolean(fresh),
    checkedAt: value.checkedAt,
  };
}

function clearCache() {
  cache.clear();
  buildId = "";
  buildAt = 0;
}

function cleanRyco(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function rycoKind(part) {
  const key = compact(part);
  if (/^RCA/.test(key)) return "cabin";
  if (/^A\d/.test(key)) return "air";
  if (/^[RZ]\d/.test(key) || /^\d{3,5}P?$/.test(key)) return "oil";
  if (crossref.airPartFor(key)) return "air";
  if (crossref.cabinPartFor(key)) return "cabin";
  return "";
}

function stockChoices(partNumber, items, category) {
  const key = compact(partNumber);
  if (!key) return [];
  return (items || [])
    .filter((row) => row.category === category && compact(row.partNumber) === key)
    .map((row) => ({
      id: row.id || "",
      partNumber: row.partNumber || partNumber,
      name: row.name || partNumber,
      supplier: row.supplier || "",
      category,
      qtyOnHand: Number(row.qtyOnHand) || 0,
      sellEx: Number(row.sellPrice) || 0,
      fittedIncl: fittedIncl(row.sellPrice),
      inStock: (Number(row.qtyOnHand) || 0) > 0,
    }))
    .sort((a, b) => {
      const aq = a.qtyOnHand > 0 ? 0 : 1;
      const bq = b.qtyOnHand > 0 ? 0 : 1;
      if (aq !== bq) return aq - bq;
      return String(a.supplier).localeCompare(String(b.supplier)) || String(a.partNumber).localeCompare(String(b.partNumber));
    });
}

function cabinRycoRows(ryco) {
  const key = compact(ryco);
  const exact = crossref.cabinPartFor(key);
  if (exact || crossref.CABIN.has(key)) {
    return [{ ryco: key, my2016: exact || "" }];
  }
  if (key.length < 5) return [{ ryco: key, my2016: "" }];
  const prefix = [];
  for (const [rycoNo, my2016] of crossref.CABIN) {
    if (rycoNo.startsWith(key)) prefix.push({ ryco: rycoNo, my2016 });
  }
  return prefix.length ? prefix : [{ ryco: key, my2016: "" }];
}

function matchRyco(rycoInput, items) {
  const ryco = cleanRyco(rycoInput);
  if (!ryco || ryco.length < 3 || ryco.length > 16) {
    throw lookupError("Enter the Ryco number, for example R2620P, A1559, or RCA164P.", 400);
  }
  const kind = rycoKind(ryco);
  if (!kind) {
    throw lookupError("Enter a Ryco oil, air, or cabin number, for example R2620P, A1559, or RCA164P.", 400);
  }
  if (kind === "oil") {
    const stock = oilStockMatches([ryco], items);
    return {
      ryco,
      kind,
      label: "Oil filter",
      my2016: "",
      choices: stock.map((row) => ({
        id: row.id,
        partNumber: row.partNumber,
        name: row.name,
        supplier: row.supplier,
        category: "oil_filter",
        qtyOnHand: row.qtyOnHand,
        sellEx: row.sellEx,
        fittedIncl: row.fittedIncl,
        inStock: row.qtyOnHand > 0,
        matchedRyco: row.matchedRyco,
      })),
    };
  }
  const mapped =
    kind === "air"
      ? [{ ryco, my2016: crossref.airPartFor(ryco) || "" }]
      : cabinRycoRows(ryco);
  const category = kind === "air" ? "air_filter" : "cabin_filter";
  return {
    ryco,
    kind,
    label: kind === "air" ? "Air filter" : "Cabin filter",
    matches: mapped.map((row) => ({
      ryco: row.ryco,
      my2016: row.my2016,
      choices: row.my2016 ? stockChoices(row.my2016, items, category) : [],
    })),
  };
}

module.exports = {
  cleanPlate,
  cleanRyco,
  lookupPlate,
  matchRyco,
  clearCache,
  oilFilterMatches,
  oilStockMatches,
  oilKeys,
  presentFilters,
};

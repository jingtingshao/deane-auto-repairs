/** Plate → Battery Town size → AA battery we can sell.
 * Uses Battery Town’s public vehicle search. No workshop login is stored.
 */

const crypto = require("crypto");
const aaBatteries = require("./aa-batteries");
const my2016Batteries = require("./my2016-batteries");
const crossref = require("./battery-crossref");
const my2016Crossref = require("./my2016-crossref");
const inventoryLib = require("./inventory");

const SITE_URL = "https://batterytown.co.nz/find-a-battery";
const PLATE_URL = "https://batterytown.co.nz/vsapi/getplateresult";
const PARTS_URL = "https://batterytown.co.nz/vsapi/getpartslist";
const INFO_URL = "https://batterytown.co.nz/vehiclesearchapi/get_products_infos";
const CACHE_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 12000;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const cache = new Map();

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

function vehicleLabel(row) {
  return [row.make, row.model, row.year, row.engine].filter(Boolean).join(" · ");
}

function presentVehicle(row) {
  return {
    id: String(row.vehicleID || ""),
    make: String(row.make || "").trim(),
    model: String(row.model || "").trim(),
    year: String(row.year || "").trim(),
    chassis: String(row.seriesChassis || "").trim(),
    engine: String(row.engine || "").replace(/\s+/g, " ").trim(),
    details: String(row.details || "").replace(/\s+/g, " ").trim(),
    label: vehicleLabel({
      make: String(row.make || "").trim(),
      model: String(row.model || "").trim(),
      year: String(row.year || "").trim(),
      engine: String(row.engine || "").replace(/\s+/g, " ").trim(),
    }),
  };
}

function stockFor(partNumber, items) {
  const key = String(partNumber || "").replace(/\s+/g, "").toUpperCase();
  const rows = (items || []).filter(
    (row) =>
      row.category === "battery" &&
      String(row.partNumber || "").replace(/\s+/g, "").toUpperCase() === key
  );
  if (!rows.length) return null;
  const qty = rows.reduce((sum, row) => sum + (Number(row.qtyOnHand) || 0), 0);
  const priced = rows.find((row) => Number(row.sellPrice) > 0) || rows[0];
  return {
    qtyOnHand: qty,
    sellEx: Number(priced.sellPrice) || 0,
    name: priced.name || "",
  };
}

function aaOption(partNumber, items) {
  const line = aaBatteries.lineForPart(partNumber);
  const stock = stockFor(partNumber, items);
  const catalogue = line
    ? {
        name: line.name,
        type: String(line.fitment || ""),
        sellEx: line.sellPrice,
      }
    : null;
  const sellEx = stock?.sellEx || catalogue?.sellEx || 0;
  return {
    partNumber,
    name: stock?.name || catalogue?.name || `AA ${partNumber}`,
    fitment: catalogue?.type || "",
    qtyOnHand: stock ? stock.qtyOnHand : 0,
    fittedIncl: fittedIncl(sellEx),
    inCatalogue: Boolean(catalogue),
  };
}

function my2016Option(partNumber, items) {
  const line = my2016Batteries.lineForPart(partNumber);
  const stock = stockFor(partNumber, items);
  const sellEx = stock?.sellEx || line?.sellPrice || 0;
  return {
    partNumber,
    name: stock?.name || line?.name || `${partNumber} battery`,
    fitment: line?.fitment || "",
    qtyOnHand: stock ? stock.qtyOnHand : 0,
    fittedIncl: fittedIncl(sellEx),
    inCatalogue: Boolean(line),
  };
}

function mergeCookies(existing, response) {
  const jar = new Map();
  for (const part of String(existing || "").split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) jar.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  const list = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  for (const cookie of list) {
    const pair = String(cookie).split(";")[0];
    const eq = pair.indexOf("=");
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1));
  }
  return [...jar.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

async function openSiteSession(fetchImpl) {
  let cookies = "";
  let url = SITE_URL;
  for (let hop = 0; hop < 4; hop += 1) {
    const response = await fetchImpl(url, {
      method: "GET",
      redirect: "manual",
      headers: {
        Accept: "text/html",
        "User-Agent": BROWSER_UA,
        Cookie: cookies,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    cookies = mergeCookies(cookies, response);
    const location = response.headers.get("location");
    await response.text();
    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, url).href;
      continue;
    }
    break;
  }
  return { cookies };
}

async function postJson(url, body, fetchImpl, site) {
  const response = await fetchImpl(url, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": BROWSER_UA,
      Origin: "https://batterytown.co.nz",
      Referer: SITE_URL,
      Cookie: site?.cookies || "",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (site) site.cookies = mergeCookies(site.cookies, response);
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error("Battery Town did not answer. Try the plate again.");
    error.status = 502;
    throw error;
  }
  return data;
}

function sessionBody() {
  return {
    userAccount: "BT-0",
    identificationCookie: crypto.randomUUID(),
  };
}

async function vehiclesForPlate(plate, fetchImpl, session, site) {
  const data = await postJson(PLATE_URL, { plateNo: plate, ...session }, fetchImpl, site);
  if (!Array.isArray(data)) {
    throw lookupError("Battery Town did not answer. Try the plate again.", 502);
  }
  return data.map(presentVehicle).filter((row) => row.id);
}

async function partsForVehicle(vehicleId, fetchImpl, session, site) {
  const data = await postJson(
    PARTS_URL,
    { vehicleID: vehicleId, catType: "", ...session },
    fetchImpl,
    site
  );
  const rows = Array.isArray(data) ? data : [];
  const batteries = rows.filter((row) => /battery/i.test(String(row.subcatdescription || "")));
  const skus = batteries.map((row) => String(row.PartNo || "").trim()).filter(Boolean);
  let info = {};
  if (skus.length) {
    try {
      const product = await postJson(INFO_URL, { skus }, fetchImpl, site);
      info = product?.products || {};
    } catch {
      info = {};
    }
  }
  return batteries.map((row) => {
    const partNo = String(row.PartNo || "").trim();
    const product = info[partNo] || {};
    const technology = String(product.technology || "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\b(\w+)(?:\s+\1\b)+/gi, "$1");
    const aa = crossref.aaPartFor(partNo, technology);
    const my2016 = my2016Crossref.my2016PartFor(partNo, technology);
    return {
      partNo,
      better: String(row.SecPart || "") === "1" || /better|upgrade/i.test(String(row.LongFootnote || "")),
      note: String(row.LongFootnote || "").trim(),
      cca: String(product.cca || "").trim(),
      technology,
      aaPart: aa,
      my2016Part: my2016,
    };
  });
}

function attachStock(batteries, items) {
  return batteries.map((row) => ({
    ...row,
    aa: row.aaPart ? aaOption(row.aaPart, items) : null,
    my2016: row.my2016Part ? my2016Option(row.my2016Part, items) : null,
  }));
}

function lookupError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/** Look up a plate. When several cars match, pass vehicleId after the workshop picks one. */
async function lookupPlate(plateInput, options = {}) {
  const plate = cleanPlate(plateInput);
  if (!plate || plate.length > 8) {
    throw lookupError("Enter the registration, for example ABC123.", 400);
  }
  const fetchImpl = options.fetchImpl || fetch;
  const items = options.items || [];
  const vehicleId = String(options.vehicleId || "").trim();
  const cacheKey = plate;
  const hit = cache.get(cacheKey);
  const fresh = hit && Date.now() - hit.at < CACHE_MS ? hit.value : null;

  let value = fresh;
  if (!value) {
    const session = sessionBody();
    let site;
    let vehicles;
    try {
      site = await openSiteSession(fetchImpl);
      vehicles = await vehiclesForPlate(plate, fetchImpl, session, site);
    } catch (err) {
      if (err.status) throw err;
      throw lookupError("Battery Town did not answer. Try the plate again.", 502);
    }
    if (!vehicles.length) {
      throw lookupError("No car found for that plate. Check the registration.", 404);
    }
    try {
      const withParts = [];
      for (const vehicle of vehicles) {
        withParts.push({
          ...vehicle,
          batteries: attachStock(await partsForVehicle(vehicle.id, fetchImpl, session, site), items),
        });
      }
      vehicles = withParts;
    } catch (err) {
      if (err.status) throw err;
      throw lookupError("Battery Town did not answer. Try the plate again.", 502);
    }
    value = {
      plate,
      vehicles,
      checkedAt: new Date().toISOString(),
    };
    cache.set(cacheKey, { at: Date.now(), value });
  } else {
    value = {
      ...value,
      vehicles: value.vehicles.map((vehicle) => ({
        ...vehicle,
        batteries: attachStock(
          vehicle.batteries.map(({ aa, my2016, ...row }) => row),
          items
        ),
      })),
    };
  }

  const selected =
    (vehicleId && value.vehicles.find((row) => row.id === vehicleId)) ||
    (value.vehicles.length === 1 ? value.vehicles[0] : null);
  if (vehicleId && !selected) {
    throw lookupError("That vehicle is not on this plate. Search again.", 400);
  }
  return {
    ...value,
    selectedId: selected?.id || "",
    needsChoice: !selected,
    batteries: selected?.batteries || [],
    cached: Boolean(fresh),
  };
}

function clearCache() {
  cache.clear();
}

module.exports = {
  cleanPlate,
  lookupPlate,
  clearCache,
  aaOption,
};

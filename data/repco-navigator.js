/** Repco Trade Navigator Pro plate lookup through local Chrome or Edge.
 * Node requests hit a Cloudflare check. A normal browser window can open the login form.
 */

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { findBrowser } = require("./ryco-browser");

const LOGIN_URL = "https://online.repcotrade.co.nz/Portal/Login.aspx?ReturnUrl=%2fPortal%2fCatalogue%2fCatalogue.aspx";
const CATALOGUE_URL = "https://online.repcotrade.co.nz/Portal/Catalogue/Catalogue.aspx";
const DEBUG_PORT = Number(process.env.REPCO_CHROME_PORT) || 9235;
const PROFILE_DIR = path.join(__dirname, "repco-chrome-profile");
const LOOKUP_MS = 25000;

const SLOT_ENGINE_OIL = 2510;
const SLOT_OIL_FILTER = 1907;
const SLOT_AIR_FILTER = 1916;
const SLOT_CABIN_FILTER = 2426;

let browser = null;
let queue = Promise.resolve();

function lookupError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function credentials() {
  const site = String(process.env.REPCO_SITE || "").trim();
  const username = String(process.env.REPCO_USERNAME || "").trim();
  const password = String(process.env.REPCO_PASSWORD || "");
  if (!site || !username || !password) {
    throw lookupError("Repco Navigator Pro login is not set on this computer.", 503);
  }
  return { site, username, password };
}

function killBrowser() {
  if (!browser) return;
  const child = browser.child;
  browser = null;
  if (!child || child.killed) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      child.kill("SIGKILL");
    }
  } catch {
    /* ignore */
  }
}

process.on("exit", killBrowser);

async function waitPort(port) {
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await sleep(200);
  }
  throw lookupError("Chrome did not start for the Navigator Pro lookup.", 502);
}

function connectCdp(wsUrl) {
  const WS = globalThis.WebSocket;
  if (!WS) throw lookupError("This Node version cannot talk to Chrome. Use Node 22 or newer.", 500);
  const ws = new WS(wsUrl);
  let nextId = 0;
  const pending = new Map();
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", () => reject(lookupError("Could not talk to Chrome.", 502)));
  });
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(String(event.data || "{}"));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || "Chrome command failed"));
      else resolve(msg.result);
    }
  });
  ws.addEventListener("close", () => {
    for (const { reject } of pending.values()) {
      reject(lookupError("Chrome closed during the Navigator Pro lookup.", 502));
    }
    pending.clear();
  });
  function send(method, params = {}, sessionId) {
    const id = ++nextId;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  }
  return { ws, ready, send };
}

async function launchBrowser() {
  const exe = findBrowser();
  if (!exe) {
    throw lookupError("Filter lookup needs Chrome or Edge on this computer so it can open Navigator Pro.", 503);
  }
  killBrowser();
  fs.mkdirSync(PROFILE_DIR, { recursive: true });
  const child = spawn(
    exe,
    [
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${PROFILE_DIR}`,
      `--remote-debugging-port=${DEBUG_PORT}`,
      "--window-size=1280,900",
      LOGIN_URL,
    ],
    { stdio: "ignore" }
  );
  child.unref();
  child.on("exit", () => {
    if (browser && browser.child === child) browser = null;
  });
  const version = await waitPort(DEBUG_PORT);
  const cdp = connectCdp(version.webSocketDebuggerUrl);
  await cdp.ready;
  browser = { child, cdp, exe };
  return browser;
}

async function ensureBrowser() {
  if (browser?.cdp) {
    try {
      await browser.cdp.send("Target.getTargets");
      return browser;
    } catch {
      killBrowser();
    }
  }
  return launchBrowser();
}

async function pageSession(cdp) {
  const targets = await cdp.send("Target.getTargets");
  let page = (targets.targetInfos || []).find(
    (row) => row.type === "page" && /repcotrade\.co\.nz/i.test(row.url || "")
  );
  if (!page) {
    const created = await cdp.send("Target.createTarget", { url: LOGIN_URL });
    page = { targetId: created.targetId };
  }
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: page.targetId, flatten: true });
  await cdp.send("Runtime.enable", {}, sessionId);
  await cdp.send("Page.enable", {}, sessionId);
  return sessionId;
}

async function evaluate(cdp, sessionId, expression) {
  const result = await cdp.send(
    "Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true },
    sessionId
  );
  if (result.exceptionDetails) {
    throw lookupError("Navigator Pro page script failed.", 502);
  }
  return result.result?.value;
}

async function waitFor(cdp, sessionId, expression, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const value = await evaluate(cdp, sessionId, expression);
    if (value) return value;
    await sleep(300);
  }
  return null;
}

async function ensureLoggedIn(cdp, sessionId) {
  const { site, username, password } = credentials();
  const state = await evaluate(
    cdp,
    sessionId,
    `JSON.stringify({
      loggedIn: /LOGGED IN AS/i.test(document.body && document.body.innerText || ''),
      hasPassword: Boolean(document.getElementById('txtPassword')),
      challenge: /security check|Just a moment|speed bump/i.test(document.body && document.body.innerText || ''),
      text: (document.body && document.body.innerText || '').slice(0, 240)
    })`
  );
  const now = JSON.parse(state || "{}");
  if (now.loggedIn) return;
  if (!now.hasPassword) {
    await cdp.send("Page.navigate", { url: LOGIN_URL }, sessionId);
  }
  const formReady = await waitFor(
    cdp,
    sessionId,
    "Boolean(document.getElementById('txtPassword') || /LOGGED IN AS/i.test(document.body && document.body.innerText || ''))",
    15000
  );
  if (!formReady) {
    throw lookupError("Navigator Pro asked for a security check. Open Chrome on this computer and try again.", 503);
  }
  const already = await evaluate(cdp, sessionId, "/LOGGED IN AS/i.test(document.body && document.body.innerText || '')");
  if (already) return;
  await evaluate(
    cdp,
    sessionId,
    `(() => {
      const site = ${JSON.stringify(site)};
      const user = ${JSON.stringify(username)};
      const pass = ${JSON.stringify(password)};
      const set = (id, value) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.value = value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      set('txtSiteCode', site);
      set('txtUsername', user);
      set('txtPassword', pass);
      const btn = document.getElementById('btnNavProLogin');
      if (btn) btn.click();
      return true;
    })()`
  );
  const logged = await waitFor(
    cdp,
    sessionId,
    `(() => {
      const text = document.body && document.body.innerText || '';
      if (/LOGGED IN AS/i.test(text)) return 'ok';
      if (/could not log you on/i.test(text)) return 'bad';
      if (/name this computer|computer name|Register Computer/i.test(text)) return 'computer';
      return '';
    })()`,
    LOOKUP_MS
  );
  if (logged === "computer") {
    await evaluate(
      cdp,
      sessionId,
      `(() => {
        const input = [...document.querySelectorAll('input[type=text]')].find((el) => /computer|name/i.test(el.id + el.name + el.placeholder));
        if (input) input.value = 'Deane Auto lookup';
        const btn = [...document.querySelectorAll('input[type=submit],button,a')].find((el) => /save|continue|ok|register/i.test(el.value || el.textContent || ''));
        if (btn) btn.click();
        return true;
      })()`
    );
    const after = await waitFor(
      cdp,
      sessionId,
      "/LOGGED IN AS/i.test(document.body && document.body.innerText || '')",
      12000
    );
    if (!after) throw lookupError("Navigator Pro asked to register this computer. Try the lookup again.", 502);
    return;
  }
  if (logged === "bad") {
    throw lookupError("Repco Navigator Pro login failed. Check the site, username, and password.", 502);
  }
  if (logged !== "ok") {
    throw lookupError("Navigator Pro did not finish logging in.", 502);
  }
}

async function catalogueSession() {
  const current = await ensureBrowser();
  const { cdp } = current;
  const sessionId = await pageSession(cdp);
  await ensureLoggedIn(cdp, sessionId);
  const onCatalogue = await evaluate(cdp, sessionId, "/Catalogue\\.aspx/i.test(location.href)");
  if (!onCatalogue) {
    await cdp.send("Page.navigate", { url: CATALOGUE_URL }, sessionId);
    const ready = await waitFor(cdp, sessionId, "/LOGGED IN AS/i.test(document.body && document.body.innerText || '')", 15000);
    if (!ready) throw lookupError("Navigator Pro catalogue did not load.", 502);
  }
  return { cdp, sessionId };
}

function attr(vehicle, name) {
  const row = (vehicle.VehicleAttributes || []).find((item) => String(item.Name || "") === name);
  return row ? String(row.Value || "").trim() : "";
}

function vehicleFromRepco(row) {
  const name = String(row.Name || "").replace(/\s+/g, " ").trim();
  const year = attr(row, "ExactYear");
  const bits = name.split(" ");
  return {
    id: String(row.VehicleId || ""),
    make: bits[0] || "",
    model: bits.slice(1).join(" ").replace(/\s*\[[^\]]+\]\s*$/, "").trim(),
    year: year || "",
    chassis: "",
    engine: "",
    details: name,
    label: name || "Vehicle",
    yearMin: year,
    yearMax: year,
  };
}

async function api(cdp, sessionId, method, body) {
  const json = await evaluate(
    cdp,
    sessionId,
    `(async () => {
      const res = await fetch(${JSON.stringify(`/Portal/api/Catalogue/${method}`)}, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: ${JSON.stringify(body)}
      });
      const text = await res.text();
      try { return JSON.parse(text); }
      catch { return { ResultCode: 99, Message: 'Navigator Pro did not return catalogue data.' }; }
    })()`
  );
  if (!json || (json.ResultCode && json.ResultCode !== 0)) {
    throw lookupError(json?.Message || "Navigator Pro could not look up that plate.", 502);
  }
  return json;
}

async function searchPlateOnce(plate) {
  const { cdp, sessionId } = await catalogueSession();
  const json = await api(cdp, sessionId, "RefreshRegoSearch", `Rego=${encodeURIComponent(plate)}&State=`);
  const rows = Array.isArray(json.Data) ? json.Data : [];
  return rows.filter((row) => row && row.VehicleId).map(vehicleFromRepco);
}

function uniqueParts(parts) {
  const seen = new Set();
  const out = [];
  for (const part of parts || []) {
    const key = `${part.PartslotID}|${part.Brand}|${part.PartNo}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }
  return out;
}

function gradeFromName(name) {
  const match = String(name || "").toUpperCase().match(/\b(\d{1,2}W-?\d{2})\b/);
  if (!match) return "";
  return match[1].replace(/^(\d{1,2}W)(\d{2})$/, "$1-$2");
}

function litresFromComments(comments) {
  const text = String(comments || "").replace(/<br\s*\/?>/gi, " ");
  const fill = text.match(/oil fill quantity with engine oil filter\s*\[l\]\s*:\s*([\d.]+)/i);
  if (fill) return Number(fill[1]);
  const cap = text.match(/([\d.]+)\s*L\s*Capacity/i);
  return cap ? Number(cap[1]) : 0;
}

function presentParts(parts, slots = {}) {
  const rows = uniqueParts(parts);
  const oilSlot = Number(slots.oil || SLOT_ENGINE_OIL);
  const oilParts = rows.filter((row) => Number(row.PartslotID) === oilSlot || /engine oil/i.test(row.Name || ""));
  const grades = [];
  let litres = 0;
  for (const row of oilParts) {
    const grade = gradeFromName(`${row.Name || ""} ${row.Description || ""}`);
    if (grade && !grades.includes(grade)) grades.push(grade);
    if (!litres) litres = litresFromComments(row.Comments);
  }
  const ryco = (slot) =>
    rows
      .filter((row) => Number(row.PartslotID) === Number(slot) && /^RYCO$/i.test(row.Brand || ""))
      .map((row) => ({
        partNo: String(row.PartNo || "").trim(),
        grade: String(row.Name || "").trim(),
      }))
      .filter((row) => row.partNo);
  return {
    oilGrade: grades[0] || "",
    oilGrades: grades,
    oilLitres: litres || 0,
    oil: ryco(slots.oilFilter || SLOT_OIL_FILTER),
    air: ryco(slots.air || SLOT_AIR_FILTER),
    cabin: ryco(slots.cabin || SLOT_CABIN_FILTER),
  };
}

async function findSlots(cdp, sessionId, vehicleId) {
  const slots = {
    oil: SLOT_ENGINE_OIL,
    oilFilter: SLOT_OIL_FILTER,
    air: SLOT_AIR_FILTER,
    cabin: SLOT_CABIN_FILTER,
  };
  const top = await api(cdp, sessionId, "CategoriesForVehicleSearch", `vehicleIds=${encodeURIComponent(vehicleId)}&nodeId=0`);
  const nodes = Array.isArray(top.Data) ? top.Data : [];
  const engine = nodes.find((node) => /^ENGINE OIL$/i.test(node.Name || ""));
  if (engine?.PartslotID?.[0]) slots.oil = engine.PartslotID[0];
  const filters = nodes.find((node) => /^FILTERS$/i.test(node.Name || "") && node.ChildNo);
  if (!filters) return slots;
  const kids = await api(
    cdp,
    sessionId,
    "CategoriesForVehicleSearch",
    `vehicleIds=${encodeURIComponent(vehicleId)}&nodeId=${encodeURIComponent(filters.Id)}`
  );
  for (const kid of kids.Data || []) {
    const name = String(kid.Name || "").toUpperCase();
    let leaves = kid.PartslotID || [];
    if ((!leaves || !leaves.length) && kid.ChildNo) {
      const nested = await api(
        cdp,
        sessionId,
        "CategoriesForVehicleSearch",
        `vehicleIds=${encodeURIComponent(vehicleId)}&nodeId=${encodeURIComponent(kid.Id)}`
      );
      const wanted =
        (nested.Data || []).find((row) => /AIR FILTER|OIL FILTER|^CABIN/i.test(row.Name || "")) || (nested.Data || [])[0];
      leaves = wanted?.PartslotID || [];
    }
    if (name === "AIR" && leaves[0]) slots.air = leaves[0];
    if (name === "OIL" && leaves[0]) slots.oilFilter = leaves[0];
    if (name === "CABIN" && leaves[0]) slots.cabin = leaves[0];
  }
  return slots;
}

async function partsForVehicleOnce(vehicle) {
  const vehicleId = String(vehicle.id || "").trim();
  if (!vehicleId) throw lookupError("That vehicle is not on this plate. Search again.", 400);
  const { cdp, sessionId } = await catalogueSession();
  const slots = await findSlots(cdp, sessionId, vehicleId);
  const body = [
    "logQuery=false",
    `partslotIdsToAdd=${encodeURIComponent(slots.oil)}`,
    `partslotIdsToAdd=${encodeURIComponent(slots.oilFilter)}`,
    `partslotIdsToAdd=${encodeURIComponent(slots.air)}`,
    `partslotIdsToAdd=${encodeURIComponent(slots.cabin)}`,
    "useMainCache=true",
    "rangedPartsOnly=false",
    `vehicleIds=${encodeURIComponent(vehicleId)}`,
    `year=${encodeURIComponent(vehicle.year || "")}`,
  ].join("&");
  const json = await api(cdp, sessionId, "GetVehicleParts", body);
  return {
    vehicle,
    ...presentParts(json.Data?.PartsDisplay || [], slots),
  };
}

function enqueue(work) {
  const run = queue.then(work, work);
  queue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function searchPlate(plate) {
  return enqueue(() => searchPlateOnce(plate));
}

function partsForVehicle(vehicle) {
  return enqueue(() => partsForVehicleOnce(vehicle));
}

module.exports = {
  searchPlate,
  partsForVehicle,
  killBrowser,
  gradeFromName,
  litresFromComments,
};

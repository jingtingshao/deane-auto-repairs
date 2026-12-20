/** Drive the workshop Chrome/Edge through Ryco’s public plate search.
 * Ryco’s plate API needs the same reCAPTCHA a person gets in the browser.
 * Results JSON by encrypted vehicle id does not need the browser.
 */

const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const HOME_URL = "https://ryco.co.nz/";
const DEBUG_PORT = Number(process.env.RYCO_CHROME_PORT) || 9233;
const LOOKUP_MS = 28000;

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

function browserCandidates() {
  const extra = String(process.env.RYCO_CHROME_PATH || "").trim();
  const local = process.env.LOCALAPPDATA || "";
  return [
    extra,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    local ? path.join(local, "Google/Chrome/Application/chrome.exe") : "",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ].filter(Boolean);
}

function findBrowser() {
  return browserCandidates().find((file) => {
    try {
      return fs.existsSync(file);
    } catch {
      return false;
    }
  });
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
  throw lookupError("Chrome did not start for the Ryco plate search.", 502);
}

function connectCdp(wsUrl) {
  const WS = globalThis.WebSocket;
  if (!WS) {
    throw lookupError("This Node version cannot talk to Chrome. Use Node 22 or newer.", 500);
  }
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
      reject(lookupError("Chrome closed during the Ryco search.", 502));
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
    throw lookupError(
      "Filter lookup needs Chrome or Edge on this computer so it can search ryco.co.nz.",
      503
    );
  }
  killBrowser();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deane-ryco-"));
  const child = spawn(
    exe,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-blink-features=AutomationControlled",
      `--user-data-dir=${dir}`,
      `--remote-debugging-port=${DEBUG_PORT}`,
      "--window-size=1280,900",
      HOME_URL,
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
  browser = { child, dir, cdp, exe };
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
  let page = (targets.targetInfos || []).find((row) => row.type === "page" && /ryco\.co\.nz/i.test(row.url));
  if (!page) {
    const created = await cdp.send("Target.createTarget", { url: HOME_URL });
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
    throw lookupError("Ryco page script failed.", 502);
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

async function searchPlateOnce(plate) {
  const current = await ensureBrowser();
  const { cdp } = current;
  const sessionId = await pageSession(cdp);
  await cdp.send("Page.navigate", { url: HOME_URL }, sessionId);
  const ready = await waitFor(
    cdp,
    sessionId,
    "Boolean(typeof grecaptcha !== 'undefined' && grecaptcha.execute && [...document.querySelectorAll('input')].some(el => /rego/i.test(el.placeholder || el.name || el.id || '')))",
    12000
  );
  if (!ready) throw lookupError("Ryco did not load the plate search.", 502);
  await sleep(800);

  const filled = await evaluate(
    cdp,
    sessionId,
    `(() => {
      const plate = ${JSON.stringify(plate)};
      const input = [...document.querySelectorAll("input")].find((el) =>
        /rego/i.test(el.placeholder || el.name || el.id || el.getAttribute("aria-label") || "")
      );
      if (!input) return "";
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(input, plate);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      const btn = [...document.querySelectorAll("a,button")].find((el) =>
        /^search$/i.test((el.textContent || "").trim())
      );
      if (!btn) return "";
      btn.click();
      return input.value;
    })()`
  );
  if (!filled) throw lookupError("Could not type the plate on Ryco.", 502);

  const outcome = await waitFor(
    cdp,
    sessionId,
    `(() => {
      const text = document.body ? document.body.innerText : "";
      if (/Matching Vehicles/i.test(text)) return "ok";
      if (/Error Occured|Unexpected error|Verification failed/i.test(text)) return "error";
      if (/No vehicle|not found|0 Results|could not find/i.test(text)) return "none";
      return "";
    })()`,
    LOOKUP_MS
  );
  if (outcome === "none") return [];
  if (outcome !== "ok") {
    throw lookupError("Ryco could not look up that plate. Try again.", 502);
  }

  const vehicles = await evaluate(
    cdp,
    sessionId,
    `(() => {
      const seen = new Set();
      const rows = [];
      for (const link of document.querySelectorAll("a")) {
        const href = link.href || "";
        const match = href.match(/\\/results\\/([^/?#]+)/i);
        if (!match) continue;
        const id = decodeURIComponent(match[1]);
        if (seen.has(id)) continue;
        seen.add(id);
        const text = (link.textContent || "").replace(/\\s+/g, " ").trim();
        if (!text || /^select$/i.test(text)) continue;
        rows.push({ id, label: text });
      }
      return rows;
    })()`
  );
  return Array.isArray(vehicles) ? vehicles : [];
}

function searchPlate(plate) {
  const run = queue.then(() => searchPlateOnce(plate), () => searchPlateOnce(plate));
  queue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

module.exports = {
  findBrowser,
  searchPlate,
  killBrowser,
};

/**
 * Local-only Yokohama NZ dealer scrape (dealers.yokohama.co.nz).
 * The portal is NZ-only, so this must run on the workshop PC — not on Render.
 *
 * Uses Playwright to log in, search sizes, click "Get Cost ..." on each row,
 * then parse COST / stock into the same row shape as other tyre suppliers.
 */

const path = require("path");
const { parseTyreName } = require("./tyre-suppliers");

const YOKOHAMA = "https://dealers.yokohama.co.nz";
const SEARCH_URL = `${YOKOHAMA}/WebOrder/Product/Search`;
const DEFAULT_TYREWISE = 6.65;

/** Sizes to search when no CLI sizes are given (common NZ passenger + popular). */
const DEFAULT_SIZES = [
  "175/65R14", "185/60R15", "185/65R15", "195/50R15", "195/55R15", "195/60R15", "195/65R15",
  "205/55R16", "205/60R16", "205/65R16", "215/45R17", "215/50R17", "215/55R17", "215/60R16",
  "215/65R16", "215/70R16", "225/40R18", "225/45R17", "225/50R17", "225/55R17", "225/60R17",
  "225/65R17", "235/45R18", "235/55R17", "235/55R18", "235/60R18", "245/40R18", "245/45R18",
];

function money(text) {
  const m = String(text || "").replace(/,/g, "").match(/-?\$?\s*(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function stockText(onHand) {
  const s = String(onHand || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (/out\s*of\s*stock|none|n\/?a/i.test(s)) return "Out of stock";
  const plus = /(\d+)\s*\+/.exec(s);
  if (plus) return `${plus[1]}+`;
  const n = /(\d+)/.exec(s);
  return n ? n[1] : s;
}

function tyrewiseFromText(text) {
  const m = /TYREWISE\s*=\s*\$?\s*([\d.]+)/i.exec(String(text || ""));
  return m ? Number(m[1]) : DEFAULT_TYREWISE;
}

/** Turn a Yokohama description + size/sku into a normalised supplier row. */
function convertYokohamaRow({ sku, size, description, cost, onHand }) {
  const costEx = money(cost);
  if (costEx === null || costEx <= 0) return null;
  const desc = String(description || "").replace(/\s+/g, " ").trim();
  const sizeHint = String(size || "").toUpperCase().replace(/\s+/g, "");
  const forParse = desc.includes(sizeHint) ? desc : `${sizeHint} ${desc}`.trim();
  const p = parseTyreName(forParse, null, sku) || parseTyreName(`${sizeHint} ${desc}`, null, sku);
  if (!p) return null;
  return {
    supplier: "Yokohama",
    category: p.size.endsWith("C") || p.size.includes(".5") ? "Light Truck & TBR" : "Car & 4WD",
    sku: String(sku || "").trim() || null,
    size: p.size,
    brand: "Yokohama",
    pattern: p.pattern || "",
    variant: null,
    load_speed: p.loadSpeed || null,
    ply: p.ply,
    features: desc.slice(0, 200),
    oe_fitments: null,
    cost_ex: costEx,
    special: false,
    usual_ex: null,
    rrp_incl: null,
    tyrewise_ex: tyrewiseFromText(desc),
    stock: stockText(onHand),
    image: null,
  };
}

async function loadPlaywright() {
  try {
    return require("playwright");
  } catch {
    const err = new Error(
      "Playwright is not installed. On the workshop PC run:\n" +
        "  npm install -D playwright\n" +
        "  npx playwright install chromium"
    );
    err.code = "PLAYWRIGHT_MISSING";
    throw err;
  }
}

async function openSearchTyres(page) {
  // Angular SPA: search UI only appears after clicking SEARCH TYRES.
  const tab = page.getByRole("button", { name: /SEARCH TYRES/i }).or(page.getByText(/SEARCH TYRES/i));
  if (await tab.count()) {
    await tab.first().click();
    await page.waitForTimeout(800);
  } else {
    await page.goto(SEARCH_URL, { waitUntil: "domcontentloaded", timeout: 120_000 }).catch(() => {});
  }
  // Wait for something that only exists on the search screen.
  await page
    .getByText(/Quick Size|Common Searches|Manufacturer|Tyre Search|LOAD INDEX/i)
    .first()
    .waitFor({ state: "visible", timeout: 30_000 })
    .catch(() => {});
}

async function ensureLoggedIn(page, { username, password }) {
  await page.goto(YOKOHAMA + "/WebOrder/", { waitUntil: "domcontentloaded", timeout: 120_000 }).catch(() => {});
  await page.goto(SEARCH_URL, { waitUntil: "domcontentloaded", timeout: 120_000 }).catch(() => {});

  const passwordBox = page.locator('input[type="password"]:visible').first();
  if (await passwordBox.count()) {
    // Prefer real login fields; never use hidden inputs like UserRequestedUx.
    const userCandidates = [
      'input[name="Username"]:visible',
      'input[name="UserName"]:visible',
      'input[name="username"]:visible',
      'input[name="Account"]:visible',
      'input[name="account"]:visible',
      'input[id="Username"]:visible',
      'input[id="UserName"]:visible',
      'input[type="email"]:visible',
      'input[type="text"]:visible',
    ];
    let userBox = null;
    for (const sel of userCandidates) {
      const loc = page.locator(sel).first();
      if (await loc.count()) {
        userBox = loc;
        break;
      }
    }
    if (!userBox) {
      const names = await page.locator("input").evaluateAll((els) =>
        els.map((el) => ({
          type: el.type,
          name: el.name,
          id: el.id,
          visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length),
        }))
      );
      throw new Error(`Yokohama login form not found. Inputs: ${JSON.stringify(names)}`);
    }

    await userBox.fill(String(username));
    await passwordBox.fill(String(password));
    const submit = page.locator('button[type="submit"]:visible, input[type="submit"]:visible').first();
    if (await submit.count()) await submit.click();
    else {
      const textSubmit = page.getByRole("button", { name: /log|sign/i }).first();
      if (await textSubmit.count()) await textSubmit.click();
      else await passwordBox.press("Enter");
    }
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1000);
  }

  if (await page.locator('input[type="password"]:visible').count()) {
    throw new Error("Yokohama login failed — check YOKOHAMA_USERNAME / YOKOHAMA_PASSWORD");
  }

  await openSearchTyres(page);
}

async function describeControls(page) {
  return page.evaluate(() => {
    const vis = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const pick = (el) => ({
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute("type") || "",
      name: el.getAttribute("name") || "",
      id: el.id || "",
      role: el.getAttribute("role") || "",
      className: String(el.className || "").slice(0, 80),
      placeholder: el.getAttribute("placeholder") || "",
      visible: vis(el),
      value: String(el.value || "").slice(0, 40),
      text: String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40),
    });
    return {
      url: location.href,
      title: document.title,
      inputs: [...document.querySelectorAll("input, select, textarea, [contenteditable='true'], [role='combobox']")].map(pick),
      buttons: [...document.querySelectorAll("button, a, input[type='button'], input[type='submit']")]
        .filter(vis)
        .map(pick)
        .slice(0, 40),
    };
  });
}

/** Parse "205/55R16" (or "205/55R16C") into width / profile / rim for Quick Size. */
function parseSizeParts(size) {
  const m = String(size || "")
    .toUpperCase()
    .replace(/\s+/g, "")
    .match(/^(\d{3})\/(\d{2})R(\d{2}(?:\.5)?)C?$/);
  if (!m) return null;
  return { width: m[1], profile: m[2], rim: m[3].replace(/\.0$/, "") };
}

/**
 * Click a Quick Size chip (205 / 55 / 16). These are often div/span tiles, not <button>.
 * Prefer the nearest small visible node whose exact text is the label, under the Quick Size panel.
 */
async function clickQuickSizeChip(page, label) {
  const wanted = String(label);
  const clicked = await page.evaluate((text) => {
    const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
    };
    // Find a container that looks like the Quick Size modal.
    const roots = [...document.querySelectorAll("div, section, form")].filter((el) => {
      const t = norm(el.innerText);
      return t.includes("Quick Size") && t.includes("Tyre Width") && t.includes("Add To Search") && visible(el);
    });
    // Prefer the smallest matching root (innermost panel).
    roots.sort((a, b) => a.innerText.length - b.innerText.length);
    const root = roots[0] || document.body;
    const nodes = [...root.querySelectorAll("button, a, td, div, span, li, label")];
    const candidates = nodes.filter((el) => {
      if (!visible(el)) return false;
      if (norm(el.textContent) !== text) return false;
      // Ignore large wrappers that only contain the number among lots of other text —
      // exact textContent match already excludes those.
      const r = el.getBoundingClientRect();
      return r.width <= 120 && r.height <= 80;
    });
    // Prefer leaf-most node (fewest descendants).
    candidates.sort((a, b) => a.querySelectorAll("*").length - b.querySelectorAll("*").length);
    const hit = candidates[0];
    if (!hit) return { ok: false, rootText: norm(root.innerText).slice(0, 120) };
    hit.click();
    return { ok: true, tag: hit.tagName, className: String(hit.className || "").slice(0, 80) };
  }, wanted);
  return Boolean(clicked && clicked.ok);
}

/**
 * Yokohama search uses Quick Size picker chips (not a text box):
 * width → aspect → rim → Add To Search → Search.
 */
async function fillSearchQuery(page, q) {
  const parts = parseSizeParts(q);
  if (!parts) throw new Error(`Cannot parse tyre size for Quick Size: ${q}`);

  const quickBtn = page.getByRole("button", { name: /Quick Size/i }).or(page.getByText(/Quick Size \(0-9 Only\)/i));
  await quickBtn.first().click({ timeout: 15_000 });
  await page.getByText(/Tyre Width/i).first().waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(400);

  // Passenger / LT + Metric (defaults in the screenshot, click if needed).
  const passenger = page.getByText(/Passenger\s*\/\s*LT/i).first();
  if (await passenger.count()) await passenger.click().catch(() => {});
  const metric = page.getByText(/^Metric$/i).first();
  if (await metric.count()) await metric.click().catch(() => {});

  if (!(await clickQuickSizeChip(page, parts.width))) {
    throw new Error(`Quick Size: width ${parts.width} button not found`);
  }
  await page.waitForTimeout(250);
  if (!(await clickQuickSizeChip(page, parts.profile))) {
    throw new Error(`Quick Size: aspect ${parts.profile} button not found`);
  }
  await page.waitForTimeout(250);
  if (!(await clickQuickSizeChip(page, parts.rim))) {
    throw new Error(`Quick Size: rim ${parts.rim} button not found`);
  }
  await page.waitForTimeout(250);

  const add = page.getByRole("button", { name: /Add To Search/i }).or(page.getByText(/Add To Search/i));
  await add.first().click({ timeout: 10_000 });
  await page.waitForTimeout(500);
}

async function searchSize(page, size) {
  const q = String(size).trim();
  await openSearchTyres(page);
  await page.getByText(/Quick Size/i).first().waitFor({ state: "visible", timeout: 30_000 });

  await fillSearchQuery(page, q);

  const searchBtn = page.getByRole("button", { name: /^Search$/i }).or(page.locator('input[value="Search"]')).first();
  if (await searchBtn.count()) await searchBtn.click();
  else await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);

  const hasGetCost = await page.getByText(/Get Cost/i).count();
  const hasSku = await page.getByText(/SKU:/i).count();
  if (!hasGetCost && !hasSku) {
    const dump = await describeControls(page);
    throw new Error(`No search results for ${q}. Page controls: ${JSON.stringify(dump)}`);
  }
}

async function revealAllCosts(page) {
  // Use getByText — do not mix text= engine into a CSS selector list.
  const links = page.getByText(/Get Cost/i);
  const n = await links.count();
  for (let i = 0; i < n; i++) {
    const link = links.nth(i);
    if (!(await link.isVisible().catch(() => false))) continue;
    try {
      await link.click({ timeout: 5_000 });
      await page.waitForTimeout(400);
    } catch {
      /* row may have refreshed */
    }
  }
  // Let late cost XHRs settle.
  await page.waitForTimeout(600);
}

async function readResultRows(page) {
  return page.evaluate(() => {
    const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
    const rows = [];
    const tables = [...document.querySelectorAll("table")];
    for (const table of tables) {
      const headers = [...table.querySelectorAll("th")].map((th) => norm(th.textContent).toUpperCase());
      if (!headers.some((h) => h.includes("COST")) || !headers.some((h) => h.includes("SIZE"))) continue;
      const idx = (name) => headers.findIndex((h) => h.includes(name));
      const iSize = idx("SIZE");
      const iDesc = idx("DESCRIPTION");
      const iCost = idx("COST");
      const iHand = idx("ON HAND") >= 0 ? idx("ON HAND") : idx("HAND");
      for (const tr of table.querySelectorAll("tbody tr, tr")) {
        const cells = [...tr.querySelectorAll("td")];
        if (cells.length < 3) continue;
        const sizeCell = norm(cells[iSize]?.innerText || cells[0]?.innerText);
        if (!/\d/.test(sizeCell)) continue;
        const skuMatch = /SKU:\s*([A-Z0-9_-]+)/i.exec(sizeCell);
        const sizeMatch = /(\d{3}\s*\/\s*\d{2}\s*R\s*\d{2}(?:\.5)?C?|\d{3}\/\d{2}R\d{2}(?:\.5)?C?)/i.exec(sizeCell);
        rows.push({
          sku: skuMatch ? skuMatch[1] : "",
          size: sizeMatch ? sizeMatch[1].replace(/\s+/g, "") : "",
          description: norm(cells[iDesc]?.innerText || ""),
          cost: norm(cells[iCost]?.innerText || ""),
          onHand: norm(cells[iHand]?.innerText || ""),
        });
      }
    }
    // Fallback: div-based grids that still expose SKU + Get Cost / $cost text.
    if (!rows.length) {
      for (const block of document.querySelectorAll("[class*='result'], [class*='product'], tr, .row")) {
        const text = norm(block.innerText);
        if (!/SKU:/i.test(text) || !/\$\s*\d/.test(text)) continue;
        const skuMatch = /SKU:\s*([A-Z0-9_-]+)/i.exec(text);
        const sizeMatch = /(\d{3}\/\d{2}R\d{2}(?:\.5)?C?)/i.exec(text);
        const costMatch = /\$\s*(\d+(?:\.\d+)?)/.exec(text);
        if (!skuMatch || !costMatch) continue;
        rows.push({
          sku: skuMatch[1],
          size: sizeMatch ? sizeMatch[1] : "",
          description: text.slice(0, 240),
          cost: `$${costMatch[1]}`,
          onHand: /(\d+\+?)\s*(?:More Available|available)?/i.exec(text)?.[1] || "",
        });
      }
    }
    return rows;
  });
}

/**
 * Scrape Yokohama dealer costs for the given sizes.
 * @returns {{ rows: object[], raw: object[], sizesTried: string[] }}
 */
async function scrapeYokohama({
  username,
  password,
  sizes = DEFAULT_SIZES,
  headed = false,
  keepOpen = false,
  screenshotDir = null,
  log = () => {},
}) {
  if (!username || !password) throw new Error("Yokohama username/password required");
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({
    headless: !headed,
    slowMo: headed ? 120 : 0,
  });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    locale: "en-NZ",
    viewport: { width: 1400, height: 900 },
  });
  const page = await context.newPage();
  const apiSamples = [];
  const snap = async (name) => {
    if (!screenshotDir) return;
    try {
      const fs = require("fs");
      fs.mkdirSync(screenshotDir, { recursive: true });
      const file = require("path").join(screenshotDir, `yokohama-${name}.png`);
      await page.screenshot({ path: file, fullPage: true });
      log(`  screenshot: ${file}`);
    } catch (err) {
      log(`  screenshot failed: ${err.message}`);
    }
  };
  page.on("response", async (res) => {
    try {
      const url = res.url();
      if (!/cost|price|product/i.test(url)) return;
      if (!/dealers\.yokohama\.co\.nz/i.test(url)) return;
      const ct = res.headers()["content-type"] || "";
      if (!/json|text|html/i.test(ct)) return;
      const body = await res.text();
      if (body && body.length < 20_000) apiSamples.push({ url, status: res.status(), body: body.slice(0, 4000) });
    } catch {
      /* ignore */
    }
  });

  const raw = [];
  const seen = new Set();
  let lastError = null;
  try {
    log("Logging in to Yokohama dealers…");
    await ensureLoggedIn(page, { username, password });
    await snap("after-login");
    for (const size of sizes) {
      log(`Search ${size}`);
      try {
        await searchSize(page, size);
        await snap(`after-search-${size.replace(/[^\w]+/g, "-")}`);
        await revealAllCosts(page);
        const found = await readResultRows(page);
        for (const r of found) {
          const key = `${r.sku}|${r.size}|${r.cost}`;
          if (seen.has(key)) continue;
          seen.add(key);
          raw.push({ ...r, searched: size });
        }
        log(`  ${found.length} row(s)`);
      } catch (err) {
        lastError = err;
        log(`  failed: ${err.message}`);
        await snap(`fail-${size.replace(/[^\w]+/g, "-")}`);
      }
    }
    if (headed && (keepOpen || lastError || !raw.length)) {
      log("Browser staying open 90s so you can look (or press Ctrl+C)…");
      await page.waitForTimeout(90_000);
    }
  } finally {
    await browser.close().catch(() => {});
  }

  const rows = [];
  for (const r of raw) {
    const row = convertYokohamaRow(r);
    if (row) rows.push(row);
  }
  return { rows, raw, sizesTried: sizes, apiSamples, lastError: lastError ? String(lastError.message || lastError) : null };
}

function buildUploadPayload(rows, scrapedOn = new Date().toISOString().slice(0, 10)) {
  return {
    merge: true,
    scrapedOn,
    sources: [{ supplier: "Yokohama", scrapedOn, count: rows.length }],
    rows,
  };
}

module.exports = {
  YOKOHAMA,
  SEARCH_URL,
  DEFAULT_SIZES,
  parseSizeParts,
  convertYokohamaRow,
  scrapeYokohama,
  buildUploadPayload,
};

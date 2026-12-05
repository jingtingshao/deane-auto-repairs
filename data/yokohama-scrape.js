/**
 * Local-only Yokohama NZ dealer scrape (dealers.yokohama.co.nz).
 * Workshop PC only (NZ network) — not Render.
 *
 * Prices only: login → search each size → Get Cost → parse rows → merge zip.
 * No picture-view / expand / photo download (that path broke multi-size runs).
 */

const path = require("path");
const { parseTyreName } = require("./tyre-suppliers");

const YOKOHAMA = "https://dealers.yokohama.co.nz";
const SEARCH_URL = `${YOKOHAMA}/WebOrder/Product/Search`;
const DEFAULT_TYREWISE = 6.65;

/** Sizes to search when no CLI sizes are given. */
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
  const morePlus = /(\d+)\+\s*(?:More\s+Available)?/i.exec(s);
  if (morePlus) return `${morePlus[1]}+`;
  const more = /(\d+)\s+More\s+Available/i.exec(s);
  if (more) return more[1];
  if (/^\d+\+?$/.test(s)) return s;
  return "";
}

function tyrewiseFromText(text) {
  const m = /TYREWISE\s*=\s*\$?\s*([\d.]+)/i.exec(String(text || ""));
  return m ? Number(m[1]) : DEFAULT_TYREWISE;
}

/** Pull size / load / pattern out of messy Yokohama row text. */
function parseYokoFields({ sku, size, description, cost, onHand }) {
  const blob = [size, description, cost, onHand].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  const sizeMatch =
    /(\d{3}\s*\/\s*\d{2}\s*R\s*\d{2}(?:\.5)?C?|\d{3}\/\d{2}R\d{2}(?:\.5)?C?)/i.exec(blob) ||
    /(\d{3}\/\d{2}R\d{2}(?:\.5)?C?)/i.exec(String(sku || ""));
  const sizeNorm = sizeMatch
    ? sizeMatch[1].replace(/\s+/g, "").toUpperCase()
    : String(size || "").replace(/\s+/g, "").toUpperCase();
  const skuMatch = /SKU:\s*([A-Z0-9_-]+)/i.exec(blob);
  const skuNorm = (skuMatch ? skuMatch[1] : String(sku || "")).trim();

  let costEx = null;
  for (const m of blob.matchAll(/\$\s*(\d+(?:\.\d+)?)/g)) {
    const n = Number(m[1]);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (Math.abs(n - 6.65) < 0.001) continue;
    costEx = n;
    break;
  }
  if (costEx === null) costEx = money(cost);

  let loadSpeed = null;
  let pattern = "";
  const descClean = blob
    .replace(/SKU:\s*[A-Z0-9_-]+/gi, " ")
    .replace(/TYREWISE\s*=\s*\$?\s*[\d.]+/gi, " ")
    .replace(/\$\s*[\d.]+/g, " ")
    .replace(/ADD TO ORDER/gi, " ")
    .replace(/\d+\+?\s*More\s+Available/gi, " ")
    .replace(/\bMore\s+Available\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const afterBrand = descClean.replace(/\bYokohama\b/gi, " ").replace(/\s+/g, " ").trim();
  const loadMatch = afterBrand.match(/\b(\d{2,3}(?:\/\d{2,3})?[A-Z])\b/);
  if (loadMatch) loadSpeed = loadMatch[1];
  let rest = afterBrand;
  if (sizeNorm) {
    rest = rest.replace(new RegExp(sizeNorm.replace("/", "[\\/\\s]*"), "gi"), " ");
  }
  rest = rest.replace(/\d{3}\s*\/\s*\d{2}\s*R\s*\d{2}(?:\.5)?C?/gi, " ");
  if (loadSpeed) rest = rest.replace(new RegExp(`\\b${loadSpeed}\\b`, "g"), " ");
  const tokens = rest
    .split(/\s+/)
    .map((t) => t.replace(/[()]/g, ""))
    .filter(Boolean);
  pattern = (
    tokens.find(
      (t) =>
        /[A-Za-z]/.test(t) &&
        !/^Yokohama$/i.test(t) &&
        !/^\d{3}\/\d{2}R/i.test(t) &&
        !/^R\d{3,5}$/i.test(t) &&
        !/^[A-Z]\d$/i.test(t) &&
        !/^\d+$/.test(t)
    ) || ""
  ).slice(0, 40);

  const tidy = `Yokohama ${sizeNorm} ${loadSpeed || ""} ${pattern}`.replace(/\s+/g, " ").trim();
  const p = parseTyreName(tidy, null, skuNorm);
  const sizeFinal = p?.size || sizeNorm;
  if (!loadSpeed && p?.loadSpeed) loadSpeed = p.loadSpeed;
  if (
    p?.pattern &&
    !pattern &&
    p.pattern.length <= 24 &&
    !/\$/.test(p.pattern) &&
    !/\d{3}\/\d{2}R/i.test(p.pattern) &&
    !/^yokohama$/i.test(p.pattern)
  ) {
    pattern = p.pattern;
  }
  if (!sizeFinal || costEx === null || costEx <= 0) return null;
  return {
    sku: skuNorm || null,
    size: sizeFinal,
    loadSpeed,
    pattern,
    costEx,
    stock: stockText(onHand) || stockText(blob),
    tyrewise: tyrewiseFromText(blob),
    features: descClean.slice(0, 200),
  };
}

function convertYokohamaRow(raw) {
  const parsed = parseYokoFields(raw || {});
  if (!parsed) return null;
  return {
    supplier: "Yokohama",
    category: parsed.size.endsWith("C") || parsed.size.includes(".5") ? "Light Truck & TBR" : "Car & 4WD",
    sku: parsed.sku,
    size: parsed.size,
    brand: "Yokohama",
    pattern: parsed.pattern || "",
    variant: null,
    load_speed: parsed.loadSpeed || null,
    ply: null,
    features: parsed.features,
    oe_fitments: null,
    cost_ex: parsed.costEx,
    special: false,
    usual_ex: null,
    rrp_incl: null,
    tyrewise_ex: parsed.tyrewise,
    stock: parsed.stock,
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
  // Always land on Product/Search — home /WebOrder has no Tyre Search box.
  const onSearch = /\/WebOrder\/Product\/Search/i.test(page.url());
  if (!onSearch) {
    await page.goto(SEARCH_URL, { waitUntil: "domcontentloaded", timeout: 120_000 }).catch(() => {});
    await page.waitForTimeout(600);
  }
  const tab = page.getByRole("button", { name: /SEARCH TYRES/i }).or(page.getByText(/SEARCH TYRES/i));
  if (await tab.count()) {
    await tab.first().click().catch(() => {});
    await page.waitForTimeout(800);
  }
  if (!/\/WebOrder\/Product\/Search/i.test(page.url())) {
    await page.goto(SEARCH_URL, { waitUntil: "domcontentloaded", timeout: 120_000 }).catch(() => {});
    await page.waitForTimeout(600);
  }
  await page
    .getByText(/Quick Size|Common Searches|Manufacturer|Tyre Search|LOAD INDEX|Search/i)
    .first()
    .waitFor({ state: "visible", timeout: 30_000 })
    .catch(() => {});
}

async function ensureLoggedIn(page, { username, password }) {
  await page.goto(YOKOHAMA + "/WebOrder/", { waitUntil: "domcontentloaded", timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(1000);
  if (!(await page.locator('input[type="password"]:visible').count())) {
    await page.goto(SEARCH_URL, { waitUntil: "domcontentloaded", timeout: 120_000 }).catch(() => {});
    await page.waitForTimeout(800);
  }

  const passwordBox = page.locator('input[type="password"]:visible').first();
  if (await passwordBox.count()) {
    let userBox = page.getByLabel(/user\s*name/i).first();
    if (!(await userBox.count())) {
      userBox = page.getByPlaceholder(/user\s*name|account|username/i).first();
    }
    if (!(await userBox.count())) {
      const userCandidates = [
        'input[name="Username"]:visible',
        'input[name="UserName"]:visible',
        'input[name="username"]:visible',
        'input[name="Account"]:visible',
        'input[name="account"]:visible',
        'input[name="AccountNumber"]:visible',
        'input[id="Username"]:visible',
        'input[id="UserName"]:visible',
        'input[type="email"]:visible',
        'input[type="text"]:visible',
        'input[type="number"]:visible',
      ];
      for (const sel of userCandidates) {
        const loc = page.locator(sel).first();
        if (await loc.count()) {
          userBox = loc;
          break;
        }
      }
    }
    if (!(await userBox.count())) {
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

    await userBox.click({ timeout: 10_000 });
    await userBox.fill("");
    await userBox.pressSequentially(String(username), { delay: 30 });
    await passwordBox.click();
    await passwordBox.fill("");
    await passwordBox.pressSequentially(String(password), { delay: 30 });

    const loginBtn = page
      .getByRole("button", { name: /^log\s*in$/i })
      .or(page.locator('input[type="submit"][value*="Log" i]:visible'))
      .or(page.locator('button[type="submit"]:visible, input[type="submit"]:visible'))
      .first();
    if (await loginBtn.count()) {
      await Promise.all([page.waitForLoadState("domcontentloaded").catch(() => {}), loginBtn.click()]);
    } else {
      await passwordBox.press("Enter");
    }

    try {
      await page.locator('input[type="password"]:visible').waitFor({ state: "hidden", timeout: 30_000 });
    } catch {
      /* still on login */
    }
    await page
      .getByText(/SEARCH TYRES|Tyre Search|Quick Size/i)
      .first()
      .waitFor({ state: "visible", timeout: 8_000 })
      .catch(() => {});
    await page.waitForTimeout(500);
  }

  if (await page.locator('input[type="password"]:visible').count()) {
    throw new Error(
      "Yokohama login failed — check YOKOHAMA_USERNAME / YOKOHAMA_PASSWORD. " +
        "Retry: node scripts\\scrape-yokohama.js --headed --keep-open 205/55R16"
    );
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
      placeholder: el.getAttribute("placeholder") || "",
      visible: vis(el),
      value: String(el.value || "").slice(0, 40),
      text: String(el.innerText || el.textContent || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 40),
    });
    return {
      url: location.href,
      title: document.title,
      inputs: [...document.querySelectorAll("input, select, textarea")].map(pick),
      buttons: [...document.querySelectorAll("button, a, input[type='button'], input[type='submit']")]
        .filter(vis)
        .map(pick)
        .slice(0, 40),
    };
  });
}

function parseSizeParts(size) {
  const m = String(size || "")
    .toUpperCase()
    .replace(/\s+/g, "")
    .match(/^(\d{3})\/(\d{2})R(\d{2}(?:\.5)?)C?$/);
  if (!m) return null;
  return { width: m[1], profile: m[2], rim: m[3].replace(/\.0$/, "") };
}

function compactSizeQuery(size) {
  const parts = parseSizeParts(size);
  if (!parts) return String(size || "").replace(/[^\d]/g, "");
  return `${parts.width}${parts.profile}${parts.rim.replace(".", "")}`;
}

/** Only keep rows for the size we just searched (drop order-history leftovers). */
function filterRowsForSize(rows, size) {
  const want = String(size || "").replace(/\s+/g, "").toUpperCase();
  const compact = compactSizeQuery(size);
  return (rows || []).filter((r) => {
    const got = String(r.size || "").replace(/\s+/g, "").toUpperCase();
    if (got && got === want) return true;
    const blob = `${r.size || ""} ${r.description || ""} ${r.sku || ""}`.toUpperCase().replace(/\s+/g, "");
    return blob.includes(want) || (compact && blob.includes(compact));
  });
}

/** Find the main Tyre Search text box (COSTAR Angular — often unlabelled). */
async function findTyreSearchBox(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll("[data-yoko-search]")) el.removeAttribute("data-yoko-search");
  });

  const byLabel = page.getByLabel(/tyre\s*search|search\s*tyres|size/i);
  if (await byLabel.count()) {
    const el = byLabel.first();
    if (await el.isVisible().catch(() => false)) return el;
  }

  const label = page.getByText(/^Tyre Search$/i).first();
  if (await label.count()) {
    for (const xp of [
      "xpath=following::input[1]",
      "xpath=../input[1]",
      "xpath=..//input[1]",
      "xpath=ancestor::*[1]//input[1]",
      "xpath=ancestor::*[2]//input[1]",
      "xpath=ancestor::*[3]//input[1]",
    ]) {
      const near = label.locator(xp);
      if (await near.count()) {
        const el = near.first();
        if (await el.isVisible().catch(() => false)) return el;
      }
    }
  }

  // Mark the best DOM candidate, then return a Playwright locator.
  const marked = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 40 && r.height > 12 && r.top < 420 && r.bottom > 0;
    };
    const isField = (el) => {
      if (!el || !vis(el)) return false;
      const tag = el.tagName;
      if (tag === "TEXTAREA") return true;
      if (tag === "INPUT") {
        const t = (el.getAttribute("type") || "text").toLowerCase();
        return !t || t === "text" || t === "search" || t === "tel" || t === "number";
      }
      return el.getAttribute("contenteditable") === "true";
    };

    const mark = (el) => {
      el.setAttribute("data-yoko-search", "1");
      return true;
    };

    const nodes = [...document.querySelectorAll("div, span, label, td, th, p, h1, h2, h3, h4")];
    for (const node of nodes) {
      const t = String(node.textContent || "").replace(/\s+/g, " ").trim();
      if (!/^Tyre Search$/i.test(t) && !/^Tire Search$/i.test(t)) continue;
      let root = node;
      for (let i = 0; i < 6 && root; i++) {
        const field =
          root.querySelector("input:not([type=hidden]), textarea, [contenteditable='true']") ||
          root.parentElement?.querySelector("input:not([type=hidden]), textarea");
        if (isField(field)) return mark(field);
        root = root.parentElement;
      }
    }

    let best = null;
    let bestW = 0;
    for (const el of document.querySelectorAll("input:not([type=hidden]), textarea, [contenteditable='true']")) {
      if (!isField(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width > bestW) {
        bestW = r.width;
        best = el;
      }
    }
    return best ? mark(best) : false;
  });

  if (marked) {
    const loc = page.locator("[data-yoko-search='1']").first();
    if (await loc.count()) return loc;
  }
  return null;
}

async function fillSearchQuery(page, q) {
  const compact = compactSizeQuery(q);
  if (!compact) throw new Error(`Cannot build Yokohama search text for: ${q}`);

  // Close Quick Size modal if open.
  const closeQuick = page
    .locator("text=Quick Size (0-9 Only)")
    .locator("xpath=ancestor::*[contains(@class,'modal') or contains(@class,'dialog') or contains(@class,'popup')][1]")
    .getByText(/^×$|^x$/i);
  if (await closeQuick.count()) await closeQuick.first().click().catch(() => {});
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(200);

  const box = await findTyreSearchBox(page);
  if (!box) {
    const dump = await describeControls(page);
    throw new Error(`Tyre Search input not found. Page controls: ${JSON.stringify(dump)}`);
  }

  await box.click({ timeout: 10_000 });
  await box.press(process.platform === "darwin" ? "Meta+A" : "Control+A").catch(() => {});
  await box.press("Backspace").catch(() => {});
  try {
    await box.fill("");
  } catch {
    /* contenteditable may not support fill */
  }
  try {
    await box.pressSequentially(compact, { delay: 40 });
  } catch {
    await page.keyboard.type(compact, { delay: 40 });
  }
  await page.waitForTimeout(200);
  return compact;
}

async function searchSize(page, size, log = () => {}) {
  const q = String(size).trim();
  const compact = compactSizeQuery(q);
  await openSearchTyres(page);
  await page.getByText(/Tyre Search|Quick Size|Search/i).first().waitFor({ state: "visible", timeout: 30_000 });

  const clearBtn = page.getByRole("button", { name: /^Clear$/i }).or(page.locator('input[value="Clear"]'));
  if (await clearBtn.count()) {
    await clearBtn.first().click().catch(() => {});
    await page.waitForTimeout(400);
  }

  await fillSearchQuery(page, q);
  log(`  typed ${compact}`);

  const searchBtn = page.getByRole("button", { name: /^Search$/i }).or(page.locator('input[value="Search"]')).first();
  if (await searchBtn.count()) await searchBtn.click();
  else await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);

  const bodyText = await page.evaluate(() => String(document.body?.innerText || ""));
  const mentionsSize = bodyText.includes(q) || bodyText.includes(compact);
  const hasGetCost = await page.getByText(/Get Cost/i).count();
  const hasSku = await page.getByText(/SKU:/i).count();
  if (!mentionsSize || (!hasGetCost && !hasSku)) {
    const dump = await describeControls(page);
    throw new Error(
      `No search results for ${q} (tried ${compact}; sizeOnPage=${mentionsSize}). Controls: ${JSON.stringify(dump)}`
    );
  }
  log(`  results ok (Get Cost×${hasGetCost}, SKU×${hasSku})`);
}

async function revealAllCosts(page, log = () => {}) {
  // Always click the first remaining "Get Cost" — Angular rebuilds the list after each click,
  // so indexing nth(i) from a stale count misses rows.
  let clicked = 0;
  for (let i = 0; i < 24; i++) {
    const link = page.getByText(/Get Cost/i).first();
    if (!(await link.count())) break;
    if (!(await link.isVisible().catch(() => false))) break;
    try {
      await link.click({ timeout: 5_000 });
      clicked += 1;
      await page.waitForTimeout(500);
    } catch {
      break;
    }
  }
  // Wait for at least one real $ cost (not Tyrewise 6.65) to appear.
  try {
    await page.waitForFunction(() => {
      const t = String(document.body?.innerText || "");
      for (const m of t.matchAll(/\$\s*(\d+(?:\.\d+)?)/g)) {
        const n = Number(m[1]);
        if (n > 0 && Math.abs(n - 6.65) > 0.001) return true;
      }
      return false;
    }, { timeout: 12_000 });
  } catch {
    /* some sizes may only have Get Cost failures */
  }
  await page.waitForTimeout(400);
  const left = await page.getByText(/Get Cost/i).count();
  log(`  Get Cost clicked ×${clicked}, remaining ×${left}`);
}

async function readResultRows(page) {
  return page.evaluate(() => {
    const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
    const bySku = new Map();
    const remember = (row) => {
      if (!row?.sku) return;
      const prev = bySku.get(row.sku);
      const score = (r) => (/\$\s*\d/.test(r.cost || "") ? 2 : /Get Cost/i.test(r.cost || "") ? 1 : 0);
      if (!prev || score(row) >= score(prev)) bySku.set(row.sku, row);
    };

    for (const table of document.querySelectorAll("table")) {
      let headers = [...table.querySelectorAll("th")].map((th) => norm(th.textContent).toUpperCase());
      if (!headers.length) {
        const first = table.querySelector("tr");
        if (first) headers = [...first.querySelectorAll("td, th")].map((c) => norm(c.textContent).toUpperCase());
      }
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
        if (!/\d/.test(sizeCell) || /^SIZE$/i.test(sizeCell)) continue;
        const skuMatch = /SKU:\s*([A-Z0-9_-]+)/i.exec(sizeCell);
        const sizeMatch = /(\d{3}\s*\/\s*\d{2}\s*R\s*\d{2}(?:\.5)?C?|\d{3}\/\d{2}R\d{2}(?:\.5)?C?)/i.exec(sizeCell);
        remember({
          sku: skuMatch ? skuMatch[1] : "",
          size: sizeMatch ? sizeMatch[1].replace(/\s+/g, "") : "",
          description: norm(cells[iDesc]?.innerText || ""),
          cost: norm(cells[iCost]?.innerText || ""),
          onHand: norm(cells[iHand]?.innerText || ""),
        });
      }
    }

    for (const block of document.querySelectorAll("div, tr, li, article, section, td")) {
      const text = norm(block.innerText);
      if (!/SKU:/i.test(text) || text.length > 900) continue;
      if (!/\$\s*\d/.test(text) && !/Get Cost/i.test(text)) continue;
      const skuMatch = /SKU:\s*([A-Z0-9_-]+)/i.exec(text);
      if (!skuMatch) continue;
      const sizeMatch = /(\d{3}\/\d{2}R\d{2}(?:\.5)?C?)/i.exec(text);
      let cost = /Get Cost/i.test(text) ? "Get Cost ..." : "";
      for (const m of text.matchAll(/\$\s*(\d+(?:\.\d+)?)/g)) {
        const n = Number(m[1]);
        if (n > 0 && Math.abs(n - 6.65) > 0.001) {
          cost = `$${m[1]}`;
          break;
        }
      }
      const stockMatch = /(\d+)\+\s*More\s+Available|(\d+)\s+More\s+Available|(\d+)\+(?!\d)/i.exec(text);
      const descMatch = /Yokohama\s+\d{3}\/\d{2}R\d{2}[^\n$]{0,80}/i.exec(text);
      remember({
        sku: skuMatch[1],
        size: sizeMatch ? sizeMatch[1] : "",
        description: descMatch ? norm(descMatch[0]) : text.slice(0, 180),
        cost,
        onHand: stockMatch ? stockMatch[0] : "",
      });
    }

    return [...bySku.values()];
  });
}

/** Zip price JSON for Admin upload (prices only — no photos). */
async function writeUploadZip({ outDir, payload }) {
  const fs = require("fs");
  const archiver = require("archiver");
  const zipPath = path.join(outDir, "yokohama-tyre-upload.zip");
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(zipPath);
    const archive = archiver("zip", { zlib: { level: 9 } });
    out.on("close", resolve);
    archive.on("error", reject);
    archive.pipe(out);
    archive.append(JSON.stringify(payload, null, 2), { name: "yokohama-tyre-price-data.json" });
    archive.finalize();
  });
  return zipPath;
}

/**
 * Scrape Yokohama dealer costs for the given sizes (prices only).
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
      const file = path.join(screenshotDir, `yokohama-${name}.png`);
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
  let sizesOk = 0;
  let sizesEmpty = 0;
  try {
    log("Logging in to Yokohama dealers…");
    try {
      await ensureLoggedIn(page, { username, password });
    } catch (err) {
      lastError = err;
      await snap("login-failed");
      log(`  ${err.message}`);
      if (headed || keepOpen) {
        log("Browser staying open 90s so you can check the login page…");
        await page.waitForTimeout(90_000);
      }
      throw err;
    }
    await snap("after-login");

    for (const size of sizes) {
      log(`Search ${size}`);
      try {
        await searchSize(page, size, log);
        await snap(`after-search-${size.replace(/[^\w]+/g, "-")}`);
        await revealAllCosts(page, log);
        const allFound = await readResultRows(page);
        const found = filterRowsForSize(allFound, size);
        if (allFound.length && !found.length) {
          log(`  skipped ${allFound.length} leftover SKU(s) not matching ${size}`);
        }
        for (const r of found) {
          const key = `${r.sku}|${r.size}|${r.cost}`;
          if (seen.has(key)) continue;
          seen.add(key);
          raw.push({ ...r, searched: size });
        }
        const pricedHere = found.filter((r) => convertYokohamaRow(r)).length;
        const sampleCost = found.map((r) => r.cost).filter(Boolean).slice(0, 3).join(" | ");
        log(`  ${found.length} raw / ${pricedHere} priced for ${size}${sampleCost ? ` [${sampleCost}]` : ""}`);
        if (pricedHere) sizesOk += 1;
        else sizesEmpty += 1;
      } catch (err) {
        lastError = err;
        sizesEmpty += 1;
        log(`  failed: ${err.message}`);
        await snap(`fail-${size.replace(/[^\w]+/g, "-")}`);
      }
    }
    log(`Size summary: ${sizesOk} with prices, ${sizesEmpty} empty/failed (of ${sizes.length})`);

    if (headed && (keepOpen || lastError || !raw.length)) {
      log("Browser staying open 90s so you can look…");
      await page.waitForTimeout(90_000);
    } else if (headed) {
      await page.waitForTimeout(1500);
    }
  } finally {
    await browser.close().catch(() => {});
  }

  const rows = [];
  for (const r of raw) {
    const row = convertYokohamaRow(r);
    if (row) rows.push(row);
  }
  return {
    rows,
    raw,
    sizesTried: sizes,
    apiSamples,
    pictures: [],
    lastError: lastError ? String(lastError.message || lastError) : null,
  };
}

function buildUploadPayload(rows, scrapedOn = new Date().toISOString().slice(0, 10), pictures = []) {
  return {
    merge: true,
    scrapedOn,
    sources: [{ supplier: "Yokohama", scrapedOn, count: rows.length }],
    rows,
    pictures: (pictures || []).map((p) => ({
      brand: p.brand,
      pattern: p.pattern,
      file: String(p.file || "").replace(/\\/g, "/"),
    })),
  };
}

module.exports = {
  YOKOHAMA,
  SEARCH_URL,
  DEFAULT_SIZES,
  parseSizeParts,
  compactSizeQuery,
  filterRowsForSize,
  convertYokohamaRow,
  writeUploadZip,
  scrapeYokohama,
  buildUploadPayload,
};

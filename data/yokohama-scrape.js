/**
 * Local-only Yokohama NZ dealer scrape (dealers.yokohama.co.nz).
 * Workshop PC only (NZ network) — not Render.
 *
 * Default: prices only (login → Clear → search → Get Cost → merge zip).
 * With capturePhotos: after prices finish, a second pass grabs tread photos
 * per pattern (picture-view only then). Prefer picturesOnly zip so Admin
 * prices are not replaced.
 */

const path = require("path");
const { parseTyreName } = require("./tyre-suppliers");

const YOKOHAMA = "https://dealers.yokohama.co.nz";
const SEARCH_URL = `${YOKOHAMA}/WebOrder/Product/Search`;
const DEFAULT_TYREWISE = 6.65;

/** Junk / mis-parsed pattern tokens — never worth a photo pass. */
const SKIP_PHOTO_PATTERNS = new Set(
  ["a", "c", "xl", "lt", "advan", "alliance", "yokohama", "r", "zr"].map((s) => s.toLowerCase())
);

let _publicPatternImages = null;

/** Load bundled Yokohama EU (etc.) pattern → product photo URLs. */
function loadPublicPatternImages() {
  if (_publicPatternImages) return _publicPatternImages;
  try {
    _publicPatternImages = require("./yokohama-pattern-images.json");
  } catch {
    _publicPatternImages = {};
  }
  return _publicPatternImages;
}

/** Normalize pattern for map lookup (ES32, X-CV, XCV, …). */
function patternLookupKeys(pattern) {
  const raw = String(pattern || "").trim();
  if (!raw) return [];
  const upper = raw.toUpperCase().replace(/\s+/g, "");
  const bare = upper.replace(/[^A-Z0-9]/g, "");
  const keys = [upper, bare];
  if (upper.includes("-")) keys.push(upper.replace(/-/g, ""));
  return [...new Set(keys.filter(Boolean))];
}

/** True if this pattern string looks like a real tread code (not size/junk). */
function isPlausiblePhotoPattern(pattern) {
  const p = String(pattern || "").trim();
  if (!p || p.length < 2 || p.length > 24) return false;
  if (SKIP_PHOTO_PATTERNS.has(p.toLowerCase())) return false;
  if (/[/\s]/.test(p)) return false; // sizes like 235/45ZR18 or "/85V"
  if (/^\d/.test(p) && !/[A-Za-z]/.test(p)) return false;
  // Prefer codes with both letters and digits (ES32, G015, V105F, X-CV, AE51).
  if (/[A-Za-z]/.test(p) && /\d/.test(p)) return true;
  return /^[A-Za-z]{1,3}-[A-Za-z0-9]+$/i.test(p);
}

/** Public CDN tread photo for a pattern, or null. */
function lookupPublicPatternImage(pattern) {
  const map = loadPublicPatternImages();
  for (const key of patternLookupKeys(pattern)) {
    const url = map[key] || map[key.replace(/-/g, "")];
    if (url && /^https?:\/\//i.test(url)) return url;
  }
  return null;
}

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
    image: normalizeImageUrl(raw?.image),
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

/** Keep only absolute http(s) product picture URLs (not brand logos / chrome). */
function normalizeImageUrl(url, base = YOKOHAMA) {
  let s = String(url || "").trim();
  if (!s || s.startsWith("data:")) return null;
  if (s.startsWith("//")) s = `https:${s}`;
  if (s.startsWith("/")) {
    try {
      s = new URL(s, base).href;
    } catch {
      return null;
    }
  }
  if (!/^https?:\/\//i.test(s)) return null;
  if (
    /icon|sprite|logo|brand|banner|header|masthead|blank|placeholder|1x1|avatar|favicon|wordmark|emblem/i.test(
      s
    )
  ) {
    return null;
  }
  return s;
}

/**
 * Reject Yokohama brand-bar logos and other non-tread images.
 * Logos come out as a thin dark strip on a mostly-white 360² card (~2KB).
 */
async function isLikelyProductPhoto(buffer, sharp) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 800) return false;
  try {
    const meta = await sharp(buffer, { failOn: "none", limitInputPixels: 40_000_000 }).metadata();
    const w = meta.width || 0;
    const h = meta.height || 0;
    if (w < 100 || h < 100) return false;
    const ratio = w / h;
    if (ratio > 2.2 || ratio < 0.45) return false; // wide logo bars / tall strips
    const { data, info } = await sharp(buffer, { failOn: "none", limitInputPixels: 40_000_000 })
      .resize({ width: 120, height: 120, fit: "inside" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let dark = 0;
    let light = 0;
    let mid = 0;
    const n = info.width * info.height || 1;
    for (let i = 0; i < data.length; i += info.channels) {
      const s = data[i] + data[i + 1] + data[i + 2];
      if (s < 90) dark += 1;
      else if (s > 690) light += 1;
      else mid += 1;
    }
    // Brand bar on white: ~90% white, almost no mid-tones. Real tread photos have mid greys.
    if (light / n > 0.72 && mid / n < 0.18) return false;
    if (mid / n < 0.12 && light / n > 0.5) return false;
    return mid / n >= 0.12 || dark / n >= 0.2;
  } catch {
    return false;
  }
}

/** Pull SKU → image URL pairs out of dealer JSON responses. */
function harvestImagesFromJson(value, into, base = YOKOHAMA) {
  if (value == null) return;
  if (typeof value === "string") {
    try {
      if (value.trim().startsWith("{") || value.trim().startsWith("[")) {
        harvestImagesFromJson(JSON.parse(value), into, base);
      }
    } catch {
      /* not JSON */
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) harvestImagesFromJson(item, into, base);
    return;
  }
  if (typeof value !== "object") return;

  const skuRaw =
    value.SKU ?? value.Sku ?? value.sku ?? value.ProductCode ?? value.ItemCode ?? value.Code ?? value.ProductSku;
  const imgRaw =
    value.ImageUrl ??
    value.ImageURL ??
    value.imageUrl ??
    value.PhotoUrl ??
    value.PictureUrl ??
    value.ThumbnailUrl ??
    value.ThumbUrl ??
    value.LargeImageUrl ??
    value.ProductImageUrl ??
    value.Image ??
    value.image ??
    value.Photo ??
    value.Picture;
  const sku = skuRaw != null ? String(skuRaw).trim() : "";
  const image = normalizeImageUrl(imgRaw, base);
  if (sku && image) into.set(sku.toUpperCase(), image);

  for (const v of Object.values(value)) {
    if (v && typeof v === "object") harvestImagesFromJson(v, into, base);
  }
}

/** True if an <img> looks like a tyre thumbnail (not a status/chrome icon / logo bar). */
function isProductThumbJs() {
  return `(img) => {
    if (!img || img.tagName !== "IMG") return false;
    const src = String(img.currentSrc || img.src || img.getAttribute("data-src") || img.getAttribute("ng-src") || "");
    if (/icon|sprite|logo|brand|banner|header|blank\\.|1x1|favicon|prohibited|avatar|wordmark/i.test(src)) return false;
    const r = img.getBoundingClientRect();
    const w = Math.max(r.width, img.naturalWidth || 0, Number(img.getAttribute("width")) || 0);
    const h = Math.max(r.height, img.naturalHeight || 0, Number(img.getAttribute("height")) || 0);
    if (w < 36 || h < 36) return false;
    if (r.y < 60) return false; // header chrome
    const ratio = w / Math.max(h, 1);
    if (ratio > 2.2 || ratio < 0.45) return false; // Yokohama wordmark bars
    return true;
  }`;
}

async function countProductImages(page) {
  return page.evaluate((checkSrc) => {
    const isThumb = new Function(`return ${checkSrc}`)();
    let n = 0;
    for (const img of document.querySelectorAll("img")) {
      if (isThumb(img)) n += 1;
    }
    return n;
  }, isProductThumbJs());
}

async function waitForProductImages(page, min = 1, timeoutMs = 5_000) {
  try {
    await page.waitForFunction(
      ({ minCount, checkSrc }) => {
        const isThumb = new Function(`return ${checkSrc}`)();
        let n = 0;
        for (const img of document.querySelectorAll("img")) {
          if (isThumb(img)) n += 1;
        }
        return n >= minCount;
      },
      { minCount: min, checkSrc: isProductThumbJs() },
      { timeout: timeoutMs }
    );
  } catch {
    /* keep going */
  }
}

/**
 * Compact list hides photos. Click left-edge expand triangles so DESCRIPTION
 * tread thumbnails appear (every size has them on the dealer portal).
 */
async function expandResultRows(page, log = () => {}) {
  let imgs = await countProductImages(page);
  if (imgs >= 1) return imgs;

  for (let pass = 0; pass < 4; pass++) {
    const specsBefore = await page.getByText(/^Specifications$/i).count();
    const clicked = await page.evaluate(() => {
      let n = 0;
      const seen = new Set();
      const selectors = [
        "tr td:first-child i",
        "tr td:first-child span",
        "tr td:first-child a",
        "tr td:first-child button",
        "tr td:first-child img",
        "[class*='k-i-expand']",
        "[class*='expand']",
        ".fa-caret-right",
        ".fa-chevron-right",
        ".glyphicon-chevron-right",
        "[class*='collapsed']",
      ];
      for (const sel of selectors) {
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (r.width < 4 || r.height < 4 || r.width > 44 || r.height > 44) continue;
          if (r.y < 90 || r.x > 90) continue;
          const key = `${Math.round(r.x)}:${Math.round(r.y)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          try {
            el.click();
            n += 1;
          } catch {
            /* ignore */
          }
        }
      }
      if (!n) {
        for (const node of document.querySelectorAll("td, div, span")) {
          const t = String(node.textContent || "");
          if (!/SKU:\s*[A-Z0-9]/i.test(t) || t.length > 80) continue;
          const row = node.closest("tr") || node.parentElement;
          if (!row) continue;
          const box = row.getBoundingClientRect();
          for (const el of row.querySelectorAll("i, span, a, button, img")) {
            const r = el.getBoundingClientRect();
            if (r.x > box.x + 50 || r.width > 40 || r.height > 40) continue;
            if (r.width < 4 || r.height < 4) continue;
            try {
              el.click();
              n += 1;
              break;
            } catch {
              /* ignore */
            }
          }
        }
      }
      return n;
    });

    await page.waitForTimeout(550);
    await waitForProductImages(page, 1, 3_000);
    imgs = await countProductImages(page);
    const specsAfter = await page.getByText(/^Specifications$/i).count();
    if (imgs >= 1 || specsAfter > specsBefore) {
      log(`  expanded rows (${imgs} photos, ${specsAfter} specs panel(s))`);
      return imgs;
    }
    if (!clicked) break;
  }
  return imgs;
}

/** Switch list → picture/grid view and/or expand rows (photo pass only). */
async function preferPictureView(page, log = () => {}) {
  let imgs = await countProductImages(page);
  if (imgs >= 1) return imgs;

  const tryClick = async (loc, label) => {
    const n = await loc.count();
    for (let i = 0; i < Math.min(n, 8); i++) {
      const el = loc.nth(i);
      if (!(await el.isVisible().catch(() => false))) continue;
      try {
        await el.click({ timeout: 3_000 });
        await page.waitForTimeout(800);
        await waitForProductImages(page, 1, 3_000);
        imgs = await countProductImages(page);
        if (imgs >= 1) {
          log(`  switched to picture view via ${label} (${imgs} photos)`);
          return true;
        }
      } catch {
        /* try next */
      }
    }
    return false;
  };

  if (
    await tryClick(
      page.locator(
        'button[title*="Detail" i], button[title*="Image" i], button[title*="Picture" i], button[title*="Photo" i], button[title*="Card" i], button[title*="Grid" i], button[title*="Gallery" i], button[aria-label*="Detail" i], button[aria-label*="Image" i], button[aria-label*="Picture" i], button[aria-label*="Grid" i], a[title*="Detail" i], a[title*="Image" i], a[title*="Picture" i], a[title*="Grid" i]'
      ),
      "title"
    )
  ) {
    return imgs;
  }

  const headerSwitched = await page.evaluate(() => {
    const icons = [...document.querySelectorAll("button, a, i, span, div")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(
        ({ r }) =>
          r.y >= 0 && r.y < 78 && r.x < 240 && r.width >= 14 && r.width <= 56 && r.height >= 14 && r.height <= 56
      )
      .sort((a, b) => a.r.x - b.r.x);
    const picked = [];
    for (const item of icons) {
      const last = picked[picked.length - 1];
      if (last && Math.abs(last.r.x - item.r.x) < 8) continue;
      picked.push(item);
      if (picked.length >= 5) break;
    }
    for (let i = Math.min(picked.length, 4) - 1; i >= 1; i--) {
      try {
        picked[i].el.click();
        return i + 1;
      } catch {
        /* next */
      }
    }
    return 0;
  });
  if (headerSwitched) {
    await page.waitForTimeout(900);
    await waitForProductImages(page, 1, 4_000);
    imgs = await countProductImages(page);
    if (imgs >= 1) {
      log(`  switched to picture view via header icon #${headerSwitched} (${imgs} photos)`);
      return imgs;
    }
  }

  imgs = await expandResultRows(page, log);
  if (imgs >= 1) return imgs;

  if (
    await tryClick(
      page.locator(
        '[class*="view"] button:visible, [class*="View"] button:visible, [class*="toolbar"] button:visible, .btn-group button:visible, [role="toolbar"] button:visible'
      ),
      "toolbar"
    )
  ) {
    return imgs;
  }

  log(`  picture view not found (${imgs} product photos on screen)`);
  return imgs;
}

/** Map SKU → best absolute tread thumb URL currently visible. */
async function harvestVisibleProductImages(page) {
  return page.evaluate((checkSrc) => {
    const isThumb = new Function(`return ${checkSrc}`)();
    const absUrl = (img) => {
      const raw =
        img.currentSrc ||
        img.getAttribute("data-src") ||
        img.getAttribute("data-lazy-src") ||
        img.getAttribute("data-original") ||
        img.getAttribute("ng-src") ||
        img.src ||
        img.getAttribute("src") ||
        "";
      if (!raw || raw.startsWith("data:")) return "";
      try {
        return new URL(raw, location.href).href;
      } catch {
        return raw;
      }
    };
    const out = {};
    for (const el of document.querySelectorAll("tr, div, li, article, section, td")) {
      const text = String(el.innerText || "").replace(/\s+/g, " ").trim();
      if (text.length < 10 || text.length > 1200) continue;
      const skuMatch = /SKU:\s*([A-Z0-9_-]+)/i.exec(text);
      if (!skuMatch) continue;
      if (!/\d{3}\s*\/\s*\d{2}\s*R/i.test(text) && !/Yokohama/i.test(text)) continue;
      const sku = skuMatch[1].toUpperCase();
      let best = "";
      let bestArea = 0;
      for (const img of el.querySelectorAll("img")) {
        if (!isThumb(img)) continue;
        const src = absUrl(img);
        if (!src) continue;
        const r = img.getBoundingClientRect();
        const area = r.width * r.height;
        if (area > bestArea) {
          bestArea = area;
          best = src;
        }
      }
      if (best) out[sku] = best;
    }
    return out;
  }, isProductThumbJs());
}

async function screenshotSkuThumb(page, sku) {
  const handle = await page.evaluateHandle(
    ({ sku: want, checkSrc }) => {
      const isThumb = new Function(`return ${checkSrc}`)();
      const needles = [`SKU: ${want}`, `SKU:${want}`, want];
      let bestImg = null;
      let bestArea = 0;
      for (const el of document.querySelectorAll("tr, div, li, article, section, td")) {
        const text = String(el.innerText || "").replace(/\s+/g, " ").trim();
        if (text.length < 8 || text.length > 1200) continue;
        if (!needles.some((n) => text.includes(n))) continue;
        if (!/\d{3}\s*\/\s*\d{2}\s*R/i.test(text) && !/Yokohama/i.test(text)) continue;
        for (const img of el.querySelectorAll("img")) {
          if (!isThumb(img)) continue;
          const r = img.getBoundingClientRect();
          const area = r.width * r.height;
          if (area > bestArea) {
            bestArea = area;
            bestImg = img;
          }
        }
      }
      return bestImg;
    },
    { sku, checkSrc: isProductThumbJs() }
  );
  const element = handle.asElement();
  if (!element) {
    await handle.dispose().catch(() => {});
    return null;
  }
  try {
    await element.scrollIntoViewIfNeeded().catch(() => {});
    return await element.screenshot({ type: "png", timeout: 5_000 });
  } catch {
    return null;
  } finally {
    await handle.dispose().catch(() => {});
  }
}

function pictureFileName(brand, pattern) {
  const base = `${brand || ""}-${pattern || ""}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return `${base || "tyre"}.webp`;
}

/**
 * Download an image with Node fetch (works for public EU CDN without Playwright).
 */
async function fetchUrlBuffer(url, log = () => {}, label = "") {
  if (!url) return null;
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(45_000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      },
    });
    if (!res.ok) {
      log(`  photo URL HTTP ${res.status()} ${label || url}`);
      return null;
    }
    return Buffer.from(await res.arrayBuffer());
  } catch (err) {
    log(`  photo URL fail ${label || url}: ${err.message}`);
    return null;
  }
}

/** Playwright request fallback (dealer-host cookies sometimes needed). */
async function fetchImageBuffer(page, url, log, label) {
  if (!url) return null;
  // Public CDNs: prefer Node fetch (Playwright request is flaky off-dealer hosts).
  if (!/dealers\.yokohama\.co\.nz/i.test(url)) {
    const viaFetch = await fetchUrlBuffer(url, log, label);
    if (viaFetch) return viaFetch;
  }
  if (!page?.context?.().request) return null;
  try {
    const res = await page.context().request.get(url, { timeout: 30_000 });
    if (!res.ok()) {
      log(`  photo URL HTTP ${res.status()} ${label || url}`);
      return null;
    }
    return Buffer.from(await res.body());
  } catch (err) {
    log(`  photo URL fail ${label || url}: ${err.message}`);
    return null;
  }
}

/** Convert a raw product photo buffer → 360² webp (trim studio pad first). */
async function convertTreadPhotoBuffer(buffer, sharp) {
  if (!Buffer.isBuffer(buffer) || !sharp) return null;
  if (!(await isLikelyProductPhoto(buffer, sharp))) return null;
  let pipeline = sharp(buffer, { failOn: "none", limitInputPixels: 40_000_000 }).rotate();
  try {
    pipeline = sharp(await pipeline.trim({ threshold: 16 }).toBuffer(), {
      failOn: "none",
      limitInputPixels: 40_000_000,
    });
  } catch {
    pipeline = sharp(buffer, { failOn: "none", limitInputPixels: 40_000_000 }).rotate();
  }
  const converted = await pipeline
    .resize({ width: 360, height: 360, fit: "contain", background: "#ffffff" })
    .flatten({ background: "#ffffff" })
    .webp({ quality: 80 })
    .toBuffer();
  if (converted.length < 3_500) return null;
  return converted;
}

/**
 * No-login path: save public EU tread photos for the given patterns.
 * Used by scripts/build-yokohama-public-photos.js and as scrape fast-path helper.
 */
async function buildPublicPatternPictures({ patterns, outDir, brand = "Yokohama", log = () => {} }) {
  const fs = require("fs");
  let sharp;
  try {
    sharp = require("sharp");
  } catch {
    log("  sharp not installed — npm install sharp");
    return [];
  }
  const { nicePattern } = require("./tyre-prices");
  const imgDir = path.join(outDir, "yokohama-images");
  fs.mkdirSync(imgDir, { recursive: true });

  const pictures = [];
  const seen = new Set();
  const list = [...(patterns || [])]
    .map((p) => nicePattern(p))
    .filter((p) => p && isPlausiblePhotoPattern(p));

  log(`Public EU photos: ${list.length} pattern(s) to try`);
  for (const pattern of list) {
    const key = `${brand}|${pattern}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const url = lookupPublicPatternImage(pattern);
    if (!url) {
      log(`  no public map for ${pattern}`);
      continue;
    }
    const buf = await fetchUrlBuffer(url, log, `public:${pattern}`);
    if (!buf) continue;
    let out;
    try {
      out = await convertTreadPhotoBuffer(buf, sharp);
    } catch (err) {
      log(`  convert fail ${pattern}: ${err.message}`);
      continue;
    }
    if (!out) {
      log(`  skipped ${pattern} — public image rejected`);
      continue;
    }
    const file = pictureFileName(brand, pattern);
    fs.writeFileSync(path.join(imgDir, file), out);
    pictures.push({ brand, pattern, file: `yokohama-images/${file}`, source: "public" });
    log(`  saved ${pattern} (public, ${(out.length / 1024).toFixed(0)}KB)`);
  }
  log(`Public photos saved: ${pictures.length}`);
  return pictures;
}

async function downloadLocalPictures({ page, rows, rawRows, imageBySku, networkImageUrls, outDir, log = () => {} }) {
  const fs = require("fs");
  let sharp;
  try {
    sharp = require("sharp");
  } catch {
    log("  sharp not installed — skipping local photo save (npm install sharp)");
    return [];
  }
  const { nicePattern } = require("./tyre-prices");
  const imgDir = path.join(outDir, "yokohama-images");
  fs.mkdirSync(imgDir, { recursive: true });

  const list = [];
  if (rows?.length) {
    for (const row of rows) {
      if (row?.brand && row?.pattern) list.push(row);
    }
  } else {
    for (const raw of rawRows || []) {
      const row = convertYokohamaRow(raw);
      if (row) list.push({ ...row, image: raw.image || row.image });
    }
  }

  const pictures = [];
  const seen = new Set();
  for (const row of list) {
    const pattern = nicePattern(row.pattern);
    if (!pattern || !isPlausiblePhotoPattern(pattern)) continue;
    const key = `${row.brand}|${pattern}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const sku = String(row.sku || "").trim();
    const publicUrl = lookupPublicPatternImage(pattern);
    const dealerUrl =
      normalizeImageUrl(row.image) ||
      (sku ? imageBySku.get(sku.toUpperCase()) || imageBySku.get(sku) : null) ||
      null;

    // Prefer public EU tread Angle shots; dealer thumbs are often logos.
    const tryUrls = [];
    if (publicUrl) tryUrls.push({ url: publicUrl, label: `public:${pattern}` });
    if (dealerUrl && dealerUrl !== publicUrl) tryUrls.push({ url: dealerUrl, label: sku || pattern });
    for (const netUrl of networkImageUrls || []) {
      if (netUrl && netUrl !== publicUrl && netUrl !== dealerUrl) {
        tryUrls.push({ url: netUrl, label: `network:${pattern}` });
      }
    }

    const tryBuffers = [];
    for (const item of tryUrls) {
      const buf = await fetchImageBuffer(page, item.url, log, item.label);
      if (buf) tryBuffers.push(buf);
    }

    if (sku) {
      try {
        const shot = await screenshotSkuThumb(page, sku);
        if (shot) tryBuffers.push(shot);
      } catch {
        /* no on-screen image */
      }
    }

    let out = null;
    let source = "";
    for (let bi = 0; bi < tryBuffers.length; bi++) {
      const buffer = tryBuffers[bi];
      try {
        const converted = await convertTreadPhotoBuffer(buffer, sharp);
        if (!converted) continue;
        out = converted;
        source = publicUrl && bi === 0 ? "public" : "dealer";
        break;
      } catch (err) {
        log(`  photo convert fail ${pattern}: ${err.message}`);
      }
    }
    if (!out) {
      log(`  skipped ${pattern} — no tread photo (logo/empty rejected)`);
      continue;
    }

    const file = pictureFileName(row.brand, pattern);
    fs.writeFileSync(path.join(imgDir, file), out);
    pictures.push({ brand: row.brand, pattern, file: `yokohama-images/${file}`, source });
    log(`  saved ${pattern} (${source || "ok"}, ${(out.length / 1024).toFixed(0)}KB)`);
  }

  if (pictures.length) log(`  saved ${pictures.length} local photo(s) under yokohama-images/`);
  return pictures;
}

/** Second pass: public EU photos first, then dealer expand / network harvest. */
async function capturePatternPhotos({ page, pricedRows, imageBySku, networkImageUrls, outDir, log = () => {} }) {
  const { nicePattern } = require("./tyre-prices");
  const targets = new Map();
  for (const row of pricedRows || []) {
    const pattern = nicePattern(row.pattern);
    if (!pattern || !isPlausiblePhotoPattern(pattern)) continue;
    const key = pattern.toLowerCase();
    if (!targets.has(key)) targets.set(key, { ...row, pattern });
  }

  const byKey = new Map();
  const publicHits = [...targets.values()].filter((r) => lookupPublicPatternImage(r.pattern)).length;
  log(
    `Photo pass: ${targets.size} pattern(s) (${publicHits} public EU map; dealer expand for the rest; reject logos)`
  );

  let i = 0;
  for (const row of targets.values()) {
    i += 1;
    const key = `${row.brand}|${row.pattern}`.toLowerCase();
    const publicUrl = lookupPublicPatternImage(row.pattern);
    log(
      `Photo ${i}/${targets.size}: ${row.pattern} (${row.size} ${row.sku || ""})${publicUrl ? " [public]" : ""}`
    );

    try {
      // Fast path: official Yokohama EU Angle / product PNG via Node fetch (no dealer UI).
      if (publicUrl) {
        const batch = await buildPublicPatternPictures({
          patterns: [row.pattern],
          outDir,
          brand: row.brand || "Yokohama",
          log,
        });
        for (const p of batch) byKey.set(`${p.brand}|${p.pattern}`.toLowerCase(), p);
        if (byKey.has(key)) continue;
        log(`  public map rejected for ${row.pattern} — trying dealer`);
      }

      await searchSize(page, row.size, log);
      await preferPictureView(page, log);
      const visible = await harvestVisibleProductImages(page);
      for (const [sku, url] of Object.entries(visible || {})) {
        const clean = normalizeImageUrl(url);
        if (clean) imageBySku.set(String(sku).toUpperCase(), clean);
      }
      const netSlice = [...(networkImageUrls || [])].slice(-12);
      const withUrl = {
        ...row,
        image:
          (row.sku ? imageBySku.get(String(row.sku).toUpperCase()) : null) ||
          (row.sku ? visible[String(row.sku).toUpperCase()] : null) ||
          row.image,
      };
      const batch = await downloadLocalPictures({
        page,
        rows: [withUrl],
        imageBySku,
        networkImageUrls: netSlice,
        outDir,
        log,
      });
      for (const p of batch) byKey.set(`${p.brand}|${p.pattern}`.toLowerCase(), p);
      if (!byKey.has(key)) log(`  still no tread photo for ${row.pattern}`);
    } catch (err) {
      log(`  photo failed: ${err.message}`);
    }
  }
  return [...byKey.values()];
}

/** Zip JSON (+ optional yokohama-images) for Admin upload. */
async function writeUploadZip({ outDir, payload, pictures = [], zipName = "" } = {}) {
  const fs = require("fs");
  const archiver = require("archiver");
  const picturesOnly = Boolean(payload?.picturesOnly);
  const name =
    zipName ||
    (picturesOnly ? "yokohama-pictures-only.zip" : "yokohama-tyre-upload.zip");
  const jsonName = picturesOnly ? "yokohama-pictures-only.json" : "yokohama-tyre-price-data.json";
  const zipPath = path.join(outDir, name);
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(zipPath);
    const archive = archiver("zip", { zlib: { level: 9 } });
    out.on("close", resolve);
    archive.on("error", reject);
    archive.pipe(out);
    archive.append(JSON.stringify(payload, null, 2), { name: jsonName });
    // Keep legacy JSON name too so older Admin parsers still find pictures-only zips.
    if (picturesOnly) {
      archive.append(JSON.stringify(payload, null, 2), { name: "yokohama-tyre-price-data.json" });
    }
    for (const pic of pictures) {
      const abs = path.join(outDir, pic.file);
      if (fs.existsSync(abs)) archive.file(abs, { name: pic.file.replace(/\\/g, "/") });
    }
    archive.finalize();
  });
  return zipPath;
}

/**
 * Scrape Yokohama dealer costs (and optionally photos) for the given sizes.
 */
async function scrapeYokohama({
  username,
  password,
  sizes = DEFAULT_SIZES,
  headed = false,
  keepOpen = false,
  screenshotDir = null,
  capturePhotos = false,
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
  const imageBySku = new Map();
  const networkImageUrls = [];
  const seenNetImages = new Set();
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
      if (!/dealers\.yokohama\.co\.nz/i.test(url)) return;
      const ct = String(res.headers()["content-type"] || "");
      // Collect product image responses (logos still filtered later by isLikelyProductPhoto).
      if (/^image\//i.test(ct)) {
        const clean = normalizeImageUrl(url);
        if (clean && !seenNetImages.has(clean) && !/icon|sprite|logo|banner|favicon|1x1/i.test(clean)) {
          const len = Number(res.headers()["content-length"] || 0);
          if (!len || len >= 2_000) {
            seenNetImages.add(clean);
            networkImageUrls.push(clean);
            if (networkImageUrls.length > 80) networkImageUrls.shift();
          }
        }
        return;
      }
      if (!/json|javascript|text/i.test(ct) && !/product|search|tyre|item|catalog|cost|price/i.test(url)) return;
      const body = await res.text();
      if (!body || body.length > 2_000_000) return;
      harvestImagesFromJson(body, imageBySku);
      if (body.length < 20_000 && /cost|price|product|image/i.test(url + body.slice(0, 200))) {
        apiSamples.push({ url, status: res.status(), body: body.slice(0, 4000) });
      }
    } catch {
      /* ignore */
    }
  });

  const raw = [];
  const seen = new Set();
  let lastError = null;
  let sizesOk = 0;
  let sizesEmpty = 0;
  let pictures = [];
  try {
    log(capturePhotos ? "Yokohama scrape — prices first, then photos" : "Yokohama scrape — prices only");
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
          if (!r.image && r.sku) {
            const fromApi = imageBySku.get(String(r.sku).toUpperCase());
            if (fromApi) r.image = fromApi;
          }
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

    const rowsSoFar = [];
    for (const r of raw) {
      const row = convertYokohamaRow(r);
      if (row) rowsSoFar.push(row);
    }

    if (capturePhotos && screenshotDir && rowsSoFar.length) {
      pictures = await capturePatternPhotos({
        page,
        pricedRows: rowsSoFar,
        imageBySku,
        networkImageUrls,
        outDir: screenshotDir,
        log,
      });
      log(`Photos saved: ${pictures.length} pattern(s)`);
      try {
        const fs = require("fs");
        fs.writeFileSync(
          path.join(screenshotDir, "yokohama-image-debug.json"),
          JSON.stringify(
            {
              imageBySku: Object.fromEntries(imageBySku),
              networkImageUrls,
              publicMapSize: Object.keys(loadPublicPatternImages()).length,
              pictures,
            },
            null,
            2
          )
        );
      } catch {
        /* ignore */
      }
    }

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
    imageBySku: Object.fromEntries(imageBySku),
    pictures,
    lastError: lastError ? String(lastError.message || lastError) : null,
  };
}

function buildUploadPayload(rows, scrapedOn = new Date().toISOString().slice(0, 10), pictures = [], opts = {}) {
  const picturesOnly = Boolean(opts.picturesOnly);
  return {
    merge: !picturesOnly,
    picturesOnly,
    scrapedOn,
    sources: picturesOnly
      ? []
      : [{ supplier: "Yokohama", scrapedOn, count: rows.length }],
    rows: picturesOnly ? [] : rows,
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
  normalizeImageUrl,
  isLikelyProductPhoto,
  isPlausiblePhotoPattern,
  lookupPublicPatternImage,
  loadPublicPatternImages,
  harvestImagesFromJson,
  fetchUrlBuffer,
  convertTreadPhotoBuffer,
  buildPublicPatternPictures,
  downloadLocalPictures,
  writeUploadZip,
  scrapeYokohama,
  buildUploadPayload,
};

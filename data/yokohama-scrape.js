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
  // Prefer explicit availability phrases — never the leading "205" from a size.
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
  const sizeNorm = sizeMatch ? sizeMatch[1].replace(/\s+/g, "").toUpperCase() : String(size || "").replace(/\s+/g, "").toUpperCase();
  const skuMatch = /SKU:\s*([A-Z0-9_-]+)/i.exec(blob);
  const skuNorm = (skuMatch ? skuMatch[1] : String(sku || "")).trim();

  // Cost: first $ amount that is not Tyrewise 6.65 and not $0.00
  let costEx = null;
  for (const m of blob.matchAll(/\$\s*(\d+(?:\.\d+)?)/g)) {
    const n = Number(m[1]);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (Math.abs(n - 6.65) < 0.001) continue;
    costEx = n;
    break;
  }
  if (costEx === null) costEx = money(cost);

  // Description like: Yokohama 205/55R16 91H ES32 R2454 (A5) (B5)
  let loadSpeed = null;
  let pattern = "";
  const descClean = blob
    .replace(/SKU:\s*[A-Z0-9_-]+/ig, " ")
    .replace(/TYREWISE\s*=\s*\$?\s*[\d.]+/ig, " ")
    .replace(/\$\s*[\d.]+/g, " ")
    .replace(/ADD TO ORDER/ig, " ")
    .replace(/\d+\+?\s*More\s+Available/ig, " ")
    .replace(/\bMore\s+Available\b/ig, " ")
    .replace(/\s+/g, " ")
    .trim();
  const afterBrand = descClean.replace(/\bYokohama\b/gi, " ").replace(/\s+/g, " ").trim();
  const loadMatch = afterBrand.match(/\b(\d{2,3}(?:\/\d{2,3})?[A-Z])\b/);
  if (loadMatch) loadSpeed = loadMatch[1];
  let rest = afterBrand;
  // Strip every size occurrence (blob may join size + description).
  if (sizeNorm) {
    rest = rest.replace(new RegExp(sizeNorm.replace("/", "[\\/\\s]*"), "gi"), " ");
  }
  rest = rest.replace(/\d{3}\s*\/\s*\d{2}\s*R\s*\d{2}(?:\.5)?C?/gi, " ");
  if (loadSpeed) rest = rest.replace(new RegExp(`\\b${loadSpeed}\\b`, "g"), " ");
  const tokens = rest
    .split(/\s+/)
    .map((t) => t.replace(/[()]/g, ""))
    .filter(Boolean);
  // Pattern = first model code (ES32, E400, V105…) — never size, brand, or R#### warehouse id.
  pattern = (
    tokens.find(
      (t) =>
        /[A-Za-z]/.test(t) &&
        !/^Yokohama$/i.test(t) &&
        !/^\d{3}\/\d{2}R/i.test(t) &&
        !/^R\d{3,5}$/i.test(t) &&
        !/^[A-Z]\d$/i.test(t) && // A5 / B5 grade tags
        !/^\d+$/.test(t)
    ) || ""
  ).slice(0, 40);

  // Normalise size via parseTyreName when possible; keep our pattern/load unless empty.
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

/** Keep only absolute http(s) product picture URLs. */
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
  // Skip chrome icons — do not filter "placeholder" (dealer CDN paths sometimes include it).
  if (/icon|sprite|logo|blank\.|1x1|avatar|favicon|prohibited/i.test(s)) return null;
  return s;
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

/** Turn a Yokohama description + size/sku into a normalised supplier row. */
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
  // Land on WebOrder; COSTAR shows User Name / Password when the session is empty.
  await page.goto(YOKOHAMA + "/WebOrder/", { waitUntil: "domcontentloaded", timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(1000);
  if (!(await page.locator('input[type="password"]:visible').count())) {
    await page.goto(SEARCH_URL, { waitUntil: "domcontentloaded", timeout: 120_000 }).catch(() => {});
    await page.waitForTimeout(800);
  }

  const passwordBox = page.locator('input[type="password"]:visible').first();
  if (await passwordBox.count()) {
    // COSTAR login: labelled "User Name" + "Password" + "Login".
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
      await Promise.all([
        page.waitForLoadState("domcontentloaded").catch(() => {}),
        loginBtn.click(),
      ]);
    } else {
      await passwordBox.press("Enter");
    }

    // Do NOT treat "still on /WebOrder" as success — the login page is already there.
    try {
      await page.locator('input[type="password"]:visible').waitFor({ state: "hidden", timeout: 30_000 });
    } catch {
      /* still on login — checked below */
    }
    await page.getByText(/SEARCH TYRES|Tyre Search|Quick Size/i).first().waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(500);
  }

  if (await page.locator('input[type="password"]:visible').count()) {
    const hint = await page.evaluate(() => {
      const body = (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 280);
      const err =
        [...document.querySelectorAll(".validation-summary-errors, .error, .alert, [class*='error'], [class*='Error'], [class*='invalid']")]
          .map((el) => (el.innerText || "").trim())
          .filter(Boolean)[0] || "";
      const userVal = document.querySelector('input[type="text"], input[type="email"], input:not([type])')?.value || "";
      return { url: location.href, title: document.title, err, body, userLen: String(userVal).length };
    });
    const detail = hint.err || hint.body;
    throw new Error(
      `Yokohama login failed — check YOKOHAMA_USERNAME / YOKOHAMA_PASSWORD in .env` +
        ` (user length ${String(username).length}, filled field length ${hint.userLen})` +
        ` (page: ${hint.title || hint.url})` +
        (detail ? ` — ${detail}` : "") +
        `. Retry with: node scripts\\scrape-yokohama.js --headed --keep-open 205/55R16`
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

/** Parse "205/55R16" (or "205/55R16C") into width / profile / rim. */
function parseSizeParts(size) {
  const m = String(size || "")
    .toUpperCase()
    .replace(/\s+/g, "")
    .match(/^(\d{3})\/(\d{2})R(\d{2}(?:\.5)?)C?$/);
  if (!m) return null;
  return { width: m[1], profile: m[2], rim: m[3].replace(/\.0$/, "") };
}

/** Portal main search accepts compact size like 2055516 (see example "Yokohama 2056515 ES32"). */
function compactSizeQuery(size) {
  const parts = parseSizeParts(size);
  if (!parts) return String(size || "").replace(/[^\d]/g, "");
  return `${parts.width}${parts.profile}${parts.rim.replace(".", "")}`;
}

/**
 * Fill the main Tyre Search box (white input under "Tyre Search"), then the caller clicks Search.
 * Example value: 2055516 for 205/55R16.
 */
async function fillSearchQuery(page, q) {
  const compact = compactSizeQuery(q);
  if (!compact) throw new Error(`Cannot build Yokohama search text for: ${q}`);

  // Close Quick Size modal if a previous attempt left it open.
  const closeQuick = page.locator('text=Quick Size (0-9 Only)').locator("xpath=ancestor::div[1]").getByText(/^×$|^x$/i);
  if (await closeQuick.count()) await closeQuick.first().click().catch(() => {});
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(200);

  const byLabel = page.getByLabel(/tyre search/i);
  const visibleInputs = page.locator('input[type="text"]:visible, input:not([type]):visible, input[type="search"]:visible');
  let box = null;
  if (await byLabel.count()) box = byLabel.first();
  else if (await visibleInputs.count()) box = visibleInputs.first();

  if (!box) {
    // Angular may use a contenteditable / custom control; click near the Tyre Search label.
    const label = page.getByText(/^Tyre Search$/i).first();
    if (await label.count()) {
      const boxNear = label.locator("xpath=following::input[1]");
      if (await boxNear.count()) box = boxNear;
    }
  }
  if (!box) throw new Error("Tyre Search input not found");

  await box.click({ timeout: 10_000 });
  await box.fill("");
  await box.fill(compact);
  await page.waitForTimeout(200);
}

async function searchSize(page, size) {
  const q = String(size).trim();
  await openSearchTyres(page);
  await page.getByText(/Tyre Search|Quick Size|Search/i).first().waitFor({ state: "visible", timeout: 30_000 });

  await fillSearchQuery(page, q);

  const searchBtn = page.getByRole("button", { name: /^Search$/i }).or(page.locator('input[value="Search"]')).first();
  if (await searchBtn.count()) await searchBtn.click();
  else await page.keyboard.press("Enter");
  await page.waitForTimeout(1500);

  const hasGetCost = await page.getByText(/Get Cost/i).count();
  const hasSku = await page.getByText(/SKU:/i).count();
  if (!hasGetCost && !hasSku) {
    const dump = await describeControls(page);
    throw new Error(`No search results for ${q} (tried ${compactSizeQuery(q)}). Page controls: ${JSON.stringify(dump)}`);
  }
}

/** True if an <img> looks like a tyre thumbnail (not a status/chrome icon). */
function isProductThumbJs() {
  return `(img) => {
    if (!img || img.tagName !== "IMG") return false;
    const src = String(img.currentSrc || img.src || img.getAttribute("data-src") || img.getAttribute("ng-src") || "");
    if (/icon|sprite|logo|blank\\.|1x1|favicon|prohibited|avatar/i.test(src)) return false;
    const r = img.getBoundingClientRect();
    const w = Math.max(r.width, img.naturalWidth || 0, Number(img.getAttribute("width")) || 0);
    const h = Math.max(r.height, img.naturalHeight || 0, Number(img.getAttribute("height")) || 0);
    // Dealer thumbs are ~60–120px; status $ / no-entry icons are smaller.
    if (w < 36 || h < 36) return false;
    if (r.y < 60) return false; // header chrome
    return true;
  }`;
}

/** Count product-looking pictures (skip tiny icons). */
async function countProductImages(page) {
  return page.evaluate((checkSrc) => {
    // eslint-disable-next-line no-new-func
    const isThumb = new Function(`return ${checkSrc}`)();
    let n = 0;
    for (const img of document.querySelectorAll("img")) {
      if (isThumb(img)) n += 1;
    }
    return n;
  }, isProductThumbJs());
}

/** Wait briefly for lazy thumbnails after expand / view switch. */
async function waitForProductImages(page, min = 1, timeoutMs = 5_000) {
  try {
    await page.waitForFunction(
      ({ minCount, checkSrc }) => {
        // eslint-disable-next-line no-new-func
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
    /* keep going with whatever is on screen */
  }
}

/**
 * Compact list hides photos. Click left-edge red triangles to expand each
 * result row — expanded rows show DESCRIPTION thumbnails + Specifications.
 */
async function expandResultRows(page, log = () => {}) {
  let imgs = await countProductImages(page);
  if (imgs >= 2) return imgs;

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
          if (r.y < 90 || r.x > 90) continue; // left column under header only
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
      // Fallback: click tiny elements sitting just left of "SKU:" text.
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

/**
 * Portal defaults to compact list (no photos). Prefer grid/detail view and/or
 * expand rows so DESCRIPTION tread thumbnails are visible (every size has them).
 */
async function preferPictureView(page, log = () => {}) {
  let imgs = await countProductImages(page);
  if (imgs >= 2) return imgs;

  const tryClick = async (loc, label) => {
    const n = await loc.count();
    for (let i = 0; i < Math.min(n, 8); i++) {
      const el = loc.nth(i);
      if (!(await el.isVisible().catch(() => false))) continue;
      try {
        await el.click({ timeout: 3_000 });
        await page.waitForTimeout(800);
        await waitForProductImages(page, 2, 3_000);
        imgs = await countProductImages(page);
        if (imgs >= 2) {
          log(`  switched to picture view via ${label} (${imgs} photos)`);
          return true;
        }
      } catch {
        /* try next */
      }
    }
    return false;
  };

  // Title / aria-label toggles (Detail / Grid / Picture)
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

  // Red header view icons (hamburger | list | grid) — click rightmost small icon in top-left.
  const headerSwitched = await page.evaluate(() => {
    const icons = [...document.querySelectorAll("button, a, i, span, div")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(
        ({ r }) =>
          r.y >= 0 &&
          r.y < 78 &&
          r.x < 240 &&
          r.width >= 14 &&
          r.width <= 56 &&
          r.height >= 14 &&
          r.height <= 56
      )
      .sort((a, b) => a.r.x - b.r.x);
    const picked = [];
    for (const item of icons) {
      const last = picked[picked.length - 1];
      if (last && Math.abs(last.r.x - item.r.x) < 8) continue;
      picked.push(item);
      if (picked.length >= 5) break;
    }
    // Prefer grid/picture (usually 3rd icon); skip hamburger (1st).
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
    await waitForProductImages(page, 2, 4_000);
    imgs = await countProductImages(page);
    if (imgs >= 2) {
      log(`  switched to picture view via header icon #${headerSwitched} (${imgs} photos)`);
      return imgs;
    }
  }

  // Expand each compact row (red triangles) — this is what shows DESCRIPTION photos.
  imgs = await expandResultRows(page, log);
  if (imgs >= 1) return imgs;

  // Icon-only toolbar buttons near Search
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

/**
 * Map SKU → best absolute image URL currently visible for that product row.
 * Works on expanded detail rows and picture/grid view.
 */
async function harvestVisibleProductImages(page) {
  return page.evaluate((checkSrc) => {
    // eslint-disable-next-line no-new-func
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
      if (best && (!out[sku] || bestArea > 0)) out[sku] = best;
    }
    return out;
  }, isProductThumbJs());
}

/** Screenshot the largest product thumbnail near a SKU (DOM may be div-grid, not table). */
async function screenshotSkuThumb(page, sku) {
  const handle = await page.evaluateHandle(
    ({ sku: want, checkSrc }) => {
      // eslint-disable-next-line no-new-func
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

async function revealAllCosts(page) {
  // Re-query each time — Angular rebuilds rows after each Get Cost click.
  for (let pass = 0; pass < 8; pass++) {
    const links = page.getByText(/^Get Cost/i);
    const n = await links.count();
    if (!n) break;
    let clicked = 0;
    for (let i = 0; i < n; i++) {
      const link = links.nth(i);
      if (!(await link.isVisible().catch(() => false))) continue;
      try {
        await link.click({ timeout: 5_000 });
        clicked += 1;
        await page.waitForTimeout(450);
      } catch {
        /* row may have refreshed */
      }
    }
    if (!clicked) break;
    await page.waitForTimeout(300);
  }
  // Let late cost XHRs settle.
  await page.waitForTimeout(600);
}

async function readResultRows(page) {
  // Lazy images often need a scroll before src resolves.
  await page.evaluate(() => {
    for (const img of document.querySelectorAll("img")) {
      try {
        img.scrollIntoView({ block: "nearest", inline: "nearest" });
      } catch {
        /* ignore */
      }
    }
  });
  await page.waitForTimeout(400);

  return page.evaluate(() => {
    const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
    const absUrl = (src) => {
      if (!src || src.startsWith("data:")) return "";
      try {
        return new URL(src, location.href).href;
      } catch {
        return src;
      }
    };
    const imgSrc = (img) => {
      const srcset = String(img.getAttribute("srcset") || "")
        .split(",")[0]
        ?.trim()
        .split(/\s+/)[0];
      return (
        img.currentSrc ||
        img.getAttribute("data-src") ||
        img.getAttribute("data-lazy-src") ||
        img.getAttribute("data-original") ||
        img.getAttribute("ng-src") ||
        srcset ||
        img.src ||
        img.getAttribute("src") ||
        ""
      );
    };
    /** Largest non-icon picture under a result row (use on-screen size for lazy imgs). */
    const bestImage = (root) => {
      if (!root) return "";
      let best = "";
      let bestArea = 0;
      for (const img of root.querySelectorAll("img")) {
        const src = absUrl(imgSrc(img));
        if (!src) continue;
        if (/icon|sprite|logo|blank\.|1x1|prohibited|avatar|favicon/i.test(src)) continue;
        const r = img.getBoundingClientRect();
        const w = Math.max(r.width, img.naturalWidth || 0, Number(img.getAttribute("width")) || 0, img.width || 0);
        const h = Math.max(r.height, img.naturalHeight || 0, Number(img.getAttribute("height")) || 0, img.height || 0);
        if (w < 36 || h < 36) continue;
        const area = w * h;
        if (area > bestArea) {
          best = src;
          bestArea = area;
        }
      }
      // CSS background-image fallback (some Angular cards).
      if (!best) {
        for (const el of [root, ...root.querySelectorAll("[style*='background']")]) {
          const bg = String(getComputedStyle(el).backgroundImage || "");
          const m = /url\(["']?(https?:[^"')]+)/i.exec(bg);
          if (m && !/icon|sprite|logo|blank\.|favicon/i.test(m[1])) return m[1];
        }
      }
      return best;
    };
    /** Prefer a container that mentions this SKU and also has a product photo. */
    const imageForSku = (sku) => {
      if (!sku) return "";
      const needles = [`SKU: ${sku}`, `SKU:${sku}`, sku];
      let bestEl = null;
      let bestScore = Infinity;
      for (const el of document.querySelectorAll("tr, td, div, li, article, section")) {
        const text = norm(el.innerText);
        if (text.length < 8 || text.length > 900) continue;
        if (!needles.some((n) => text.includes(n))) continue;
        // Must look like a product row, not the whole page chrome.
        if (!/\d{3}\/\d{2}R/i.test(text) && !/Yokohama/i.test(text)) continue;
        const hasImg = el.querySelector("img") ? 1 : 0;
        const score = text.length - hasImg * 400;
        if (score < bestScore) {
          bestScore = score;
          bestEl = el;
        }
      }
      if (!bestEl) return "";
      // Walk up a few parents if the tightest text node has no img.
      let node = bestEl;
      for (let i = 0; i < 6 && node; i++) {
        const src = bestImage(node);
        if (src) return src;
        node = node.parentElement;
      }
      return "";
    };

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
        const sku = skuMatch ? skuMatch[1] : "";
        const descCell = cells[iDesc] || tr;
        rows.push({
          sku,
          size: sizeMatch ? sizeMatch[1].replace(/\s+/g, "") : "",
          description: norm(cells[iDesc]?.innerText || ""),
          cost: norm(cells[iCost]?.innerText || ""),
          onHand: norm(cells[iHand]?.innerText || ""),
          image: bestImage(descCell) || bestImage(tr) || imageForSku(sku),
        });
      }
    }
    // Angular / CSS-grid fallback: one entry per SKU (prefer blocks that include a photo).
    if (!rows.length) {
      const bySku = new Map();
      const blocks = [...document.querySelectorAll("div, tr, li, article, section, td")];
      for (const block of blocks) {
        const text = norm(block.innerText);
        if (!/SKU:/i.test(text) || text.length > 900) continue;
        if (!/\$\s*\d/.test(text) && !/Get Cost/i.test(text)) continue;
        const skuMatch = /SKU:\s*([A-Z0-9_-]+)/i.exec(text);
        if (!skuMatch) continue;
        const sku = skuMatch[1];
        const hasImg = block.querySelector("img") ? 1 : 0;
        const score = text.length - hasImg * 400;
        const prev = bySku.get(sku);
        if (prev && prev.score <= score) continue;
        const sizeMatch = /(\d{3}\/\d{2}R\d{2}(?:\.5)?C?)/i.exec(text);
        let cost = "";
        for (const m of text.matchAll(/\$\s*(\d+(?:\.\d+)?)/g)) {
          const n = Number(m[1]);
          if (n > 0 && Math.abs(n - 6.65) > 0.001) {
            cost = `$${m[1]}`;
            break;
          }
        }
        const stockMatch = /(\d+)\+\s*More\s+Available|(\d+)\s+More\s+Available|(\d+)\+(?!\d)/i.exec(text);
        const onHand = stockMatch ? stockMatch[0] : "";
        const descMatch = /Yokohama\s+\d{3}\/\d{2}R\d{2}[^\n$]{0,80}/i.exec(text);
        bySku.set(sku, {
          score,
          row: {
            sku,
            size: sizeMatch ? sizeMatch[1] : "",
            description: descMatch ? norm(descMatch[0]) : text.slice(0, 180),
            cost,
            onHand,
            image: bestImage(block) || imageForSku(sku),
          },
        });
      }
      for (const { row } of bySku.values()) {
        if (row.cost) rows.push(row);
      }
    }

    // Last pass: fill any missing pictures by SKU.
    for (const row of rows) {
      if (!row.image && row.sku) row.image = imageForSku(row.sku);
    }
    return rows;
  });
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
 * Download product photos on the workshop PC (NZ IP + dealer session).
 * Saves WebP files under outDir/yokohama-images/ for the Admin zip upload.
 * Prefers HTTP fetch of the dealer CDN URL; falls back to screenshoting the
 * DESCRIPTION thumbnail while this size's results are still on screen.
 */
async function downloadLocalPictures({
  page,
  rawRows,
  imageBySku,
  outDir,
  log = () => {},
  existingKeys = null,
}) {
  const fs = require("fs");
  const path = require("path");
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

  // Include unpriced rows (still "Get Cost") so we can grab their thumbs too.
  const converted = [];
  for (const raw of rawRows || []) {
    const row = convertYokohamaRow(raw);
    if (row) {
      converted.push({ ...row, _rawSku: raw.sku || row.sku });
      continue;
    }
    const sku = String(raw?.sku || "").trim();
    const blob = [raw?.size, raw?.description, raw?.sku].filter(Boolean).join(" ");
    const patternGuess =
      (/Yokohama\s+\d{3}\/\d{2}R\d{2}(?:\.5)?C?\s+\d{2,3}(?:\/\d{2,3})?[A-Z]\s+([A-Z0-9][A-Z0-9._-]{1,24})/i.exec(blob) ||
        [])[1] || "";
    if (!sku && !patternGuess) continue;
    converted.push({
      brand: "Yokohama",
      pattern: patternGuess || sku,
      sku,
      image: normalizeImageUrl(raw?.image),
      _rawSku: sku,
      _photoOnly: true,
    });
  }

  const pictures = [];
  const seen = existingKeys instanceof Set ? existingKeys : new Set();
  let savedThisBatch = 0;
  for (const row of converted) {
    const pattern = nicePattern(row.pattern);
    if (!pattern) continue;
    const key = `${row.brand}|${pattern}`.toLowerCase();
    if (seen.has(key)) continue;

    const sku = String(row._rawSku || row.sku || "").trim();
    let url =
      normalizeImageUrl(row.image) ||
      (sku ? imageBySku.get(sku.toUpperCase()) || imageBySku.get(sku) : null) ||
      null;

    let buffer = null;
    if (url) {
      try {
        const res = await page.context().request.get(url, { timeout: 30_000 });
        if (res.ok()) buffer = Buffer.from(await res.body());
      } catch (err) {
        log(`  photo URL fail ${sku || pattern}: ${err.message}`);
      }
    }

    // Fallback: screenshot the DESCRIPTION thumb still on screen for this SKU.
    if ((!buffer || buffer.length < 800) && sku) {
      try {
        buffer = await screenshotSkuThumb(page, sku);
      } catch {
        /* no on-screen image */
      }
    }

    if (!buffer || buffer.length < 800) continue;

    let out;
    try {
      out = await sharp(buffer, { failOn: "none", limitInputPixels: 40_000_000 })
        .rotate()
        .resize({ width: 360, height: 360, fit: "contain", background: "#ffffff" })
        .flatten({ background: "#ffffff" })
        .webp({ quality: 80 })
        .toBuffer();
    } catch (err) {
      log(`  photo convert fail ${pattern}: ${err.message}`);
      continue;
    }

    const file = pictureFileName(row.brand, pattern);
    fs.writeFileSync(path.join(imgDir, file), out);
    seen.add(key);
    pictures.push({ brand: row.brand, pattern, file: `yokohama-images/${file}` });
    savedThisBatch += 1;
  }

  log(`  saved ${savedThisBatch} local photo(s) this size (${seen.size} unique patterns total)`);
  return pictures;
}

/** Zip price JSON + local photos for a single Admin upload. */
async function writeUploadZip({ outDir, payload, pictures = [] }) {
  const fs = require("fs");
  const path = require("path");
  const archiver = require("archiver");
  const zipPath = path.join(outDir, "yokohama-tyre-upload.zip");
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(zipPath);
    const archive = archiver("zip", { zlib: { level: 9 } });
    out.on("close", resolve);
    archive.on("error", reject);
    archive.pipe(out);
    archive.append(JSON.stringify(payload, null, 2), { name: "yokohama-tyre-price-data.json" });
    for (const pic of pictures) {
      const abs = path.join(outDir, pic.file);
      if (fs.existsSync(abs)) archive.file(abs, { name: pic.file.replace(/\\/g, "/") });
    }
    archive.finalize();
  });
  return zipPath;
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
  const imageBySku = new Map();
  const networkImages = [];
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
      if (!/dealers\.yokohama\.co\.nz|yokohama\.co\.nz/i.test(url)) return;
      const ct = String(res.headers()["content-type"] || "");
      if (/^image\//i.test(ct)) {
        if (!/icon|sprite|logo|blank|1x1|favicon/i.test(url)) networkImages.push(url);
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
  let pictures = [];
  try {
    log("Logging in to Yokohama dealers…");
    try {
      await ensureLoggedIn(page, { username, password });
    } catch (err) {
      lastError = err;
      await snap("login-failed");
      log(`  ${err.message}`);
      if (headed || keepOpen) {
        log("Browser staying open 90s so you can check the login page (or press Ctrl+C)…");
        await page.waitForTimeout(90_000);
      }
      throw err;
    }
    await snap("after-login");
    const pictureKeys = new Set();
    for (const size of sizes) {
      log(`Search ${size}`);
      try {
        await searchSize(page, size);
        await snap(`after-search-${size.replace(/[^\w]+/g, "-")}`);
        // Compact list hides thumbs — switch to grid/detail and/or expand rows.
        await preferPictureView(page, log);
        await expandResultRows(page, log);
        await waitForProductImages(page, 1, 4_000);
        const pageImgs = await countProductImages(page);
        log(`  page product imgs: ${pageImgs}; api image skus: ${imageBySku.size}`);

        // Harvest SKU→URL from visible thumbs BEFORE Get Cost re-renders rows.
        const visibleImgs = await harvestVisibleProductImages(page);
        for (const [sku, url] of Object.entries(visibleImgs)) {
          if (url) imageBySku.set(String(sku).toUpperCase(), url);
        }

        // Grab photos while expanded thumbs are still on screen (incl. unpriced rows).
        let preCostRows = await readResultRows(page);
        for (const r of preCostRows) {
          if (!r.image && r.sku) {
            const fromMap =
              visibleImgs[String(r.sku).toUpperCase()] ||
              imageBySku.get(String(r.sku).toUpperCase());
            if (fromMap) r.image = fromMap;
          }
        }
        if (screenshotDir && preCostRows.length) {
          const batch = await downloadLocalPictures({
            page,
            rawRows: preCostRows,
            imageBySku,
            outDir: screenshotDir,
            log,
            existingKeys: pictureKeys,
          });
          const byKey = new Map(pictures.map((p) => [`${p.brand}|${p.pattern}`.toLowerCase(), p]));
          for (const p of batch) byKey.set(`${p.brand}|${p.pattern}`.toLowerCase(), p);
          pictures = [...byKey.values()];
        }

        await revealAllCosts(page);
        // Re-expand if Get Cost collapsed detail panels.
        await expandResultRows(page, log);
        await waitForProductImages(page, 1, 2_500);
        const found = await readResultRows(page);
        for (const r of found) {
          if (!r.image && r.sku) {
            const fromApi =
              visibleImgs[String(r.sku).toUpperCase()] ||
              imageBySku.get(String(r.sku).toUpperCase());
            if (fromApi) r.image = fromApi;
          }
          const key = `${r.sku}|${r.size}|${r.cost}`;
          if (seen.has(key)) continue;
          seen.add(key);
          raw.push({ ...r, searched: size });
        }
        const withImg = found.filter((r) => r.image).length;
        log(`  ${found.length} row(s), ${withImg} with photo URLs; ${pictures.length} local pattern photo(s)`);

        // Catch any new patterns that only appeared after cost reveal.
        if (screenshotDir && found.length) {
          const batch = await downloadLocalPictures({
            page,
            rawRows: found,
            imageBySku,
            outDir: screenshotDir,
            log,
            existingKeys: pictureKeys,
          });
          const byKey = new Map(pictures.map((p) => [`${p.brand}|${p.pattern}`.toLowerCase(), p]));
          for (const p of batch) byKey.set(`${p.brand}|${p.pattern}`.toLowerCase(), p);
          pictures = [...byKey.values()];
        }
      } catch (err) {
        lastError = err;
        log(`  failed: ${err.message}`);
        await snap(`fail-${size.replace(/[^\w]+/g, "-")}`);
      }
    }
    if (screenshotDir) {
      try {
        const fs = require("fs");
        const debugFile = require("path").join(screenshotDir, "yokohama-image-debug.json");
        fs.writeFileSync(
          debugFile,
          JSON.stringify(
            {
              imageBySku: Object.fromEntries(imageBySku),
              networkImages: networkImages.slice(0, 80),
              pictures,
            },
            null,
            2
          )
        );
        log(`  image debug: ${debugFile}`);
      } catch {
        /* ignore */
      }
    }
    if (headed && (keepOpen || lastError || !raw.length)) {
      log("Browser staying open 90s so you can look (or press Ctrl+C)…");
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
  convertYokohamaRow,
  normalizeImageUrl,
  harvestImagesFromJson,
  downloadLocalPictures,
  writeUploadZip,
  scrapeYokohama,
  buildUploadPayload,
};

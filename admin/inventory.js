(function () {
  const Admin = window.DeaneAdmin;

  const BANDS = [
    { max: 10, minPct: 100, maxPct: 150, label: "$0–$10" },
    { max: 25, minPct: 100, maxPct: 120, label: "$10–$25" },
    { max: 50, minPct: 80, maxPct: 100, label: "$25–$50" },
    { max: 100, minPct: 60, maxPct: 80, label: "$50–$100" },
    { max: 250, minPct: 50, maxPct: 60, label: "$100–$250" },
    { max: 500, minPct: 40, maxPct: 50, label: "$250–$500" },
    { max: null, minPct: 25, maxPct: 40, label: "$500+" },
  ];
  const FIXED_MARKUP = {
    oil_filter: 150,
    air_filter: 150,
    cabin_filter: 150,
    wiper_blade: 200,
  };
  const BRAKE_PAD_INCL = { jap: 149, euro: 189 };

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

  let categories = [];
  let tyrePricing = null;
  let items = [];
  let categoryFilter = "";
  let editingId = "";
  let sellTouched = false;
  let receiveSellTouched = false;
  let receiveKeptSell = false;
  let receiveLineAlready = false;

  const searchEl = document.getElementById("stock-search");
  const listEl = document.getElementById("stock-list");
  const form = document.getElementById("stock-form");
  const catsEl = document.getElementById("stock-categories");
  const guideEl = document.getElementById("stock-price-guide");
  const statusEl = document.getElementById("stock-status");
  const receiveDialog = document.getElementById("stock-receive-dialog");
  const receiveForm = document.getElementById("stock-receive-form");
  const receiveGuide = document.getElementById("stock-receive-guide");

  function money(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "$0.00";
    return `$${n.toFixed(2)}`;
  }

  function formatQty(value, unit) {
    const n = Math.round((Number(value) || 0) * 1000) / 1000;
    const text = String(n);
    return unit === "litre" ? `${text} L` : text;
  }

  /** A retail price set incl GST (e.g. $288) is stored ex GST to the cent, so show the whole dollar again. */
  function inclPrice(sell) {
    const incl = (Number(sell) || 0) * 1.15;
    const dollars = Math.round(incl);
    return dollars > 0 && Math.abs(incl - dollars) < 0.01 ? dollars : Math.round(incl * 100) / 100;
  }

  function formatMarkup(cost, sell) {
    const c = Number(cost) || 0;
    const s = Number(sell) || 0;
    if (!(c > 0)) return "—";
    const pct = Math.round(((s / c) - 1) * 1000) / 10;
    const text = Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
    return `${text}%`;
  }

  function brakePadRange(text) {
    const hay = String(text || "");
    const euro = /\beuro(?:pean)?\b/i.test(hay);
    const jap = /\bjap(?:anese)?\b/i.test(hay);
    if (euro && jap) return "both";
    if (euro) return "euro";
    if (jap) return "jap";
    return "";
  }

  function brakePadRetail(range) {
    const euro = range === "euro";
    const inclGst = euro ? BRAKE_PAD_INCL.euro : BRAKE_PAD_INCL.jap;
    return {
      incl: inclGst,
      sell: Math.round((inclGst / 1.15) * 100) / 100,
      band: euro ? "European brake pads" : "Japanese brake pads",
    };
  }

  function suggestPrice(cost, category, fitment) {
    const c = Math.round(Math.max(0, Number(cost) || 0) * 100) / 100;
    const incl = (amount) => Math.round((amount * 1.15 + Number.EPSILON) * 100) / 100;
    if (category === "brake_pad") {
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
    const fixed = FIXED_MARKUP[category];
    if (Number.isFinite(fixed)) {
      const sell = c > 0 ? Math.round(c * (1 + fixed / 100) * 100) / 100 : 0;
      const band = category === "wiper_blade" ? "Wiper blades" : "Filters";
      return {
        cost: c,
        band,
        markupMin: fixed,
        markupMax: fixed,
        sellMin: sell,
        sellMax: sell,
        sell,
        sellMinIncl: incl(sell),
        sellMaxIncl: incl(sell),
        sellIncl: incl(sell),
      };
    }
    const band = BANDS.find((row) => row.max == null || c <= row.max) || BANDS[BANDS.length - 1];
    const sellMin = c > 0 ? Math.round(c * (1 + band.minPct / 100) * 100) / 100 : 0;
    const sellMax = c > 0 ? Math.round(c * (1 + band.maxPct / 100) * 100) / 100 : 0;
    return {
      cost: c,
      band: band.label,
      markupMin: band.minPct,
      markupMax: band.maxPct,
      sellMin,
      sellMax,
      sell: sellMin,
      sellMinIncl: incl(sellMin),
      sellMaxIncl: incl(sellMax),
      sellIncl: incl(sellMin),
    };
  }

  function rimInches(text) {
    const m = /R(\d{2}(?:\.\d+)?)/i.exec(String(text || "")) || /\b\d{3}\/?\d{2}R?(\d{2})\b/i.exec(String(text || ""));
    return m ? Number(m[1]) : null;
  }

  function isRunFlatText(text) {
    return /\b(RUN[\s-]?FLATS?|RUNFLAT|SSR|ROF|RFT|ZP|ZPS|SELF[\s-]?SUPPORTING)\b/i.test(String(text || ""));
  }

  function fittingForStock(settings, text) {
    const s = settings || {};
    if (isRunFlatText(text)) return Number(s.fittingRunFlat ?? 60);
    const rim = rimInches(text);
    if (rim == null || rim <= 16) return Number(s.fittingIncl ?? 30);
    if (rim <= 18) return Number(s.fittingR17R18 ?? 30);
    if (rim <= 20) return Number(s.fittingR19R20 ?? 35);
    return Number(s.fittingR21R22 ?? 45);
  }

  /** Same as the website: tyre × 1.15 × (1 + markup) + stewardship × 1.15 + fitting, rounded up; less fitting. */
  function tyreRetail(tyreCost, stewardship, stockText) {
    const p = tyrePricing || {};
    const s = p.settings || { fittingIncl: 30, fittingR17R18: 30, fittingR19R20: 35, fittingR21R22: 45, fittingRunFlat: 60, includeTyrewise: true };
    const bands = p.markupBands || [{ minCost: 0, pct: 40 }];
    const tyre = Number(tyreCost) || 0;
    if (!(tyre > 0)) return null;
    const fee = s.includeTyrewise ? (Number(stewardship) > 0 ? Number(stewardship) : Number(p.defaultStewardshipEx) || 6.65) : 0;
    const pct = (bands.find((b) => tyre >= b.minCost) || bands[bands.length - 1]).pct;
    const fitting = fittingForStock(s, stockText);
    const fitted = Math.ceil(tyre * 1.15 * (1 + pct / 100) + fee * 1.15 + fitting);
    const incl = fitted - fitting;
    const cents = Math.round(incl * 100);
    return { tyre, fee, pct, fitting, fitted, incl, sell: (cents - Math.round((cents * 3) / 23)) / 100 };
  }

  function tyreGuideText(t, sell) {
    if (!t) return "Enter the tyre cost to see the sell price.";
    const chosen = Number(sell);
    const own = Number.isFinite(chosen) && Math.abs(chosen - t.sell) >= 0.005 ? ` This sell price is ${money(chosen)} ex GST, ${money(inclPrice(chosen))} incl.` : "";
    const listed = items.find((row) => row.id === editingId);
    const web = Number(listed?.websiteTyre?.fitted) || 0;
    const onSite = web
      ? ` Invoices charge the website price, ${money(web)} fitted (tyre + Tyrewise + fitting).`
      : "";
    return `Same as the website: tyre ${money(t.tyre)} × 1.15 × (1 + ${t.pct}%) + Tyrewise ${money(t.fee)} × 1.15 + fitting ${money(t.fitting)} = ${money(t.fitted)} fitted. Less fitting, the tyre sells at ${money(t.incl)} incl GST (${money(t.sell)} ex).${own}${onSite}`;
  }

  function partKey(value) {
    return String(value || "").replace(/\s+/g, "").toUpperCase();
  }

  function nameKey(value) {
    return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function leadingPartCode(value) {
    const match = String(value || "").trim().match(/^([A-Za-z]?\d{3,6}[A-Za-z]?)\b/);
    return match ? partKey(match[1]) : "";
  }

  function supplierKey(value) {
    return nameKey(value)
      .replace(/\b(ltd|limited|pty|inc|company|co|nz|services|service)\b/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function sameSupplier(a, b) {
    const left = supplierKey(a);
    const right = supplierKey(b);
    return !left || !right || left === right;
  }

  function batteryPartKey(input) {
    const codes = [partKey(input?.partNumber), leadingPartCode(input?.name), leadingPartCode(input?.rawLineText)].filter(Boolean);
    for (const code of codes) {
      if (items.some((row) => row.category === "battery" && partKey(row.partNumber) === code)) return code;
    }
    return String(input?.category || "") === "battery" ? partKey(input?.partNumber) : "";
  }

  function looksLikeBattery(input) {
    const blob = `${input?.name || ""} ${input?.partNumber || ""} ${input?.rawLineText || ""}`;
    if (/\bbattery\b/i.test(blob) || /\bbat\b/i.test(blob)) return true;
    return Boolean(batteryPartKey(input));
  }

  let receiveRawLine = "";

  function findExactStockMatch(input) {
    const category = String(input?.category || "");
    const key = partKey(input?.partNumber);
    const name = nameKey(input?.name);
    if (key) {
      const hits = items.filter((row) => {
        if (row.category !== category || partKey(row.partNumber) !== key) return false;
        if (category === "tyre" && name && nameKey(row.name) !== name) return false;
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
    if (!name || !category) return null;
    return (
      items.find(
        (row) => row.category === category && nameKey(row.name) === name && nameKey(row.supplier) === supplier
      ) || null
    );
  }

  function findBatteryStockMatch(input) {
    const key = batteryPartKey(input);
    const name = nameKey(input?.name);
    if (key) {
      let hits = items.filter((row) => row.category === "battery" && partKey(row.partNumber) === key);
      const supplied = hits.filter((row) => sameSupplier(row.supplier, input?.supplier));
      if (supplied.length) hits = supplied;
      if (hits.length === 1) return hits[0];
      if (hits.length > 1) {
        return hits.find((row) => /consignment/i.test(row.notes || "")) || hits[0];
      }
    }
    if (!name) return null;
    return (
      items.find(
        (row) => row.category === "battery" && nameKey(row.name) === name && sameSupplier(row.supplier, input?.supplier)
      ) || null
    );
  }

  function oilGrade(text) {
    const match = String(text || "").match(/(\d{1,2})\s*w\s*[- ]?\s*(\d{2})\b/i);
    if (!match) return "";
    return `${Number(match[1])}W-${match[2]}`;
  }

  function oilDrumLitres(text) {
    if (!oilGrade(text)) return 0;
    const pack = String(text || "").match(/(\d{2,3}(?:\.\d+)?)\s*(?:l|litres?|ltr)\b/i);
    const litres = pack ? Number(pack[1]) : 0;
    return litres >= 20 ? litres : 0;
  }

  function matchEngineOilStock(input) {
    const grade = oilGrade(`${input?.name || ""} ${input?.partNumber || ""} ${input?.rawLineText || ""}`);
    if (!grade) return null;
    const hits = items.filter((row) => {
      if (row.category !== "engine_oil" && row.unit !== "litre") return false;
      return oilGrade(`${row.name || ""} ${row.partNumber || ""} ${row.notes || ""}`) === grade;
    });
    const wanted = supplierKey(input?.supplier);
    if (wanted) {
      const supplied = hits.filter((row) => {
        const key = supplierKey(row.supplier);
        return Boolean(key) && key === wanted;
      });
      if (supplied.length === 1) return supplied[0];
      if (supplied.length > 1) return null;
      const awaiting = hits.filter((row) => !supplierKey(row.supplier));
      return awaiting.length === 1 ? awaiting[0] : null;
    }
    return hits.length === 1 ? hits[0] : null;
  }

  function findStockMatch(input) {
    const category = String(input?.category || "");
    const text = `${input?.name || ""} ${input?.partNumber || ""} ${input?.rawLineText || ""}`;
    if (category === "engine_oil" || oilGrade(text)) {
      const byGrade = matchEngineOilStock(input);
      if (byGrade) return byGrade;
      if (category === "engine_oil") return findExactStockMatch(input);
    }
    if (category === "battery" || looksLikeBattery(input)) {
      return findBatteryStockMatch(input);
    }
    return findExactStockMatch(input);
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

  function categoryById(id) {
    return categories.find((row) => row.id === id) || null;
  }

  function costCell(item, unit) {
    const fee = Number(item?.stewardshipFee) || 0;
    if (!(fee > 0)) return `${money(item.costPrice)}${unit}`;
    return `${money(item.costPrice)}${unit}<div class="muted small">tyre ${money(item.tyrePrice)} + stewardship ${money(fee)}</div>`;
  }

  function editorSplitOpen() {
    return Boolean(form?.querySelector("[data-stewardship-field]") && !form.querySelector("[data-stewardship-field]").hidden);
  }

  const TYRE_STEWARDSHIP_EX_GST = 6.65;

  function setEditorSplit(item, defaults) {
    const tyreField = form?.querySelector("[data-tyre-price-field]");
    const feeField = form?.querySelector("[data-stewardship-field]");
    const category = defaults?.category || item?.category || "";
    const savedFee = Number(item?.stewardshipFee) || 0;
    let fee = defaults?.fee != null ? Number(defaults.fee) : savedFee;
    const show = category === "tyre" || fee > 0;
    if (show && !(fee > 0)) fee = TYRE_STEWARDSHIP_EX_GST;
    if (tyreField) tyreField.hidden = !show;
    if (feeField) feeField.hidden = !show;
    if (!form) return;
    let tyrePrice = defaults?.tyrePrice != null ? Number(defaults.tyrePrice) : Number(item?.tyrePrice) || 0;
    if (show && !(tyrePrice > 0)) {
      const cost = Number(item?.costPrice) || 0;
      tyrePrice = savedFee > 0 ? Math.max(0, cost - savedFee) : cost;
    }
    form.elements.tyrePrice.value = show ? roundMoney(tyrePrice).toFixed(2) : "";
    form.elements.stewardshipFee.value = show ? roundMoney(fee).toFixed(2) : "";
    form.elements.costPrice.readOnly = show;
    if (show) form.elements.costPrice.value = roundMoney(tyrePrice + fee).toFixed(2);
    else form.elements.costPrice.readOnly = false;
  }

  function syncEditorSplit() {
    if (!form || !editorSplitOpen()) {
      if (form) form.elements.costPrice.readOnly = false;
      return;
    }
    const tyre = Number(form.elements.tyrePrice.value) || 0;
    const fee = Number(form.elements.stewardshipFee.value) || 0;
    form.elements.costPrice.value = roundMoney(tyre + fee).toFixed(2);
    form.elements.costPrice.readOnly = true;
  }

  function receiveSplitOpen() {
    return Boolean(
      receiveForm?.querySelector("[data-receive-fee-field]") &&
        !receiveForm.querySelector("[data-receive-fee-field]").hidden
    );
  }

  function setReceiveSplit(tyrePrice, fee) {
    const tyreField = receiveForm?.querySelector("[data-receive-tyre-field]");
    const feeField = receiveForm?.querySelector("[data-receive-fee-field]");
    const show = Number(fee) > 0;
    if (tyreField) tyreField.hidden = !show;
    if (feeField) feeField.hidden = !show;
    if (!receiveForm) return;
    receiveForm.elements.tyrePrice.value = show ? roundMoney(tyrePrice).toFixed(2) : "";
    receiveForm.elements.stewardshipFee.value = show ? roundMoney(fee).toFixed(2) : "";
    receiveForm.elements.costPrice.readOnly = show;
    if (show) {
      receiveForm.elements.costPrice.value = roundMoney(Number(tyrePrice) + Number(fee)).toFixed(2);
    }
  }

  function syncReceiveSplit() {
    if (!receiveForm || !receiveSplitOpen()) return;
    const tyre = Number(receiveForm.elements.tyrePrice.value) || 0;
    const fee = Number(receiveForm.elements.stewardshipFee.value) || 0;
    receiveForm.elements.costPrice.value = roundMoney(tyre + fee).toFixed(2);
    receiveForm.elements.costPrice.readOnly = true;
  }

  function flash(msg) {
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = msg;
      setTimeout(() => {
        if (statusEl.textContent === msg) statusEl.hidden = true;
      }, 2800);
    }
    const invoiceStatus = document.getElementById("supplier-invoice-save-status");
    const invoiceOpen = document.getElementById("supplier-invoices-section");
    if (invoiceStatus && invoiceOpen && !invoiceOpen.hidden) {
      invoiceStatus.hidden = false;
      invoiceStatus.textContent = msg;
    }
  }

  function guideText(cost, sell, unitKind, category, fitment) {
    const guide = suggestPrice(cost, category, fitment);
    const chosen = Number(sell);
    const sellPrice = Number.isFinite(chosen) ? Math.round(chosen * 100) / 100 : guide.sell;
    const incl = inclPrice(sellPrice);
    const per = unitKind === "litre" ? " per litre" : "";
    if (guide.flatIncl) {
      const which = guide.band.startsWith("European") ? "European $189" : "Japanese $149";
      return `Japanese cars $149 incl GST. European cars $189 incl GST, per axle. This line is ${which} (${money(guide.sell)} ex GST). This sell price is ${money(sellPrice)}${per} ex GST, ${money(incl)} incl.`;
    }
    if (!(guide.cost > 0)) {
      return unitKind === "litre"
        ? "Enter the drum cost and how many litres are in it. The sell price is per litre."
        : "Enter the supplier cost to see the suggested sell price.";
    }
    const rule =
      guide.markupMin === guide.markupMax
        ? `Markup ${guide.markupMin}%. Suggested sell ${money(guide.sell)}${per} ex GST (${money(guide.sellIncl)} incl).`
        : `Markup ${guide.markupMin}–${guide.markupMax}% (${guide.band}). Suggested sell ${money(guide.sellMin)}–${money(guide.sellMax)}${per} ex GST (${money(guide.sellMinIncl)}–${money(guide.sellMaxIncl)} incl).`;
    return `${rule} This sell price is ${money(sellPrice)}${per} ex GST, ${money(incl)} incl.`;
  }

  function receiveUnitKind() {
    if (!receiveForm) return "each";
    return categoryById(receiveForm.elements.category.value)?.unit || "each";
  }

  function roundMoney(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
  }

  /** Fluids are bought by the drum. The cost field is that drum price; stock cost is per litre. */
  function receiveShelfCost() {
    const cost = Number(receiveForm?.elements?.costPrice?.value) || 0;
    if (receiveUnitKind() !== "litre") return roundMoney(cost);
    const litres = Number(receiveForm.elements.qty.value) || 0;
    if (!(litres > 0)) return 0;
    return roundMoney(cost / litres);
  }

  function currentUnit() {
    const id = form?.elements?.category?.value || "";
    return categoryById(id)?.unit || "each";
  }

  function fillCategorySelect(select, selected) {
    if (!select) return;
    const groups = [
      ["Parts", categories.filter((row) => row.unit !== "litre")],
      ["Fluids (per litre)", categories.filter((row) => row.unit === "litre")],
    ];
    select.innerHTML =
      `<option value="">Choose</option>` +
      groups
        .map(
          ([label, rows]) =>
            `<optgroup label="${Admin.escapeAttr(label)}">${rows
              .map(
                (row) =>
                  `<option value="${Admin.escapeAttr(row.id)}"${row.id === selected ? " selected" : ""}>${Admin.escapeHtml(row.label)}</option>`
              )
              .join("")}</optgroup>`
        )
        .join("");
  }

  /** Tyre retail for the stock editor, or null when the line is not a tyre. */
  function editorTyre() {
    if (form?.elements?.category?.value !== "tyre") return null;
    const stockText = `${form.elements.name?.value || ""} ${form.elements.fitment?.value || ""}`;
    return editorSplitOpen()
      ? tyreRetail(form.elements.tyrePrice.value, form.elements.stewardshipFee.value, stockText)
      : tyreRetail(form.elements.costPrice.value, 0, stockText);
  }

  function editorSuggestedSell() {
    if (form?.elements?.category?.value === "tyre") return editorTyre()?.sell || 0;
    return suggestPrice(form.elements.costPrice.value, form.elements.category.value, form.elements.fitment.value).sell;
  }

  function receiveTyre() {
    if (receiveForm?.elements?.category?.value !== "tyre") return null;
    const stockText = `${receiveForm.elements.name?.value || ""} ${receiveForm.elements.fitment?.value || ""}`;
    return receiveSplitOpen()
      ? tyreRetail(receiveForm.elements.tyrePrice.value, receiveForm.elements.stewardshipFee.value, stockText)
      : tyreRetail(receiveShelfCost(), 0, stockText);
  }

  function receiveSuggestedSell() {
    if (receiveForm?.elements?.category?.value === "tyre") return receiveTyre()?.sell || 0;
    return suggestPrice(receiveShelfCost(), receiveForm.elements.category.value, receiveForm.elements.fitment.value).sell;
  }

  function renderGuide() {
    if (!guideEl || !form) return;
    const splitNote = editorSplitOpen()
      ? `Tyre ${money(form.elements.tyrePrice.value)} + stewardship ${money(form.elements.stewardshipFee.value)} = stock cost ${money(form.elements.costPrice.value)}. `
      : "";
    guideEl.textContent =
      splitNote +
      (form.elements.category.value === "tyre"
        ? tyreGuideText(editorTyre(), form.elements.sellPrice.value)
        : guideText(
            form.elements.costPrice.value,
            form.elements.sellPrice.value,
            currentUnit(),
            form.elements.category.value,
            form.elements.fitment.value
          ));
    const unit = currentUnit();
    const qtyLabel = form.querySelector("[data-qty-label]");
    const costLabel = form.querySelector("[data-cost-label]");
    if (qtyLabel) qtyLabel.textContent = unit === "litre" ? "Litres on hand" : "Qty on hand";
    if (costLabel) {
      costLabel.textContent = editorSplitOpen()
        ? "Stock cost ex GST"
        : unit === "litre"
          ? "Cost per litre ex GST"
          : "Cost ex GST";
    }
    const sellLabel = form.querySelector("[data-sell-label]");
    if (sellLabel) sellLabel.textContent = unit === "litre" ? "Sell per litre ex GST" : "Sell price ex GST";
    const qty = form.elements.qtyOnHand;
    if (qty) qty.step = unit === "litre" ? "0.1" : "1";
  }

  function renderReceiveGuide() {
    if (!receiveGuide || !receiveForm) return;
    const unit = receiveUnitKind();
    const shelfCost = unit === "litre" ? receiveShelfCost() : Number(receiveForm.elements.costPrice.value) || 0;
    let text =
      receiveForm.elements.category.value === "tyre"
        ? tyreGuideText(receiveTyre(), receiveForm.elements.sellPrice.value)
        : guideText(
            shelfCost,
            receiveForm.elements.sellPrice.value,
            unit,
            receiveForm.elements.category.value,
            receiveForm.elements.fitment.value
          );
    if (unit === "litre") {
      const litres = Number(receiveForm.elements.qty.value) || 0;
      const drum = Number(receiveForm.elements.costPrice.value) || 0;
      if (litres > 0 && drum > 0) {
        text = `${formatQty(litres, "litre")} at ${money(drum)} for the drum is ${money(shelfCost)} per litre. ${text}`;
      }
    }
    if (receiveSplitOpen()) {
      const tyre = Number(receiveForm.elements.tyrePrice.value) || 0;
      const fee = Number(receiveForm.elements.stewardshipFee.value) || 0;
      text = `Tyre ${money(tyre)} and stewardship ${money(fee)} stay separate. Stock cost is ${money(tyre + fee)}, the two added together. ${text}`;
    }
    receiveGuide.textContent = text;
    const qtyLabel = receiveForm.querySelector("[data-receive-qty-label]");
    const costLabel = receiveForm.querySelector("[data-receive-cost-label]");
    const sellLabel = receiveForm.querySelector("[data-receive-sell-label]");
    if (qtyLabel) qtyLabel.textContent = unit === "litre" ? "Litres" : "Qty";
    if (costLabel) {
      costLabel.textContent = receiveSplitOpen()
        ? "Stock cost ex GST"
        : unit === "litre"
          ? "Drum cost ex GST"
          : "Cost ex GST";
    }
    if (sellLabel) sellLabel.textContent = unit === "litre" ? "Sell per litre ex GST" : "Sell ex GST";
  }

  async function loadMeta() {
    const meta = await Admin.api("/api/inventory/meta");
    categories = Array.isArray(meta.categories) ? meta.categories : [];
    tyrePricing = meta.tyrePricing || null;
    fillCategorySelect(form?.elements?.category, form?.elements?.category?.value || "");
    fillCategorySelect(receiveForm?.elements?.category, receiveForm?.elements?.category?.value || "");
    renderCategoryChips();
  }

  async function loadSuppliers() {
    const names = await Admin.api("/api/inventory/suppliers");
    const list = document.getElementById("stock-suppliers");
    if (!list || !Array.isArray(names)) return;
    list.innerHTML = names
      .map((name) => `<option value="${Admin.escapeAttr(name)}"></option>`)
      .join("");
  }

  function renderCategoryChips() {
    if (!catsEl) return;
    catsEl.innerHTML = categories
      .map(
        (row) =>
          `<button type="button" class="ghost${row.id === categoryFilter ? " is-active" : ""}" data-cat="${Admin.escapeAttr(row.id)}">${Admin.escapeHtml(row.label)}</button>`
      )
      .join("");
    catsEl.querySelectorAll("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.cat || "";
        categoryFilter = categoryFilter === next ? "" : next;
        renderCategoryChips();
        renderList();
      });
    });
  }

  function visibleItems() {
    const q = String(searchEl?.value || "").trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter && item.category !== categoryFilter) return false;
      if (!q) return true;
      const hay = [item.name, item.partNumber, item.brand, item.supplier, item.fitment, item.notes, item.categoryLabel]
        .join(" ")
        .toLowerCase();
      return q.split(/\s+/).every((term) => hay.includes(term));
    });
  }

  function renderList() {
    if (!listEl) return;
    const q = String(searchEl?.value || "").trim();
    if (!q && !categoryFilter) {
      listEl.innerHTML = `<p class="muted">Search for a part, or choose a category.</p>`;
      return;
    }
    const rows = visibleItems();
    if (!rows.length) {
      listEl.innerHTML = items.length
        ? `<p class="muted">No matching stock.</p>`
        : `<p class="muted">No stock yet. Add a part, or open a supplier invoice and choose Add to stock.</p>`;
      return;
    }
    listEl.innerHTML = `<div class="line-table-wrap"><table class="line-table stock-table">
      <thead>
        <tr>
          <th>Category</th>
          <th>Part</th>
          <th>Supplier</th>
          <th>On hand</th>
          <th>Cost</th>
          <th>Sell ex GST</th>
          <th>Markup</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map((item) => {
            const unit = item.unit === "litre" ? " / L" : "";
            const fit = [item.partNumber, item.fitment].filter(Boolean).join(" · ");
            return `<tr data-id="${Admin.escapeAttr(item.id)}">
              <td>${Admin.escapeHtml(item.categoryLabel || "")}</td>
              <td><strong>${Admin.escapeHtml(item.name)}</strong>${fit ? `<div class="muted small">${Admin.escapeHtml(fit)}</div>` : ""}</td>
              <td>${Admin.escapeHtml(item.supplier || "—")}</td>
              <td>${Admin.escapeHtml(formatQty(item.qtyOnHand, item.unit))}</td>
              <td>${costCell(item, unit)}</td>
              <td><strong>${money(item.sellPrice)}${unit}</strong><div class="muted small">${money(inclPrice(item.sellPrice))} incl</div>${item.websiteTyre?.fitted ? `<div class="muted small">Website ${money(item.websiteTyre.fitted)} fitted</div>` : ""}</td>
              <td>${formatMarkup(item.costPrice, item.sellPrice)}</td>
              <td class="supplier-line-actions">
                <button type="button" class="ghost" data-history="${Admin.escapeAttr(item.id)}">History</button>
                <button type="button" class="ghost" data-edit="${Admin.escapeAttr(item.id)}">Edit</button>
              </td>
            </tr>`;
          })
          .join("")}
      </tbody>
    </table></div>`;
    listEl.querySelectorAll("[data-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openEditor(btn.dataset.edit));
    });
    listEl.querySelectorAll("[data-history]").forEach((btn) => {
      btn.addEventListener("click", () => openHistory(btn.dataset.history));
    });
  }

  const historyDialog = document.getElementById("stock-history-dialog");

  function closeHistory() {
    if (historyDialog) historyDialog.hidden = true;
  }

  function historySourceHtml(row) {
    if (row.jobNumber) {
      const bits = [];
      bits.push(
        row.jobId
          ? `<button type="button" class="link-button" data-open-job="${Admin.escapeAttr(row.jobId)}">${Admin.escapeHtml(row.jobNumber)}</button>`
          : `${Admin.escapeHtml(row.jobNumber)}${row.jobMissing ? ' <span class="muted small">(job deleted)</span>' : ""}`
      );
      if (row.recordedJobNumber && row.recordedJobNumber.toUpperCase() !== String(row.jobNumber).toUpperCase()) {
        bits[0] += ` <span class="muted small">(was ${Admin.escapeHtml(row.recordedJobNumber)})</span>`;
      }
      if (row.registration) bits.push(Admin.escapeHtml(row.registration));
      if (row.customerName) bits.push(Admin.escapeHtml(row.customerName));
      if (row.invoiceId) {
        bits.push(
          `<button type="button" class="link-button" data-open-invoice="${Admin.escapeAttr(row.invoiceId)}">Invoice ${Admin.escapeHtml(row.invoiceNumber || "")}</button>${
            row.invoiceStatus === "void" ? ' <span class="muted small">(void)</span>' : ""
          }`
        );
      }
      const reason = row.note.replace(/^Job\s+JC-\d{4}-\d+\s*/i, "").trim();
      return `${bits.join(" · ")}${reason ? `<div class="muted small">${Admin.escapeHtml(reason)}</div>` : ""}`;
    }
    if (row.invoiceNo || row.supplierInvoiceId) {
      const label = [row.supplier, row.invoiceNo ? `invoice ${row.invoiceNo}` : ""].filter(Boolean).join(" ");
      return row.supplierInvoiceId
        ? `<button type="button" class="link-button" data-open-supplier="${Admin.escapeAttr(row.supplierInvoiceId)}">${Admin.escapeHtml(label || "Parts invoice")}</button>`
        : Admin.escapeHtml(label);
    }
    return Admin.escapeHtml(row.note || "—");
  }

  async function openHistory(id) {
    if (!historyDialog) return;
    const titleEl = document.getElementById("stock-history-title");
    const bodyEl = document.getElementById("stock-history-body");
    historyDialog.hidden = false;
    if (bodyEl) bodyEl.innerHTML = `<p class="muted">Loading…</p>`;
    try {
      const data = await Admin.api(`/api/inventory/${encodeURIComponent(id)}/history`);
      const item = data.item || {};
      if (titleEl) {
        titleEl.textContent = [item.name, item.partNumber].filter(Boolean).join(" · ") || "Stock history";
      }
      const rows = data.movements || [];
      const warnedJobs = new Set();
      const mismatchWarning = (row) => {
        if (!row.jobNumber || warnedJobs.has(row.jobNumber)) return "";
        warnedJobs.add(row.jobNumber);
        const expected = row.jobMissing
          ? 0
          : row.invoiceUsesQty != null
            ? row.invoiceUsesQty
            : row.jobUsesQty;
        if (Math.abs((row.jobTakenQty || 0) - expected) < 0.001) return "";
        const taken = formatQty(row.jobTakenQty || 0, item.unit);
        const want = formatQty(expected, item.unit);
        const where = row.jobMissing ? "job deleted" : row.invoiceUsesQty != null ? "invoice has" : "job card has";
        return `Stock taken ${taken} · ${where}${row.jobMissing ? " — should be 0" : ` ${want}`}. Check this job.`;
      };
      if (!bodyEl) return;
      bodyEl.innerHTML = rows.length
        ? `<p class="muted small">On hand now: <strong>${Admin.escapeHtml(formatQty(item.qtyOnHand, item.unit))}</strong>. Newest first.</p>
          <div class="line-table-wrap"><table class="line-table stock-history-table">
            <thead><tr><th>Date</th><th>Change</th><th>After</th><th>Where</th></tr></thead>
            <tbody>${rows
              .map((row) => {
                const warning = mismatchWarning(row);
                const delta = `${row.qtyDelta > 0 ? "+" : ""}${row.qtyDelta}`;
                return `<tr class="${warning ? "stock-history-repeat" : ""}">
                  <td>${Admin.escapeHtml(Admin.formatDateShort(row.createdAt) || "—")}</td>
                  <td class="${row.qtyDelta < 0 ? "stock-out" : "stock-in"}"><strong>${Admin.escapeHtml(delta)}</strong></td>
                  <td>${Admin.escapeHtml(String(row.qtyAfter))}</td>
                  <td>${historySourceHtml(row)}${
                    warning ? `<div class="small stock-history-warn">${Admin.escapeHtml(warning)}</div>` : ""
                  }</td>
                </tr>`;
              })
              .join("")}</tbody>
          </table></div>`
        : `<p class="muted">No stock movements recorded for this part yet.</p>`;
      bodyEl.querySelectorAll("[data-open-job]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          closeHistory();
          Admin.setSection("jobs");
          await window.DeaneJobs?.openJob?.(btn.dataset.openJob);
        });
      });
      bodyEl.querySelectorAll("[data-open-invoice]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          closeHistory();
          Admin.setSection("invoices");
          await window.DeaneBilling?.openDoc?.(btn.dataset.openInvoice);
        });
      });
      bodyEl.querySelectorAll("[data-open-supplier]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          closeHistory();
          Admin.setSection("supplier_invoices");
          await window.DeaneSupplierInvoices?.openInvoice?.(btn.dataset.openSupplier);
        });
      });
    } catch (err) {
      if (bodyEl) bodyEl.innerHTML = `<p class="error">${Admin.escapeHtml(err.message)}</p>`;
    }
  }

  document.getElementById("stock-history-close")?.addEventListener("click", closeHistory);
  historyDialog?.addEventListener("click", (event) => {
    if (event.target === historyDialog) closeHistory();
  });

  function openEditor(id) {
    const item = id ? items.find((row) => row.id === id) : null;
    editingId = item?.id || "";
    sellTouched = Boolean(item);
    if (!form) return;
    form.hidden = false;
    form.elements.name.value = item?.name || "";
    form.elements.partNumber.value = item?.partNumber || "";
    form.elements.brand.value = item?.brand || "";
    form.elements.supplier.value = item?.supplier || "";
    form.elements.fitment.value = item?.fitment || "";
    form.elements.qtyOnHand.value = item ? String(item.qtyOnHand) : "0";
    form.elements.costPrice.value = item ? String(item.costPrice) : "";
    form.elements.sellPrice.value = item ? String(item.sellPrice) : "";
    form.elements.notes.value = item?.notes || "";
    setEditorSplit(item);
    fillCategorySelect(form.elements.category, item?.category || "");
    const title = document.getElementById("stock-form-legend");
    if (title) title.textContent = item ? "Edit stock" : "Add part";
    const del = document.getElementById("btn-stock-delete");
    if (del) del.hidden = !item;
    renderGuide();
    form.elements.name.focus();
  }

  function closeEditor() {
    editingId = "";
    if (form) form.hidden = true;
  }

  async function refresh() {
    items = await Admin.api(
      `/api/inventory${categoryFilter ? `?category=${encodeURIComponent(categoryFilter)}` : ""}`
    );
    if (searchEl?.value.trim()) {
      items = await Admin.api("/api/inventory");
    }
    renderList();
  }

  async function show() {
    try {
      if (!categories.length) await loadMeta();
      await loadSuppliers();
      items = await Admin.api("/api/inventory");
      renderList();
    } catch (err) {
      flash(err.message);
    }
  }

  function renderPicks(results, rows, onPick) {
    if (!results) return;
    if (!rows.length) {
      results.hidden = false;
      results.innerHTML = `<p class="muted small stock-result-empty">No matching stock.</p>`;
      return;
    }
    results.hidden = false;
    results.innerHTML = rows
      .slice(0, 8)
      .map((item, index) => {
        const price = item.price || suggestPrice(item.costPrice, item.category, item.fitment);
        const unit = item.unit === "litre" ? " / L" : "";
        const meta = [item.partNumber, item.fitment, item.supplier, formatQty(item.qtyOnHand, item.unit) + " on hand"]
          .filter(Boolean)
          .join(" · ");
        const websiteFitted = results.id === "billing-stock-results" ? Number(item.websiteTyre?.fitted) || 0 : 0;
        const sellHtml = websiteFitted
          ? `<strong>${money(websiteFitted)}</strong><span class="muted small">fitted, same as website</span>`
          : `<strong>${money(item.sellPrice)}${unit}</strong><span class="muted small">${price.flatIncl ? `${money(inclPrice(item.sellPrice))} incl` : price.markupMin === price.markupMax ? `${price.markupMin}% markup` : `suggested ${money(price.sellMin)}–${money(price.sellMax)} ex GST`}</span>`;
        return `<button type="button" class="stock-result" data-pick="${index}">
          <span><strong>${Admin.escapeHtml(item.name)}</strong><span class="muted small">${Admin.escapeHtml(meta)}</span></span>
          <span class="stock-sell">${sellHtml}</span>
        </button>`;
      })
      .join("");
    results.querySelectorAll("[data-pick]").forEach((btn) => {
      btn.addEventListener("mousedown", (event) => {
        event.preventDefault();
        const item = rows[Number(btn.dataset.pick)];
        if (!item) return;
        onPick(item);
        results.hidden = true;
        results.innerHTML = "";
      });
    });
  }

  const searchTimers = new WeakMap();

  function bindStockSearch(input, results, onPick) {
    if (!input || !results || input.dataset.stockBound) return;
    input.dataset.stockBound = "1";
    const run = async () => {
      const q = input.value.trim();
      if (q.length < 2) {
        results.hidden = true;
        results.innerHTML = "";
        return;
      }
      try {
        const rows = await Admin.api(`/api/inventory?q=${encodeURIComponent(q)}`);
        renderPicks(results, rows, (item) => {
          input.value = "";
          onPick(item);
        });
      } catch (err) {
        results.hidden = false;
        results.innerHTML = `<p class="muted small stock-result-empty">${Admin.escapeHtml(err.message)}</p>`;
      }
    };
    input.addEventListener("input", () => {
      clearTimeout(searchTimers.get(input));
      searchTimers.set(input, setTimeout(run, 180));
    });
  }

  function receiveMatchInput() {
    if (!receiveForm) return {};
    return {
      category: receiveForm.elements.category.value,
      name: receiveForm.elements.name.value,
      partNumber: receiveForm.elements.partNumber.value,
      supplier: receiveForm.elements.supplier.value,
      rawLineText: receiveRawLine,
    };
  }

  function applySavedSell() {
    if (!receiveForm || receiveSellTouched) return;
    const match = findStockMatch(receiveMatchInput());
    const saved = Number(match?.sellPrice);
    // Tyres always follow the website formula, so a new cost moves the retail with it.
    if (match && saved > 0 && receiveForm.elements.category.value !== "tyre") {
      receiveForm.elements.sellPrice.value = saved.toFixed(2);
      receiveKeptSell = true;
      return;
    }
    receiveKeptSell = false;
    const sell = receiveSuggestedSell();
    receiveForm.elements.sellPrice.value = sell ? sell.toFixed(2) : "";
  }

  function costsDiffer(match) {
    if (!match || !receiveForm) return false;
    const saved = Math.round((Number(match.costPrice) || 0) * 100);
    const next = Math.round(receiveShelfCost() * 100);
    return saved !== next;
  }

  function receiveSummary(prefill) {
    const summary = document.getElementById("stock-receive-summary");
    if (!summary || !receiveForm) return;
    if (prefill && Object.prototype.hasOwnProperty.call(prefill, "already")) {
      receiveLineAlready = Boolean(prefill.already);
    }
    const match = findStockMatch(receiveMatchInput());
    const changed = Boolean(match) && receiveKeptSell && costsDiffer(match) && !receiveLineAlready;
    summary.classList.toggle("is-cost-changed", changed);
    receiveForm.elements.costPrice.classList.toggle("is-cost-changed", changed);
    if (receiveLineAlready) {
      summary.textContent = "This invoice line is already in stock. Adding it again will not increase the quantity.";
      return;
    }
    if (match && match.category === "battery" && nameKey(match.name) !== nameKey(receiveForm.elements.name.value)) {
      const invoiceName = String(receiveForm.elements.name.value || "").trim();
      const costNote = changed
        ? ` Cost changes from ${money(match.costPrice)} to ${money(receiveShelfCost())}.`
        : "";
      summary.textContent = `Same part already in stock: ${match.name}. Quantity is added to that line. The invoice calls it “${invoiceName}”.${costNote}`;
      return;
    }
    if (changed) {
      const sell = money(Number(receiveForm.elements.sellPrice.value) || 0);
      const from = money(match.costPrice);
      const to = money(receiveShelfCost());
      const per = receiveUnitKind() === "litre" ? " per litre" : "";
      summary.textContent = receiveSellTouched
        ? `Cost changed from ${from} to ${to}${per}. Sell price is now ${sell}${per}.`
        : `Cost changed from ${from} to ${to}${per}. Sell price stays at the last retail price, ${sell}${per}. Check it before saving.`;
      return;
    }
    const bits = [prefill?.supplier, prefill?.invoiceNo ? `Invoice ${prefill.invoiceNo}` : ""].filter(Boolean);
    const lead = bits.length ? `${bits.join(" · ")}. ` : "";
    const split = receiveSplitOpen()
      ? `Tyre price and stewardship are stored separately. Stock cost is the two added together. `
      : "";
    const shelf =
      receiveUnitKind() === "litre"
        ? `${lead}Bought by the drum, sold by the litre. Qty is the litres in the drum. Cost is the price of the whole drum.`
        : `${lead}${split}Qty is what goes on the shelf. If this line is a whole box, type how many pieces are in the box.`;
    summary.textContent = receiveKeptSell
      ? `${shelf} Sell price is the last retail price, ${money(Number(receiveForm.elements.sellPrice.value) || 0)}.`
      : shelf;
  }

  async function openReceive(prefill = {}) {
    if (!receiveDialog || !receiveForm) return;
    if (!categories.length) {
      try {
        await loadMeta();
      } catch (err) {
        alert(err.message);
        return;
      }
    }
    try {
      items = await Admin.api("/api/inventory");
      if (!Array.isArray(items)) items = [];
    } catch {
      if (!Array.isArray(items)) items = [];
    }
    receiveSellTouched = false;
    receiveKeptSell = false;
    receiveRawLine = String(prefill.rawLineText || "");
    const name = String(prefill.name || "").trim();
    const guessed = prefill.category || guessCategory(`${name} ${prefill.partNumber || ""}`);
    fillCategorySelect(receiveForm.elements.category, guessed);
    receiveForm.elements.name.value = name;
    receiveForm.elements.partNumber.value = prefill.partNumber || "";
    receiveForm.elements.supplier.value = prefill.supplier || "";
    receiveForm.elements.fitment.value = prefill.fitment || "";
    receiveForm.elements.qty.value = prefill.qty != null ? String(prefill.qty) : "1";
    const packLitres = oilDrumLitres(`${name} ${prefill.partNumber || ""} ${prefill.rawLineText || ""}`);
    const typedQty = Number(receiveForm.elements.qty.value) || 0;
    if (packLitres && typedQty > 0 && typedQty <= 10) {
      receiveForm.elements.qty.value = String(Math.round(typedQty * packLitres * 1000) / 1000);
    }
    receiveForm.elements.costPrice.value = prefill.costPrice != null ? String(prefill.costPrice) : "";
    setReceiveSplit(prefill.tyrePrice, prefill.stewardshipFee);
    receiveForm.elements.candidateId.value = prefill.candidateId || "";
    receiveForm.elements.stewardshipCandidateId.value = prefill.stewardshipCandidateId || "";
    receiveForm.elements.supplierInvoiceId.value = prefill.supplierInvoiceId || "";
    receiveForm.elements.invoiceNo.value = prefill.invoiceNo || "";
    const matched = findStockMatch(receiveMatchInput());
    if (matched) {
      if (!partKey(receiveForm.elements.partNumber.value) && matched.partNumber) {
        receiveForm.elements.partNumber.value = matched.partNumber;
      }
      if (receiveForm.elements.category.value !== matched.category) {
        fillCategorySelect(receiveForm.elements.category, matched.category);
      }
    }
    applySavedSell();
    receiveSummary(prefill);
    receiveDialog.hidden = false;
    renderReceiveGuide();
    if (!guessed) receiveForm.elements.category.focus();
  }

  function closeReceive() {
    if (receiveForm) {
      setReceiveSplit(0, 0);
      if (receiveForm.elements.stewardshipCandidateId) receiveForm.elements.stewardshipCandidateId.value = "";
    }
    if (receiveDialog) receiveDialog.hidden = true;
  }

  form?.elements?.category?.addEventListener("change", () => {
    const isTyre = form.elements.category.value === "tyre";
    if (isTyre && !editorSplitOpen()) {
      const typed = Number(form.elements.tyrePrice.value) || Number(form.elements.costPrice.value) || 0;
      setEditorSplit(null, { category: "tyre", tyrePrice: typed, fee: TYRE_STEWARDSHIP_EX_GST });
    } else if (!isTyre && editorSplitOpen()) {
      const tyreOnly = Number(form.elements.tyrePrice.value) || 0;
      setEditorSplit(null);
      if (tyreOnly) form.elements.costPrice.value = roundMoney(tyreOnly).toFixed(2);
    }
    if (!sellTouched) {
      const sell = editorSuggestedSell();
      form.elements.sellPrice.value = sell ? sell.toFixed(2) : "";
    }
    renderGuide();
  });
  form?.elements?.costPrice?.addEventListener("input", () => {
    const sell = editorSuggestedSell();
    if (!sellTouched) form.elements.sellPrice.value = sell ? sell.toFixed(2) : "";
    renderGuide();
  });
  form?.elements?.fitment?.addEventListener("input", () => {
    if (form.elements.category.value === "brake_pad" && !sellTouched) {
      const sell = editorSuggestedSell();
      form.elements.sellPrice.value = sell ? sell.toFixed(2) : "";
    }
    renderGuide();
  });
  ["tyrePrice", "stewardshipFee"].forEach((field) => {
    form?.elements?.[field]?.addEventListener("input", () => {
      syncEditorSplit();
      const sell = editorSuggestedSell();
      if (!sellTouched) form.elements.sellPrice.value = sell ? sell.toFixed(2) : "";
      renderGuide();
    });
  });
  form?.elements?.sellPrice?.addEventListener("input", () => {
    sellTouched = true;
    renderGuide();
  });

  document.getElementById("btn-stock-add")?.addEventListener("click", () => openEditor(""));
  document.getElementById("btn-stock-cancel")?.addEventListener("click", closeEditor);
  document.getElementById("btn-stock-delete")?.addEventListener("click", async () => {
    if (!editingId) return;
    const item = items.find((row) => row.id === editingId);
    if (!confirm(`Delete ${item?.name || "this part"} from stock?`)) return;
    try {
      await Admin.api(`/api/inventory/${editingId}`, { method: "DELETE" });
      closeEditor();
      await show();
      flash("Deleted from stock.");
    } catch (err) {
      alert(err.message);
    }
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const split = editorSplitOpen();
    const tyrePrice = split ? Number(form.elements.tyrePrice.value) || 0 : 0;
    const stewardshipFee = split ? Number(form.elements.stewardshipFee.value) || 0 : 0;
    const body = {
      category: form.elements.category.value,
      name: form.elements.name.value.trim(),
      partNumber: form.elements.partNumber.value.trim(),
      brand: form.elements.brand.value.trim(),
      supplier: form.elements.supplier.value.trim(),
      fitment: form.elements.fitment.value.trim(),
      qtyOnHand: Number(form.elements.qtyOnHand.value) || 0,
      tyrePrice,
      stewardshipFee,
      costPrice: split ? roundMoney(tyrePrice + stewardshipFee) : Number(form.elements.costPrice.value) || 0,
      sellPrice: Number(form.elements.sellPrice.value) || 0,
      notes: form.elements.notes.value.trim(),
    };
    if (!body.category) {
      alert("Choose a category.");
      return;
    }
    if (!body.name) {
      alert("Enter a part name.");
      return;
    }
    try {
      if (editingId) {
        await Admin.api(`/api/inventory/${editingId}`, {
          method: "PUT",
          body: JSON.stringify(body),
        });
      } else {
        await Admin.api("/api/inventory", { method: "POST", body: JSON.stringify(body) });
      }
      closeEditor();
      categoryFilter = body.category;
      renderCategoryChips();
      await show();
      flash("Stock saved.");
    } catch (err) {
      alert(err.message);
    }
  });

  searchEl?.addEventListener("input", renderList);

  receiveForm?.elements?.category?.addEventListener("change", () => {
    applySavedSell();
    receiveSummary({
      supplier: receiveForm.elements.supplier.value,
      invoiceNo: receiveForm.elements.invoiceNo.value,
    });
    renderReceiveGuide();
  });
  ["name", "partNumber", "supplier"].forEach((field) => {
    receiveForm?.elements?.[field]?.addEventListener("input", () => {
      applySavedSell();
      receiveSummary({
        supplier: receiveForm.elements.supplier.value,
        invoiceNo: receiveForm.elements.invoiceNo.value,
      });
      renderReceiveGuide();
    });
  });
  function refreshReceivePrice() {
    if (!receiveForm) return;
    if (!receiveSellTouched && !receiveKeptSell) {
      const sell = receiveSuggestedSell();
      receiveForm.elements.sellPrice.value = sell ? sell.toFixed(2) : "";
    }
    renderReceiveGuide();
    receiveSummary({
      supplier: receiveForm.elements.supplier.value,
      invoiceNo: receiveForm.elements.invoiceNo.value,
    });
  }

  receiveForm?.elements?.fitment?.addEventListener("input", refreshReceivePrice);
  receiveForm?.elements?.qty?.addEventListener("input", refreshReceivePrice);
  receiveForm?.elements?.costPrice?.addEventListener("input", refreshReceivePrice);
  ["tyrePrice", "stewardshipFee"].forEach((field) => {
    receiveForm?.elements?.[field]?.addEventListener("input", () => {
      syncReceiveSplit();
      refreshReceivePrice();
    });
  });
  receiveForm?.elements?.sellPrice?.addEventListener("input", () => {
    receiveSellTouched = true;
    renderReceiveGuide();
    receiveSummary({
      supplier: receiveForm.elements.supplier.value,
      invoiceNo: receiveForm.elements.invoiceNo.value,
    });
  });
  document.getElementById("btn-stock-receive-cancel")?.addEventListener("click", closeReceive);
  receiveDialog?.addEventListener("click", (event) => {
    if (event.target === receiveDialog) closeReceive();
  });
  receiveForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fee = receiveSplitOpen() ? roundMoney(receiveForm.elements.stewardshipFee.value) : 0;
    const tyrePrice = receiveSplitOpen() ? roundMoney(receiveForm.elements.tyrePrice.value) : 0;
    const body = {
      category: receiveForm.elements.category.value,
      name: receiveForm.elements.name.value.trim(),
      partNumber: receiveForm.elements.partNumber.value.trim(),
      supplier: receiveForm.elements.supplier.value.trim(),
      fitment: receiveForm.elements.fitment.value.trim(),
      qty: Number(receiveForm.elements.qty.value) || 0,
      tyrePrice,
      stewardshipFee: fee,
      costPrice: receiveShelfCost(),
      sellPrice: Number(receiveForm.elements.sellPrice.value) || 0,
      candidateId: receiveForm.elements.candidateId.value,
      stewardshipCandidateId: receiveForm.elements.stewardshipCandidateId.value,
      supplierInvoiceId: receiveForm.elements.supplierInvoiceId.value,
      invoiceNo: receiveForm.elements.invoiceNo.value,
      rawLineText: receiveRawLine,
      note: receiveForm.elements.invoiceNo.value
        ? `Invoice ${receiveForm.elements.invoiceNo.value}`
        : "Received",
    };
    if (!body.category) {
      alert("Choose a category. Handwritten lines need a category before they go into stock.");
      return;
    }
    if (receiveLineAlready) {
      closeReceive();
      flash("This part from this invoice is already in stock.");
      return;
    }
    const match = findStockMatch(receiveMatchInput());
    if (!receiveLineAlready && match && receiveKeptSell && costsDiffer(match) && !receiveSellTouched) {
      const keep = confirm(
        `Cost changed from ${money(match.costPrice)} to ${money(body.costPrice)}${receiveUnitKind() === "litre" ? " per litre" : ""}. Keep the last retail price ${money(body.sellPrice)}?`
      );
      if (!keep) return;
    }
    try {
      const result = await Admin.api("/api/inventory/receive", {
        method: "POST",
        body: JSON.stringify(body),
      });
      closeReceive();
      if (!document.getElementById("stock-section")?.hidden) await show();
      if (body.candidateId) window.DeaneSupplierInvoices?.markLineStocked?.(body.candidateId);
      flash(
        result.settled
          ? `${result.item?.name || "That oil"} was already on the shelf. The invoice cost is saved and the litres stay as they are.`
          : result.already
          ? "That invoice line is already in stock."
          : result.created
            ? fee > 0
              ? `${result.item?.name || "Tyre"} added to stock. Tyre ${money(tyrePrice)} + stewardship ${money(fee)} = ${money(result.item?.costPrice)} cost.`
              : `${result.item?.name || "Part"} added as a new stock line at ${money(result.item?.sellPrice)}${result.item?.unit === "litre" ? " per litre" : ""} ex GST.`
            : `${result.item?.name || "That part"} is already in stock. Quantity was added to that line.`
      );
    } catch (err) {
      alert(err.message);
    }
  });

  bindStockSearch(
    document.getElementById("job-stock-search"),
    document.getElementById("job-stock-results"),
    (item) => window.DeaneJobs?.addPartFromStock?.(item)
  );
  bindStockSearch(
    document.getElementById("billing-stock-search"),
    document.getElementById("billing-stock-results"),
    (item) => window.DeaneBilling?.addLineFromStock?.(item)
  );

  window.DeaneInventory = {
    suggestPrice,
    show,
    openReceive,
    bindStockSearch,
  };
})();

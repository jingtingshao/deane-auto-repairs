(function () {
var Admin = window.DeaneAdmin;

const billingListView = document.getElementById("billing-list-view");
const billingEditView = document.getElementById("billing-edit-view");
const billingList = document.getElementById("billing-list");
const billingForm = document.getElementById("billing-form");
const billingLinesEl = document.getElementById("billing-lines");
const billingTotalsEl = document.getElementById("billing-totals");
const invoicePresetsEl = document.getElementById("invoice-presets");
const quotePresetsEl = document.getElementById("quote-presets");
const quickAddsEl = document.getElementById("quick-adds");

let catalogMeta = null;
let currentBill = null;
let lineRows = [];
let paymentRows = [];
let billingDocs = [];
let customerDirectory = [];
let customerDirectoryLoadedAt = 0;
let customerDirectoryInflight = null;
const CUSTOMER_DIR_TTL_MS = 60 * 1000;
let fillingBillForm = false;
let listKind = "quote";
let listFilter = "all";
let listMonth = "";
let partyFilter = { customerId: "", customerName: "", customerEmail: "" };
const billingSearch = document.getElementById("billing-search");
const billingFilterEl = document.getElementById("billing-filter");
const quotePresetPanel = document.getElementById("quote-preset-panel");
const invoicePresetPanel = document.getElementById("invoice-preset-panel");
const billingCustomerSelect = document.getElementById("billing-customer-id");
const billingVehicleSelect = document.getElementById("billing-vehicle-id");
const billingPaymentsEl = document.getElementById("billing-payments");

function money(n) {
  return new Intl.NumberFormat("en-NZ", {
    style: "currency",
    currency: "NZD",
  }).format(Number(n) || 0);
}

function toCents(n) {
  const value = Number(n);
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100 + Number.EPSILON);
}

function fromCents(cents) {
  return Math.round(Number(cents) || 0) / 100;
}

function round2(n) {
  return fromCents(toCents(n));
}

function capitalizeLineDescription(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const lower = text.toLocaleLowerCase("en-NZ");
  return lower.charAt(0).toLocaleUpperCase("en-NZ") + lower.slice(1);
}

const LABOUR_DEFAULT_EXCL = 100;
const labourDefaultedIds = new Set();
const TYRE_STEWARDSHIP_EXCL = 6.65;
const TYRE_FITTING_DESC = "Tyre fitting and balance";
const tyreFeeLineIds = new Map();
const tyreFitLineIds = new Map();

function isPlainLabourDescription(value) {
  return /^labou?r$/i.test(String(value || "").trim());
}

/** A line written as Labor or Labour starts at $100 ex GST, until a price is typed. */
function applyLabourDefault(line, row) {
  const price = Number(line.unitPriceIncl) || 0;
  const incl = Number(line.gstInclUnit) || 0;
  if (isPlainLabourDescription(line.description)) {
    if (price === 0 && incl === 0) {
      line.unitPriceIncl = LABOUR_DEFAULT_EXCL;
      line.gstInclUnit = 0;
      labourDefaultedIds.add(line.id);
      const exclInput = row.querySelector('[data-field="unitPriceIncl"]');
      if (exclInput) exclInput.value = String(LABOUR_DEFAULT_EXCL);
    }
    return;
  }
  if (labourDefaultedIds.has(line.id) && price === LABOUR_DEFAULT_EXCL && incl === 0) {
    line.unitPriceIncl = 0;
    labourDefaultedIds.delete(line.id);
    const exclInput = row.querySelector('[data-field="unitPriceIncl"]');
    if (exclInput) exclInput.value = "0";
  }
}

function newLine(partial = {}) {
  return {
    id: partial.id || crypto.randomUUID(),
    description: partial.description || "",
    qty: partial.qty != null ? partial.qty : 1,
    unitPriceIncl: partial.unitPriceIncl != null ? partial.unitPriceIncl : 0,
    gstInclUnit: round2(Math.max(0, Number(partial.gstInclUnit) || 0)),
    stockItemId: String(partial.stockItemId || "").trim(),
  };
}

function canEditLines(doc) {
  if (!doc || doc.status === "void") return false;
  if (doc.kind === "quote") return doc.status === "draft" || doc.status === "sent";
  return true;
}

function canEditCustomer(doc) {
  if (!doc || doc.status === "void") return false;
  if (doc.kind === "quote") return true;
  return canEditLines(doc);
}

function setBillingFieldsEditable(editable) {
  ["notes", "validUntil", "issuedAt"].forEach((name) => {
    const el = billingInput(name);
    if (!el) return;
    el.readOnly = !editable;
    el.disabled = false;
  });
  if (billingCustomerSelect) billingCustomerSelect.disabled = !editable;
  if (billingVehicleSelect) billingVehicleSelect.disabled = !editable;
  const vehicleInput = billingInput("vehicle");
  if (vehicleInput) vehicleInput.readOnly = !editable;
  const plateFind = document.getElementById("billing-plate-find");
  if (plateFind) plateFind.disabled = !editable;
  setDiscountFieldsEditable(editable);
}

function setDiscountFieldsEditable(editable) {
  const amount = document.getElementById("billing-discount-incl");
  const note = document.getElementById("billing-discount-note");
  if (amount) {
    amount.readOnly = !editable;
    amount.disabled = false;
  }
  if (note) {
    note.readOnly = !editable;
    note.disabled = false;
  }
}

function kindLabel(kind) {
  return kind === "invoice" ? "Invoice" : "Quote";
}

async function loadCatalog() {
  if (catalogMeta) return catalogMeta;
  catalogMeta = await Admin.api("/api/billing/catalog");
  renderPresetButtons();
  return catalogMeta;
}

const FIXED_WEBSITE_INVOICE_PRESETS = new Set([
  "wof",
  "basic",
  "standard",
  "premium",
  "diesel",
  "european",
  "ppi",
  "custom_invoice",
]);

function renderPresetButtons() {
  const presets = catalogMeta?.presets || [];
  invoicePresetsEl.innerHTML = presets
    .filter((p) => p.kind === "invoice" && FIXED_WEBSITE_INVOICE_PRESETS.has(p.id))
    .map(
      (p) =>
        `<button type="button" data-preset="${Admin.escapeAttr(p.id)}">${Admin.escapeHtml(p.label)}</button>`
    )
    .join("");
  quotePresetsEl.innerHTML = presets
    .filter((p) => p.kind === "quote")
    .map(
      (p) =>
        `<button type="button" class="primary" data-preset="${Admin.escapeAttr(p.id)}">${Admin.escapeHtml(p.label)}</button>`
    )
    .join("");

  invoicePresetsEl.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => createDoc(btn.dataset.preset));
  });
  quotePresetsEl.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => createDoc(btn.dataset.preset));
  });
}

async function createDoc(presetId, extras = {}) {
  serviceStockDismissed = false;
  try {
    await loadCatalog();
    const preset = (catalogMeta?.presets || []).find((p) => p.id === presetId);
    if (!preset) throw new Error("Choose a package or custom quote.");
    const workNotes = String(extras.notes || "").trim();
    const seedDescription = String(extras.lineDescription || workNotes || "").trim();
    const lines = (preset.lines || []).map((line, index) =>
      newLine(
        index === 0 && seedDescription
          ? { ...line, description: seedDescription, unitPriceIncl: Number(line.unitPriceIncl) || 0 }
          : line
      )
    );
    if (!lines.length) lines.push(newLine({ description: seedDescription, qty: 1, unitPriceIncl: 0 }));
    const totals = computeTotals(lines);
    const draft = {
      id: "",
      unsaved: true,
      kind: preset.kind,
      number: "Not saved yet",
      status: "draft",
      preset: preset.id,
      customerId: String(extras.customerId || "").trim(),
      vehicleId: String(extras.vehicleId || "").trim(),
      customerName: String(extras.customerName || "").trim(),
      customerEmail: String(extras.customerEmail || "").trim(),
      customerPhone: String(extras.customerPhone || "").trim(),
      registration: String(extras.registration || "").trim().toUpperCase(),
      vehicle: String(extras.vehicle || "").trim(),
      odometer: extras.odometer || "",
      notes: workNotes,
      internalNotes: String(extras.internalNotes || "").trim(),
      validUntil: "",
      lines,
      discountIncl: 0,
      discountNote: "",
      payments: [],
      paymentStatus: "unpaid",
      amountPaid: 0,
      history: [],
      totals,
      jobId: String(extras.jobId || "").trim(),
      reportId: "",
      quoteId: "",
      invoiceId: "",
    };
    await openUnsavedDoc(draft);
    Admin.showBillingStatus(
      draft.jobId
        ? draft.kind === "invoice"
          ? "Linked to job — add labour/parts, then Save and send"
          : "Linked to job — add quote lines, then Save and send"
        : draft.kind === "invoice"
          ? "Choose a customer, then Save to create the invoice"
          : "Choose a customer, then Save to create the quote"
    );
  } catch (err) {
    alert(err.message);
  }
}

async function createFromJob(job, kind) {
  if (!job?.id) throw new Error("Save the job card first.");
  const wantInvoice = kind === "invoice";
  if (wantInvoice && job.invoiceId) {
    Admin.setSection("invoices");
    await openDoc(job.invoiceId);
    return;
  }
  if (!wantInvoice && job.quoteId) {
    Admin.setSection("quotes");
    await openDoc(job.quoteId);
    return;
  }
  if (!wantInvoice && job.invoiceId) {
    throw new Error("This job already has an invoice. Open it from the job card.");
  }
  const work = String(job.workRequested || "").trim();
  await createDoc(wantInvoice ? "custom_invoice" : "custom", {
    jobId: job.id,
    customerId: job.customerId || "",
    customerName: job.customerName || "",
    customerEmail: job.customerEmail || "",
    customerPhone: job.customerPhone || "",
    registration: job.registration || "",
    vehicle: job.vehicle || "",
    odometer: job.odometer || "",
    notes: work,
    internalNotes: job.notes || "",
    lineDescription: work,
  });
}

async function openUnsavedDoc(doc) {
  await loadCustomerDirectory();
  currentBill = doc;
  billSaveSeq = Number(currentBill.saveSeq) || 0;
  listKind = currentBill.kind === "invoice" ? "invoice" : "quote";
  Admin.setSection(listKind === "invoice" ? "invoices" : "quotes");
  updateListChrome();
  billingListView.hidden = true;
  billingEditView.hidden = false;
  Admin.setViewTitle(currentBill.number || "New");
  fillForm(currentBill);
}

function normalizeSearch(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[\s-]/g, "");
}

function matchesBillingSearch(doc, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  const name = String(doc.customerName || "").toLowerCase();
  const number = String(doc.number || "").toLowerCase();
  const quoted = String(doc.quotedNumber || "").toLowerCase();
  const plate = normalizeSearch(doc.registration);
  const plateQuery = q.replace(/[\s-]/g, "");
  return (
    name.includes(q) ||
    number.includes(q) ||
    quoted.includes(q) ||
    plate.includes(plateQuery)
  );
}

function paymentLabel(status) {
  const map = { unpaid: "Unpaid", deposit: "Deposit", paid: "Paid", overdue: "Overdue" };
  return map[status] || "";
}

function formatListDate(iso) {
  return Admin.formatDateShort(iso);
}

function quoteFilters() {
  return [
    { id: "all", label: "All quotes" },
    { id: "awaiting", label: "Awaiting acceptance" },
    { id: "accepted", label: "Accepted" },
    { id: "draft", label: "Drafts" },
    { id: "voided", label: "Voided" },
  ];
}

function invoiceFilters() {
  const monthLabel = monthListActive() ? billingMonthLabel() : monthLabelFor(currentMonthKey());
  return [
    { id: "all", label: "All invoices" },
    { id: "outstanding", label: "Awaiting payment" },
    { id: "overdue", label: "Overdue" },
    { id: "paid_month", label: "Payments this month" },
    { id: "service_month", label: `Services · ${monthLabel}` },
    { id: "wof_month", label: `WOFs · ${monthLabel}` },
    { id: "paid", label: "Paid" },
    { id: "voided", label: "Voided" },
  ];
}

function currentMonthKey() {
  return Admin.todayIso().slice(0, 7);
}

function billingMonthKey() {
  const key = String(listMonth || currentMonthKey()).slice(0, 7);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(key) ? key : currentMonthKey();
}

function clampBillingMonth(value) {
  const today = currentMonthKey();
  const key = String(value || "").slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) return today;
  return key > today ? today : key;
}

function shiftBillingMonth(delta) {
  const [year, month] = billingMonthKey().split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + Number(delta), 1));
  return clampBillingMonth(
    `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
  );
}

function monthLabelFor(key) {
  const [year, month] = String(key).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleString("en-NZ", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function billingMonthLabel() {
  return monthLabelFor(billingMonthKey());
}

function monthListActive() {
  return listKind === "invoice" && (listFilter === "service_month" || listFilter === "wof_month");
}

function emptyInvoiceMessage() {
  if (listFilter === "service_month") return `No service invoices in ${billingMonthLabel()}.`;
  if (listFilter === "wof_month") return `No WOF invoices in ${billingMonthLabel()}.`;
  if (listFilter === "voided") return "No voided invoices.";
  return "No matching invoices.";
}

function matchesPartyFilter(d) {
  const id = String(partyFilter.customerId || "").trim();
  const name = String(partyFilter.customerName || "").trim().toLowerCase();
  const email = String(partyFilter.customerEmail || "").trim().toLowerCase();
  if (!id && !name && !email) return true;
  if (id && String(d.customerId || "") === id) return true;
  const docEmail = String(d.customerEmail || "").trim().toLowerCase();
  const docName = String(d.customerName || "").trim().toLowerCase();
  if (email && docEmail && email === docEmail) return true;
  if (name && docName && name === docName) return true;
  return false;
}

function partyFilterActive() {
  return Boolean(partyFilter.customerId || partyFilter.customerName || partyFilter.customerEmail);
}

function applyPartyOpts(opts) {
  if (opts.customerId != null || opts.customerName != null || opts.customerEmail != null) {
    partyFilter = {
      customerId: opts.customerId || "",
      customerName: opts.customerName || "",
      customerEmail: opts.customerEmail || "",
    };
    return;
  }
  if (opts.kind || opts.resetParty) {
    partyFilter = { customerId: "", customerName: "", customerEmail: "" };
  }
}

function listTitle() {
  const base = listKind === "invoice" ? "Invoices" : "Quotes";
  if (!partyFilterActive()) return base;
  const name = partyFilter.customerName || "customer";
  return `${base} · ${name}`;
}

function renderPartyChip() {
  const el = document.getElementById("billing-party-chip");
  if (!el) return;
  if (!partyFilterActive()) {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }
  const who = partyFilter.customerName || "this customer";
  const kind = listKind === "invoice" ? "invoices" : "quotes";
  el.hidden = false;
  el.innerHTML = `Showing ${kind} for <strong></strong> <button type="button" class="ghost" id="btn-clear-party">Show all</button>`;
  el.querySelector("strong").textContent = who;
  el.querySelector("#btn-clear-party")?.addEventListener("click", () => {
    partyFilter = { customerId: "", customerName: "", customerEmail: "" };
    Admin.setViewTitle(listTitle());
    renderPartyChip();
    renderBillingList();
  });
}

function matchesListFilter(d) {
  if (d.kind !== listKind) return false;
  if (listKind === "quote") {
    if (listFilter === "voided") return d.status === "void";
    if (listFilter === "all") return d.status !== "void";
    if (listFilter === "awaiting") return d.status === "sent";
    if (listFilter === "accepted") return d.status === "accepted" || d.status === "invoiced";
    if (listFilter === "draft") return d.status === "draft";
  }
  if (listKind === "invoice") {
    if (listFilter === "voided") return d.status === "void";
    if (d.status === "void") return false;
    if (listFilter === "all") return true;
    if (listFilter === "outstanding") {
      return (
        (d.paymentStatus === "unpaid" || d.paymentStatus === "deposit") &&
        Number(d.balanceDue) > 0
      );
    }
    if (listFilter === "overdue") return Boolean(d.overdue);
    if (listFilter === "paid_month") {
      const month = Admin.todayIso().slice(0, 7);
      return (d.paymentDates || []).some((day) => String(day).startsWith(month));
    }
    if (listFilter === "service_month" || listFilter === "wof_month") {
      const month = billingMonthKey();
      const issuedMonth = String(
        d.sortAt || d.sentAt || d.createdAt || d.updatedAt || ""
      ).slice(0, 7);
      if (issuedMonth !== month) return false;
      return listFilter === "service_month" ? Boolean(d.hasService) : Boolean(d.hasWof);
    }
    if (listFilter === "paid") return d.paymentStatus === "paid";
  }
  return false;
}

function updateListChrome() {
  const isInvoice = listKind === "invoice";
  if (quotePresetPanel) quotePresetPanel.hidden = isInvoice;
  if (invoicePresetPanel) invoicePresetPanel.hidden = !isInvoice;
  const searchLabel = document.getElementById("billing-search-label");
  if (searchLabel) searchLabel.textContent = isInvoice ? "Search invoices" : "Search quotes";
  const back = document.getElementById("btn-billing-back");
  if (back) back.textContent = isInvoice ? "← All invoices" : "← All quotes";
  renderBillingFilters();
  renderPartyChip();
}

function renderBillingFilters() {
  if (!billingFilterEl) return;
  const filters = listKind === "invoice" ? invoiceFilters() : quoteFilters();
  if (!filters.some((f) => f.id === listFilter)) listFilter = "all";
  const monthNav = monthListActive()
    ? `<span class="billing-month-nav">
        <button type="button" class="ghost" data-month-step="-1" aria-label="Previous month">←</button>
        <input type="month" id="billing-list-month" value="${Admin.escapeAttr(billingMonthKey())}" max="${Admin.escapeAttr(currentMonthKey())}" aria-label="Invoice month" />
        <button type="button" class="ghost" data-month-step="1" aria-label="Next month"${billingMonthKey() >= currentMonthKey() ? " disabled" : ""}>→</button>
      </span>`
    : "";
  billingFilterEl.innerHTML =
    filters
      .map(
        (f) =>
          `<button type="button" class="ghost${f.id === listFilter ? " is-active" : ""}" data-filter="${Admin.escapeAttr(f.id)}">${Admin.escapeHtml(f.label)}</button>`
      )
      .join("") + monthNav;
  billingFilterEl.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.filter;
      const stayingOnMonth =
        (listFilter === "service_month" || listFilter === "wof_month") &&
        (next === "service_month" || next === "wof_month");
      listFilter = next;
      if (next === "service_month" || next === "wof_month") {
        listMonth = stayingOnMonth ? billingMonthKey() : currentMonthKey();
      }
      renderBillingFilters();
      renderBillingList();
    });
  });
  billingFilterEl.querySelectorAll("[data-month-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      listMonth = shiftBillingMonth(btn.dataset.monthStep);
      renderBillingFilters();
      renderBillingList();
    });
  });
  billingFilterEl.querySelector("#billing-list-month")?.addEventListener("change", (event) => {
    listMonth = clampBillingMonth(event.target.value);
    renderBillingFilters();
    renderBillingList();
  });
}

function renderBillingList() {
  const kindDocs = billingDocs.filter((d) => matchesListFilter(d) && matchesPartyFilter(d));
  const query = billingSearch?.value || "";
  const docs = kindDocs.filter((d) => matchesBillingSearch(d, query));
  docs.sort((a, b) => {
    if (Boolean(a.overdue) !== Boolean(b.overdue)) return a.overdue ? -1 : 1;
    const byDate = String(b.sortAt || "").localeCompare(String(a.sortAt || ""));
    if (byDate) return byDate;
    return String(b.number || "").localeCompare(String(a.number || ""), "en", { numeric: true });
  });

  if (listKind === "invoice") {
    billingList.innerHTML = `
      <div class="billing-table-wrap">
        <table class="billing-table invoice-list-table">
          <thead>
            <tr>
              <th>Invoice no</th>
              <th>Date</th>
              <th>Customer name</th>
              <th>Plate</th>
              <th class="invoice-money">Invoice amount</th>
              <th class="invoice-money">Payment made</th>
              <th class="invoice-money">Balance</th>
            </tr>
          </thead>
          <tbody>
            ${
              docs.length
                ? docs
                    .map((d) => {
                      const when =
                        formatListDate(d.sortAt || d.sentAt || d.createdAt || d.updatedAt) || "—";
                      return `<tr class="invoice-row" data-id="${Admin.escapeAttr(d.id)}">
                        <td class="billing-number">${Admin.escapeHtml(d.number || "—")}</td>
                        <td>${Admin.escapeHtml(when)}</td>
                        <td>${Admin.escapeHtml(d.customerName || "—")}</td>
                        <td>${Admin.escapeHtml(String(d.registration || "").trim().toUpperCase() || "—")}</td>
                        <td class="invoice-money">${money(d.totalIncl)}</td>
                        <td class="invoice-money invoice-payment">${money(d.amountPaid)}</td>
                        <td class="invoice-money invoice-due">${money(d.balanceDue)}</td>
                      </tr>`;
                    })
                    .join("")
                : `<tr><td colspan="7" class="empty-table-cell">${Admin.escapeHtml(emptyInvoiceMessage())}</td></tr>`
            }
          </tbody>
        </table>
      </div>`;
    billingList.querySelectorAll(".invoice-row").forEach((row) => {
      row.addEventListener("click", () => openDoc(row.dataset.id));
    });
    return;
  }

  billingList.innerHTML = `
    <div class="billing-table-wrap">
      <table class="billing-table quote-list-table">
        <thead>
          <tr>
            <th>Quote no</th>
            <th>Date</th>
            <th>Customer name</th>
            <th>Vehicle</th>
            <th class="invoice-money">Quote amount</th>
          </tr>
        </thead>
        <tbody>
          ${
            docs.length
              ? docs
                  .map((d) => {
                    const when =
                      formatListDate(d.sortAt || d.sentAt || d.createdAt || d.updatedAt) || "—";
                    return `<tr class="quote-row" data-id="${Admin.escapeAttr(d.id)}">
                      <td class="billing-number">${Admin.escapeHtml(d.number || "—")}</td>
                      <td>${Admin.escapeHtml(when)}</td>
                      <td><button type="button" class="customer-name-link" data-party-id="${Admin.escapeAttr(d.customerId || "")}" data-party-name="${Admin.escapeAttr(d.customerName || "")}" data-party-email="${Admin.escapeAttr(d.customerEmail || "")}">${Admin.escapeHtml(d.customerName || "—")}</button></td>
                      <td>${Admin.escapeHtml([d.registration, d.vehicle].filter(Boolean).join(" · ") || "—")}</td>
                      <td class="invoice-money invoice-due">${money(d.totalIncl)}</td>
                    </tr>`;
                  })
                  .join("")
              : '<tr><td colspan="5" class="empty-table-cell">No matching quotes.</td></tr>'
          }
        </tbody>
      </table>
    </div>`;
  billingList.querySelectorAll(".quote-row").forEach((row) => {
    row.addEventListener("click", () => openDoc(row.dataset.id));
  });
  billingList.querySelectorAll(".customer-name-link").forEach((btn) => {
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      showList({
        kind: listKind,
        filter: "all",
        customerId: btn.dataset.partyId || "",
        customerName: btn.dataset.partyName || "",
        customerEmail: btn.dataset.partyEmail || "",
      });
    });
  });
}

async function loadBillingList() {
  const [, , docs] = await Promise.all([
    loadCatalog(),
    loadCustomerDirectory(),
    Admin.api("/api/billing"),
  ]);
  billingDocs = docs;
  renderBillingList();
}

async function loadCustomerDirectory(opts = {}) {
  const force = Boolean(opts.force);
  const fresh =
    customerDirectory.length &&
    Date.now() - customerDirectoryLoadedAt < CUSTOMER_DIR_TTL_MS;
  if (!force && fresh) return customerDirectory;
  if (!force && customerDirectoryInflight) return customerDirectoryInflight;
  customerDirectoryInflight = (async () => {
    try {
      customerDirectory = await Admin.api("/api/customers");
      customerDirectoryLoadedAt = Date.now();
    } catch {
      if (!customerDirectory.length) customerDirectory = [];
    } finally {
      customerDirectoryInflight = null;
    }
    return customerDirectory;
  })();
  return customerDirectoryInflight;
}

function partyDisplayName(row) {
  return (
    [row?.firstName, row?.lastName].filter(Boolean).join(" ").trim() ||
    String(row?.customerName || "").trim()
  );
}

function plateKey(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[\s-]/g, "");
}

function setBillingPlateFind(value) {
  const el = document.getElementById("billing-plate-find");
  if (el) el.value = String(value || "").toUpperCase();
}

function setBillingPlateStatus(text, ok = false) {
  const el = document.getElementById("billing-plate-find-status");
  if (!el) return;
  if (!text) {
    el.hidden = true;
    el.textContent = "";
    el.classList.remove("is-ok");
    return;
  }
  el.hidden = false;
  el.textContent = text;
  el.classList.toggle("is-ok", Boolean(ok));
}

function billingPlateHits(query) {
  const q = plateKey(query);
  if (!q) return [];
  const hits = [];
  for (const row of customerDirectory) {
    if (!row.customerId) continue;
    for (const vehicle of Admin.customerVehicles(row)) {
      const plate = plateKey(vehicle.registration);
      if (!plate) continue;
      if (plate === q || plate.startsWith(q) || plate.includes(q)) {
        hits.push({ row, vehicle, plate });
      }
    }
  }
  hits.sort((a, b) => {
    const aq = a.plate === q ? 0 : a.plate.startsWith(q) ? 1 : 2;
    const bq = b.plate === q ? 0 : b.plate.startsWith(q) ? 1 : 2;
    if (aq !== bq) return aq - bq;
    return a.plate.localeCompare(b.plate);
  });
  return hits;
}

function applyBillingPlateHit(hit) {
  if (!hit?.row) return;
  const row = Admin.customerById(customerDirectory, hit.row.customerId) || hit.row;
  Admin.fillCustomerSelect(billingCustomerSelect, customerDirectory, row.customerId);
  Admin.fillVehicleSelect(
    billingVehicleSelect,
    row,
    hit.vehicle.id || hit.vehicle.registration
  );
  Admin.applyPartyToForm(billingForm, row, hit.vehicle);
  setBillingPlateFind(hit.vehicle.registration);
  const name = partyDisplayName(hit.row) || "Customer";
  const plate = String(hit.vehicle.registration || "").toUpperCase();
  setBillingPlateStatus(`${name} · ${plate}`, true);
  scheduleBillAutosave();
  refreshBillingFilterLookup();
}

function onBillingPlateFindInput() {
  const input = document.getElementById("billing-plate-find");
  if (!input || !canEditCustomer(currentBill)) return;
  const start = input.selectionStart;
  const next = String(input.value || "").toUpperCase();
  if (next !== input.value) {
    input.value = next;
    try {
      input.setSelectionRange(start, start);
    } catch {
      /* ignore */
    }
  }
  const q = plateKey(input.value);
  if (!q) {
    setBillingPlateStatus("");
    return;
  }
  if (!customerDirectory.length) {
    setBillingPlateStatus("No customers yet. Add them under Customers first.");
    return;
  }
  const hits = billingPlateHits(input.value);
  const exact = hits.filter((h) => h.plate === q);
  const savedCustomerId = String(currentBill?.customerId || billingCustomerSelect?.value || "").trim();
  const invoiceAlreadySaved = Boolean(currentBill?.id && savedCustomerId);
  let chosen = null;
  if (exact.length === 1) chosen = exact[0];
  else if (q.length >= 3) {
    const prefix = hits.filter((h) => h.plate.startsWith(q));
    if (prefix.length === 1) {
      const sameCustomer =
        !invoiceAlreadySaved || String(prefix[0].row.customerId || "") === savedCustomerId;
      if (sameCustomer) chosen = prefix[0];
    }
  }
  if (chosen) {
    applyBillingPlateHit(chosen);
    return;
  }
  if (q.length >= 5) refreshBillingFilterLookup();
  if (hits.length > 1) {
    setBillingPlateStatus(`${hits.length} matches — keep typing the plate`);
    return;
  }
  setBillingPlateStatus("No customer with this plate. Add them under Customers first.");
}

function selectedBillingCustomer() {
  const id = billingCustomerSelect?.value || "";
  return Admin.customerById(customerDirectory, id);
}

function selectedBillingVehicle(row) {
  const id = billingVehicleSelect?.value || "";
  const vehicles = Admin.customerVehicles(row);
  const key = String(id)
    .toUpperCase()
    .replace(/[\s-]/g, "");
  return (
    vehicles.find(
      (v) =>
        v.id === id ||
        v.registration === id ||
        (key &&
          String(v.registration || "")
            .toUpperCase()
            .replace(/[\s-]/g, "") === key)
    ) || null
  );
}

function syncBillingPartyFields() {
  const row = selectedBillingCustomer();
  const vehicle = selectedBillingVehicle(row);
  Admin.applyPartyToForm(billingForm, row || {}, vehicle);
  setBillingPlateFind(vehicle?.registration || "");
  if (row && vehicle?.registration) {
    setBillingPlateStatus(`${partyDisplayName(row)} · ${String(vehicle.registration).toUpperCase()}`, true);
  } else {
    setBillingPlateStatus("");
  }
  refreshBillingFilterLookup();
}

function refreshBillingPartySelects(doc = currentBill) {
  const matched = Admin.matchCustomer(customerDirectory, doc);
  const trustMatch = matched && Admin.sameParty(matched, doc);
  const linkedId = trustMatch
    ? matched.customerId
    : String(doc?.customerId || "").trim();
  Admin.fillCustomerSelect(billingCustomerSelect, customerDirectory, linkedId);
  const row = trustMatch
    ? matched
    : linkedId
      ? Admin.customerById(customerDirectory, linkedId)
      : null;
  const docPlate = String(doc?.registration || "")
    .toUpperCase()
    .replace(/[\s-]/g, "");
  const vehicles = Admin.customerVehicles(row);
  const plateMatch = vehicles.find(
    (v) =>
      String(v.registration || "")
        .toUpperCase()
        .replace(/[\s-]/g, "") === docPlate
  );
  const vehicle =
    plateMatch ||
    (!docPlate && vehicles.length === 1 ? vehicles[0] : null);
  Admin.fillVehicleSelect(
    billingVehicleSelect,
    row,
    vehicle
      ? vehicle.id || vehicle.registration
      : !docPlate
        ? doc?.vehicleId || ""
        : ""
  );
  const vehiclePlate = String(vehicle?.registration || "")
    .toUpperCase()
    .replace(/[\s-]/g, "");
  const plateAgrees = !docPlate || !vehiclePlate || vehiclePlate === docPlate;
  if (row && trustMatch && vehicle && plateAgrees) {
    Admin.applyPartyToForm(billingForm, row, vehicle);
    if (doc?.vehicle) {
      const el = billingInput("vehicle");
      if (el) el.value = doc.vehicle;
      if (vehicle && String(vehicle.vehicle || "").trim() !== String(doc.vehicle).trim()) {
        vehicle.vehicle = doc.vehicle;
        Admin.fillVehicleSelect(
          billingVehicleSelect,
          row,
          vehicle.id || vehicle.registration || ""
        );
      }
    }
    // Keep job/appointment text when directory vehicle blank but doc has values.
    if (doc?.registration && !billingInput("registration")?.value) {
      const el = billingInput("registration");
      if (el) el.value = doc.registration;
    }
    if (doc?.vehicle && !billingInput("vehicle")?.value) {
      const el = billingInput("vehicle");
      if (el) el.value = doc.vehicle;
    }
  } else if (billingForm && doc) {
    Admin.applyPartyToForm(billingForm, null, null);
    const set = (name, value) => {
      const el = billingInput(name);
      if (el) el.value = value || "";
    };
    const listed = String(doc.customerId || "").trim()
      ? Admin.customerById(customerDirectory, doc.customerId)
      : null;
    const keepId = listed && Admin.sameParty(listed, doc) ? listed.customerId : "";
    const keptVehicle = keepId
      ? Admin.customerVehicles(listed).find(
          (v) =>
            String(v.registration || "")
              .toUpperCase()
              .replace(/[\s-]/g, "") === docPlate
        )
      : null;
    set("customerId", keepId);
    set("customerName", doc.customerName || "");
    set("customerEmail", doc.customerEmail || "");
    set("customerPhone", doc.customerPhone || "");
    set("vehicleId", keptVehicle ? keptVehicle.id || keptVehicle.registration : "");
    set("registration", doc.registration || "");
    set("vehicle", doc.vehicle || "");
  }
}

function resetBillingPartyFields() {
  Admin.fillCustomerSelect(billingCustomerSelect, customerDirectory, "");
  Admin.fillVehicleSelect(billingVehicleSelect, null, "");
  Admin.applyPartyToForm(billingForm, null, null);
  setBillingPlateFind("");
  setBillingPlateStatus("");
  document.querySelectorAll("[data-pay-method]").forEach((btn) => {
    btn.classList.remove("is-active");
  });
}

async function openDoc(id) {
  serviceStockDismissed = false;
  const [doc] = await Promise.all([
    Admin.api(`/api/billing/${id}`),
    loadCustomerDirectory(),
  ]);
  currentBill = doc;
  billSaveSeq = Number(currentBill.saveSeq) || 0;
  listKind = currentBill.kind === "invoice" ? "invoice" : "quote";
  Admin.setSection(listKind === "invoice" ? "invoices" : "quotes");
  updateListChrome();
  billingListView.hidden = true;
  billingEditView.hidden = false;
  Admin.setViewTitle(currentBill.number);
  fillForm(currentBill);
}

function billingInput(name) {
  return (
    document.getElementById(`billing-field-${name}`) ||
    document.querySelector(`#billing-form [name="${name}"]`) ||
    document.querySelector(`#billing-edit-view [name="${name}"]`)
  );
}

function fillForm(doc) {
  fillingBillForm = true;
  try {
  const set = (name, value) => {
    const el = billingInput(name);
    if (!el) return;
    el.value = value ?? "";
  };
  set("number", doc.number);
  set("validUntil", doc.validUntil || "");
  set("notes", doc.notes);
  set("internalNotes", doc.internalNotes || "");
  const discountInclEl = document.getElementById("billing-discount-incl");
  const discountNoteEl = document.getElementById("billing-discount-note");
  if (discountInclEl) {
    const amount = round2(Math.max(0, Number(doc.discountIncl) || 0));
    discountInclEl.value = amount > 0 ? String(amount) : "";
  }
  if (discountNoteEl) discountNoteEl.value = doc.discountNote || "";
  refreshBillingPartySelects(doc);

  document.getElementById("billing-legend").textContent =
    doc.kind === "invoice" ? "Tax invoice" : "Quote";

  const validLabel = billingInput("validUntil")?.closest("label");
  if (validLabel) validLabel.hidden = doc.kind !== "quote";
  const issueLabel = document.getElementById("billing-issue-date-label");
  const issueInput = document.getElementById("billing-field-issuedAt");
  if (issueLabel) issueLabel.hidden = doc.kind !== "invoice";
  if (issueInput) {
    const raw = String(doc.issuedAt || doc.sentAt || doc.createdAt || "").slice(0, 10);
    issueInput.value = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : Admin.todayIso();
  }

  const paymentFs = document.getElementById("billing-payment-fieldset");
  if (paymentFs) {
    paymentFs.hidden = doc.kind !== "invoice" || doc.status === "void";
    if (doc.kind === "invoice") {
      paymentRows = (doc.payments || []).map((p) => ({
        id: p.id || crypto.randomUUID(),
        amount: Number(p.amount) || 0,
        paidAt: p.paidAt || "",
        note: p.note || "",
      }));
      if (!paymentRows.length && Number(doc.amountPaid) > 0) {
        paymentRows = [
          {
            id: crypto.randomUUID(),
            amount: Number(doc.amountPaid) || 0,
            paidAt: doc.paidAt || "",
            note: doc.paymentNote || "",
          },
        ];
      }
      const dateEl = document.getElementById("billing-pay-date");
      if (dateEl) dateEl.value = Admin.todayIso();
      document.querySelectorAll("[data-pay-method]").forEach((btn) => {
        btn.classList.remove("is-active");
      });
      renderPayments();
      renderReferralCredits();
    } else {
      paymentRows = [];
      const refBox = document.getElementById("billing-referral-credits");
      if (refBox) refBox.hidden = true;
    }
  }

  // Customer details stay editable on quotes until void; lines only while draft/sent.
  setBillingFieldsEditable(canEditCustomer(doc));
  setBillingPlateFind(doc.registration || selectedBillingVehicle(selectedBillingCustomer())?.registration || "");
  if (doc.customerName && doc.registration) {
    setBillingPlateStatus(`${doc.customerName} · ${String(doc.registration).toUpperCase()}`, true);
  } else {
    setBillingPlateStatus("");
  }
  const plateFind = document.getElementById("billing-plate-find");
  if (plateFind && canEditCustomer(doc) && !doc.customerId && !doc.customerName) {
    plateFind.focus();
  }

  const hint = document.getElementById("billing-edit-hint");
  if (hint) {
    if (doc.status === "void") {
      hint.hidden = false;
      hint.textContent =
        "This document is voided. Use Restore from void to bring it back, then fix the customer name if needed.";
    } else if (doc.kind === "quote" && (doc.status === "draft" || doc.status === "sent")) {
      hint.hidden = false;
      if (doc.status === "sent" && doc.viewedAt) {
        hint.textContent = `Customer has opened this quote${
          doc.lastViewedAt ? ` (${formatHistoryWhen(doc.lastViewedAt)})` : ""
        }. You can still change it, then Save and email again if needed.`;
      } else if (doc.status === "sent") {
        hint.textContent =
          "You can change this quote, then click Save changes. Send email again if the customer needs the update.";
      } else {
        hint.textContent =
          "Edit customer details and line items, then Save changes.";
      }
    } else if (doc.kind === "quote" && (doc.status === "accepted" || doc.status === "invoiced")) {
      hint.hidden = false;
      hint.textContent =
        "This quote is locked after accept. Use Revise quote to make a new editable copy.";
    } else if (doc.kind === "invoice" && doc.viewedAt) {
      hint.hidden = false;
      const reviewBit = doc.reviewRequestSentAt
        ? ` Google review request sent${
            doc.reviewRequestSentAt
              ? ` (${formatHistoryWhen(doc.reviewRequestSentAt)})`
              : ""
          }.`
        : "";
      hint.textContent = `Customer has opened this invoice${
        doc.lastViewedAt ? ` (${formatHistoryWhen(doc.lastViewedAt)})` : ""
      }.${reviewBit}`;
    } else if (doc.kind === "invoice" && doc.reviewRequestSentAt) {
      hint.hidden = false;
      hint.textContent = `Google review request sent (${formatHistoryWhen(
        doc.reviewRequestSentAt
      )}).`;
    } else {
      hint.hidden = true;
      hint.textContent = "";
    }
  }

  lineRows = (doc.lines || []).map((line) => newLine(line));
  if (!lineRows.length) lineRows = [newLine()];
  linkTyreCompanionLines();
  renderLines();
  renderQuickAdds();
  const wofInput = document.getElementById("billing-wof-expiry");
  if (wofInput) {
    const fromVehicle = selectedBillingVehicle(selectedBillingCustomer())?.wofExpiry || "";
    wofInput.value = doc.wofExpiry || fromVehicle || "";
  }
  syncWofExpiryField();
  renderHistory(doc);
  updateActionButtons();
  } finally {
    fillingBillForm = false;
  }
  refreshBillingFilterLookup();
}

function formatHistoryWhen(iso) {
  return Admin.formatDateTimeShort(iso);
}

function renderHistory(doc) {
  const list = document.getElementById("billing-history");
  const fs = document.getElementById("billing-history-fieldset");
  const reviewStatus = document.getElementById("billing-review-status");
  if (!list) return;
  if (fs) fs.hidden = doc.status === "void" && !(doc.history || []).length;
  if (reviewStatus) {
    if (doc.kind === "invoice") {
      reviewStatus.hidden = false;
      if (doc.reviewRequestSentAt) {
        const kindLabel =
          doc.reviewRequestKind === "wof"
            ? "WoF"
            : doc.reviewRequestKind === "service"
              ? "Service"
              : doc.reviewRequestKind === "repair"
                ? "Repair"
                : "";
        reviewStatus.textContent = `Review request: sent ${formatHistoryWhen(
          doc.reviewRequestSentAt
        )}${kindLabel ? ` · ${kindLabel} message` : ""}`;
      } else {
        reviewStatus.textContent =
          "Review request: not sent yet (included when you email this invoice).";
      }
    } else {
      reviewStatus.hidden = true;
      reviewStatus.textContent = "";
    }
  }
  const rows = Array.isArray(doc.history) ? doc.history : [];
  if (!rows.length) {
    list.innerHTML = '<li class="muted">No history yet.</li>';
    return;
  }
  list.innerHTML = rows
    .map((ev) => {
      const amount =
        ev.amount != null && ev.amount !== ""
          ? `<span class="history-amount">${money(ev.amount)}</span>`
          : "";
      const detail = ev.detail
        ? `<p class="history-detail">${Admin.escapeHtml(ev.detail)}</p>`
        : "";
      const labels = {
        sent: doc.kind === "invoice" ? "Invoice emailed to customer" : "Quote emailed to customer",
        viewed: doc.kind === "invoice" ? "Customer opened invoice" : "Customer opened quote",
        created: doc.kind === "invoice" ? "Invoice created" : "Quote created",
        review_request: "Google review request emailed",
      };
      const summaryText = ev.summary || labels[ev.type] || ev.type || "Update";
      const actor = String(ev.actor || "").trim();
      const who = actor
        ? `<p class="history-actor">${Admin.escapeHtml(actor)}</p>`
        : "";
      return `<li class="history-item history-${Admin.escapeAttr(ev.type || "note")}">
        <div class="history-when">${Admin.escapeHtml(formatHistoryWhen(ev.at))}</div>
        <div class="history-body">
          <p class="history-summary">${Admin.escapeHtml(summaryText)}${amount}</p>
          ${who}
          ${detail}
        </div>
      </li>`;
    })
    .join("");
}

function lineLooksLikeWof(description) {
  return /\bwof\b/i.test(String(description || "").trim());
}

function lineLooksLikePackageService(description) {
  return (
    /(basic|standard|premium|full|diesel|european)\s+service/i.test(String(description || "").trim()) ||
    /pre-purchase inspection/i.test(String(description || "").trim())
  );
}

/** Oil and an oil filter are included. The invoice still has to name which ones left the shelf. */
function lineNeedsServiceStock(description) {
  const d = String(description || "").trim().toLowerCase();
  if (!d || d.includes("pre-purchase") || /\bwof\b/.test(d)) return false;
  return (
    d.includes("basic service") ||
    d.includes("standard service") ||
    (d.includes("premium") && d.includes("service")) ||
    (d.includes("diesel") && d.includes("service")) ||
    d.includes("european service")
  );
}

/** Service, WOF, and PPI lines go above the parts and stock used. */
function lineIsHeadline(description) {
  return lineLooksLikePackageService(description) || lineLooksLikeWof(description);
}

function lineLooksLikeConsumable(description) {
  return /\bconsumables?\b/i.test(String(description || "").trim());
}

function lineLooksLikeTyreSize(description) {
  const text = String(description || "").trim();
  if (!text || /stewardship/i.test(text)) return false;
  return (
    /\b\d{3}\s*\/\s*\d{2}\s*(?:[Rr]\s*\/?\s*|-)?\s*\d{2}[Cc]?\b/.test(text) ||
    /\b\d{3}\s*[Rr]\s*\d{2}[Cc]?\b/.test(text)
  );
}

function isStewardshipFeeLine(line) {
  return /^tyre stewardship fee$/i.test(String(line?.description || "").trim());
}

function isFittingLine(line) {
  return /^tyre fitting and balance$/i.test(String(line?.description || "").trim());
}

/** Pair a saved tyre line with the fee and fitting lines written under it. */
function linkTyreCompanionLines() {
  tyreFeeLineIds.clear();
  tyreFitLineIds.clear();
  for (let i = 0; i < lineRows.length; i += 1) {
    const line = lineRows[i];
    if (!lineLooksLikeTyreSize(line.description)) continue;
    const next = lineRows[i + 1];
    const after = lineRows[i + 2];
    if (next && isStewardshipFeeLine(next)) tyreFeeLineIds.set(line.id, next.id);
    const fit = [next, after].find((row) => row && isFittingLine(row));
    if (fit) tyreFitLineIds.set(line.id, fit.id);
  }
}

function tyreStewardshipFeeDraft(qty = 1) {
  const feeIncl = round2(TYRE_STEWARDSHIP_EXCL * 1.15);
  return newLine({
    description: "Tyre stewardship fee",
    qty: Number(qty) > 0 ? Number(qty) : 1,
    unitPriceIncl: exclFromIncl(feeIncl),
    gstInclUnit: feeIncl,
  });
}

function findTyreLineForFeeShortcut() {
  const focus = document.activeElement?.closest?.("tr[data-index]");
  const focusIndex = focus ? Number(focus.dataset.index) : -1;
  if (focusIndex >= 0) {
    const focused = lineRows[focusIndex];
    if (focused && lineLooksLikeTyreSize(focused.description) && !pairedFeeLine(focused)) {
      return focused;
    }
  }
  for (let i = lineRows.length - 1; i >= 0; i -= 1) {
    const line = lineRows[i];
    if (lineLooksLikeTyreSize(line.description) && !pairedFeeLine(line)) return line;
  }
  return null;
}

/** Insert the $6.65 stewardship line after a tyre line and keep their qtys linked. */
function attachTyreStewardshipFee(tyreLine, { focusField = "" } = {}) {
  if (!tyreLine || !canEditLines(currentBill)) return null;
  if (isStewardshipFeeLine(tyreLine) || pairedFeeLine(tyreLine)) return pairedFeeLine(tyreLine);
  if (!lineLooksLikeTyreSize(tyreLine.description) && !tyreLine.stockItemId) return null;
  const feeLine = tyreStewardshipFeeDraft(tyreLine.qty);
  tyreFeeLineIds.set(tyreLine.id, feeLine.id);
  const index = lineRows.indexOf(tyreLine);
  if (index < 0) {
    lineRows.push(tyreLine);
    lineRows.push(feeLine);
  } else {
    lineRows.splice(index + 1, 0, feeLine);
  }
  renderLines();
  renderTotals();
  scheduleBillAutosave();
  if (focusField) {
    const tyreIndex = lineRows.indexOf(tyreLine);
    billingLinesEl
      ?.querySelector(`tr[data-index="${tyreIndex}"] [data-field="${focusField}"]`)
      ?.focus();
  }
  return feeLine;
}

function repairExclForConsumable(lines) {
  let total = 0;
  for (const line of lines || []) {
    if (
      lineLooksLikeWof(line.description) ||
      lineLooksLikePackageService(line.description) ||
      lineLooksLikeConsumable(line.description)
    ) {
      continue;
    }
    total = round2(total + lineAmounts(line).net);
  }
  return total;
}

function consumableDefaultExcl(repairExclTotal) {
  const n = Number(repairExclTotal) || 0;
  if (n <= 100) return 5;
  if (n <= 300) return 10;
  if (n <= 500) return 15;
  return 20;
}

function suggestedConsumablePrice() {
  return consumableDefaultExcl(repairExclForConsumable(lineRows));
}

function plusDays(iso, days) {
  const raw = String(iso || "").slice(0, 10);
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + Number(days || 0));
  return d.toISOString().slice(0, 10);
}

function invoiceLinesHaveWof() {
  return lineRows.some((line) => lineLooksLikeWof(line.description));
}

function syncWofExpiryField() {
  const fieldset = document.getElementById("billing-wof-expiry-fieldset");
  const input = document.getElementById("billing-wof-expiry");
  const plusBtns = document.querySelectorAll("[data-wof-days]");
  const show = currentBill?.kind === "invoice" && currentBill.status !== "void" && invoiceLinesHaveWof();
  if (fieldset) fieldset.hidden = !show;
  const editable = show && canEditCustomer(currentBill);
  if (input) input.disabled = !editable;
  plusBtns.forEach((btn) => {
    btn.hidden = !editable;
  });
}

function renderQuickAdds() {
  const adds = catalogMeta?.quickAdds || [];
  const locked = !canEditLines(currentBill);
  const suggestedConsumable = suggestedConsumablePrice();
  quickAddsEl.innerHTML = locked
    ? ""
    : adds
        .map((a, i) => {
          const label =
            a.id === "consumable" ? `+ Consumable $${suggestedConsumable}` : a.label;
          return `<button type="button" data-quick="${i}">${Admin.escapeHtml(label)}</button>`;
        })
        .join("");
  quickAddsEl.querySelectorAll("[data-quick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = adds[Number(btn.dataset.quick)];
      if (!item) return;
      if (item.id === "consumable") {
        const price = suggestedConsumablePrice();
        const existing = lineRows.findIndex((line) =>
          lineLooksLikeConsumable(line.description)
        );
        if (existing >= 0) {
          lineRows[existing].description = "Consumable";
          lineRows[existing].qty = 1;
          lineRows[existing].unitPriceIncl = price;
          lineRows[existing].gstInclUnit = 0;
        } else {
          lineRows.push(
            newLine({
              description: "Consumable",
              qty: 1,
              unitPriceIncl: price,
            })
          );
        }
      } else if (item.id === "tyre_stewardship") {
        const tyre = findTyreLineForFeeShortcut();
        if (tyre) {
          attachTyreStewardshipFee(tyre);
          return;
        }
        lineRows.push(tyreStewardshipFeeDraft(1));
      } else if (lineIsHeadline(item.description) || lineNeedsServiceStock(item.description)) {
        const blankFirst =
          lineRows.length === 1 && !String(lineRows[0].description || "").trim() && !(Number(lineRows[0].unitPriceIncl) > 0);
        if (blankFirst) lineRows = [];
        let at = 0;
        while (at < lineRows.length && lineIsHeadline(lineRows[at].description)) at += 1;
        lineRows.splice(at, 0, newLine(item));
        if (lineNeedsServiceStock(item.description)) serviceStockDismissed = false;
      } else {
        lineRows.push(newLine(item));
      }
      renderLines();
      scheduleBillAutosave();
      if (item.id === "blank") {
        const inputs = billingLinesEl?.querySelectorAll('[data-field="description"]');
        inputs?.[inputs.length - 1]?.focus();
      }
    });
  });
}

function inclFieldValue(line) {
  const stored = round2(Number(line?.gstInclUnit) || 0);
  if (stored > 0) return stored.toFixed(2);
  const advertised = advertisedInclFromExcl(line?.unitPriceIncl);
  return advertised != null ? Number(advertised).toFixed(2) : "";
}

function renderLines() {
  const locked = !canEditLines(currentBill);
  billingLinesEl.innerHTML = lineRows
    .map((line, index) => {
      const totalIncl = lineAmounts(line).totalIncl;
      const needsFee =
        !locked && lineLooksLikeTyreSize(line.description) && !pairedFeeLine(line);
      return `<tr data-index="${index}">
        <td><input data-field="description" value="${Admin.escapeAttr(line.description)}" ${locked ? "readonly" : ""} /></td>
        <td><input class="qty" data-field="qty" type="number" min="0" step="0.25" value="${Admin.escapeAttr(String(line.qty))}" ${locked ? "readonly" : ""} /></td>
        <td><input class="price" data-field="unitPriceIncl" type="number" min="0" step="0.01" value="${Admin.escapeAttr(String(line.unitPriceIncl))}" ${locked ? "readonly" : ""} /></td>
        <td><input class="price-incl" data-field="gstInclUnit" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" title="Price including GST" value="${Admin.escapeAttr(inclFieldValue(line))}" ${locked ? "readonly" : ""} /></td>
        <td class="total">${money(totalIncl)}</td>
        <td class="line-row-actions">${
          locked
            ? ""
            : `${needsFee ? `<button type="button" class="ghost" data-add-tyre-fee="${index}" title="Add tyre stewardship $6.65">+ Fee</button>` : ""}<button type="button" class="ghost line-move" data-move="-1" title="Move up" aria-label="Move line up" ${index === 0 ? "disabled" : ""}>↑</button><button type="button" class="ghost line-move" data-move="1" title="Move down" aria-label="Move line down" ${index === lineRows.length - 1 ? "disabled" : ""}>↓</button><button type="button" class="ghost" data-remove="${index}">×</button>`
        }</td>
      </tr>`;
    })
    .join("");

  billingLinesEl.querySelectorAll("input").forEach((input) => {
    input.addEventListener("input", () => {
      const row = input.closest("tr");
      const index = Number(row.dataset.index);
      const field = input.dataset.field;
      const line = lineRows[index];
      if (field === "gstInclUnit") {
        const raw = String(input.value || "").trim();
        let incl = 0;
        if (raw !== "" && raw !== ".") {
          const n = Number(raw);
          if (Number.isFinite(n) && n > 0) incl = round2(n);
        }
        if (/^\d+\.\d{3,}$/.test(raw)) input.value = incl ? incl.toFixed(2) : "";
        line.gstInclUnit = incl;
        if (incl > 0) {
          line.unitPriceIncl = exclFromIncl(incl);
          const exclInput = row.querySelector('[data-field="unitPriceIncl"]');
          if (exclInput) exclInput.value = String(line.unitPriceIncl);
        }
        labourDefaultedIds.delete(line.id);
      } else if (field === "unitPriceIncl") {
        labourDefaultedIds.delete(line.id);
        line.gstInclUnit = 0;
        line.unitPriceIncl = Number(input.value) || 0;
        const inclInput = row.querySelector('[data-field="gstInclUnit"]');
        if (inclInput) {
          const advertised = advertisedInclFromExcl(line.unitPriceIncl);
          inclInput.value = advertised != null ? Number(advertised).toFixed(2) : "";
        }
      } else if (field === "qty") {
        line.qty = Number(input.value) || 0;
        syncTyreFeeQty(line);
        syncTyreFitQty(line);
      } else {
        line[field] = input.value;
        if (field === "description") applyLabourDefault(line, row);
      }
      const totalCell = row.querySelector(".total");
      if (totalCell) totalCell.textContent = money(lineAmounts(line).totalIncl);
      renderTotals();
      if (field === "description") syncWofExpiryField();
      updateConsumableQuickLabel();
      scheduleBillAutosave();
    });
    input.addEventListener("blur", (event) => {
      if (input.dataset.field === "gstInclUnit") {
        const line = lineRows[Number(input.closest("tr")?.dataset.index)];
        const incl = round2(Number(line?.gstInclUnit) || 0);
        input.value = incl > 0 ? incl.toFixed(2) : "";
        return;
      }
      if (input.dataset.field !== "description" || locked) return;
      const index = Number(input.closest("tr")?.dataset.index);
      const line = lineRows[index];
      if (!line || !lineLooksLikeTyreSize(line.description) || pairedFeeLine(line)) return;
      const nextField = event.relatedTarget?.dataset?.field || "qty";
      const stayOnTyre = ["description", "qty", "unitPriceIncl", "gstInclUnit"].includes(nextField);
      attachTyreStewardshipFee(line, { focusField: stayOnTyre ? nextField : "qty" });
    });
  });
  billingLinesEl.querySelectorAll("[data-add-tyre-fee]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const line = lineRows[Number(btn.dataset.addTyreFee)];
      if (!line) return;
      attachTyreStewardshipFee(line);
    });
  });
  billingLinesEl.querySelectorAll("[data-remove]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const index = Number(btn.dataset.remove);
      const line = lineRows[index];
      const removeIds = new Set(line?.id ? [line.id] : []);
      const fee = line ? pairedFeeLine(line) : null;
      const fit = line && lineLooksLikeTyreSize(line.description) ? pairedFitLine(line) : null;
      if (fee?.id) removeIds.add(fee.id);
      if (fit?.id) removeIds.add(fit.id);
      for (const [tyreId, id] of tyreFeeLineIds) {
        if (tyreId === line?.id || id === line?.id || id === fee?.id) tyreFeeLineIds.delete(tyreId);
      }
      for (const [tyreId, id] of tyreFitLineIds) {
        if (tyreId === line?.id || id === line?.id || id === fit?.id) tyreFitLineIds.delete(tyreId);
      }
      lineRows = lineRows.filter((row) => !removeIds.has(row.id));
      if (!lineRows.length) lineRows = [newLine()];
      renderLines();
      scheduleBillAutosave();
    });
  });
  billingLinesEl.querySelectorAll("[data-move]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const index = Number(btn.closest("tr")?.dataset.index);
      const target = index + Number(btn.dataset.move);
      if (!(target >= 0 && target < lineRows.length)) return;
      [lineRows[index], lineRows[target]] = [lineRows[target], lineRows[index]];
      renderLines();
      scheduleBillAutosave();
      billingLinesEl.querySelector(`tr[data-index="${target}"] [data-move="${btn.dataset.move}"]`)?.focus();
    });
  });
  renderTotals();
  syncWofExpiryField();
  updateConsumableQuickLabel();
  refreshServiceStockPrompt();
}

function updateConsumableQuickLabel() {
  const adds = catalogMeta?.quickAdds || [];
  const consumableIndex = adds.findIndex((a) => a.id === "consumable");
  if (consumableIndex < 0 || !quickAddsEl) return;
  const btn = quickAddsEl.querySelector(`[data-quick="${consumableIndex}"]`);
  if (btn) btn.textContent = `+ Consumable $${suggestedConsumablePrice()}`;
}

function advertisedInclFromExcl(excl) {
  const n = Number(excl);
  if (!Number.isFinite(n) || n <= 0) return null;
  for (const incl of [49, 79, 99, 125, 199, 248, 278, 279, 299, 348, 378]) {
    const exact = incl / 1.15;
    if (Math.abs(n - exact) < 0.0005 || round2(n) === round2(exact)) return incl;
  }
  return null;
}

function exclFromIncl(incl) {
  const inclCents = toCents(incl);
  const gstCents = Math.round(inclCents * (3 / 23));
  return fromCents(inclCents - gstCents);
}

function lineAmounts(line) {
  const qty = Number(line?.qty) || 0;
  const inclUnit = round2(Number(line?.gstInclUnit) || 0);
  if (inclUnit > 0) {
    const totalInclCents = Math.round(qty * toCents(inclUnit));
    const gstCents = Math.round(totalInclCents * (3 / 23));
    const netCents = totalInclCents - gstCents;
    return {
      net: fromCents(netCents),
      gst: fromCents(gstCents),
      totalIncl: fromCents(totalInclCents),
    };
  }
  const unit = Number(line?.unitPriceIncl) || 0;
  const advertised = advertisedInclFromExcl(unit);
  if (advertised != null) {
    const totalInclCents = Math.round(qty * advertised * 100);
    const gstCents = Math.round(totalInclCents * (3 / 23));
    const netCents = totalInclCents - gstCents;
    return {
      net: fromCents(netCents),
      gst: fromCents(gstCents),
      totalIncl: fromCents(totalInclCents),
    };
  }
  const netCents = Math.round(qty * toCents(unit));
  const totalInclCents = Math.round(netCents * 1.15);
  const gstCents = totalInclCents - netCents;
  return {
    net: fromCents(netCents),
    gst: fromCents(gstCents),
    totalIncl: fromCents(totalInclCents),
  };
}

function gstFromInclCents(inclCents) {
  return Math.round((Number(inclCents) || 0) * (3 / 23));
}

function currentDiscountIncl() {
  const typed = round2(
    Math.abs(Number(document.getElementById("billing-discount-incl")?.value) || 0)
  );
  if (document.getElementById("billing-discount-incl")) return typed;
  return round2(Math.max(0, Number(currentBill?.discountIncl) || 0));
}

function currentDiscountNote() {
  const el = document.getElementById("billing-discount-note");
  if (el) return String(el.value || "").trim().slice(0, 120);
  return String(currentBill?.discountNote || "").trim().slice(0, 120);
}

function computeTotals(lines, discountIncl = 0) {
  let netCents = 0;
  let gstCents = 0;
  let totalInclCents = 0;
  for (const line of lines || []) {
    const amounts = lineAmounts(line);
    netCents += toCents(amounts.net);
    gstCents += toCents(amounts.gst);
    totalInclCents += toCents(amounts.totalIncl);
  }
  const linesNet = fromCents(netCents);
  const linesGst = fromCents(gstCents);
  const linesTotalIncl = fromCents(totalInclCents);
  let discount = round2(Math.abs(Number(discountIncl) || 0));
  if (discount > linesTotalIncl) discount = linesTotalIncl;
  if (!(discount > 0)) {
    return {
      net: linesNet,
      gst: linesGst,
      totalIncl: linesTotalIncl,
      discountIncl: 0,
      discountNet: 0,
      linesNet,
      linesGst,
      linesTotalIncl,
    };
  }
  const discountCents = toCents(discount);
  const discountGstCents = gstFromInclCents(discountCents);
  const discountNetCents = discountCents - discountGstCents;
  const newTotalInclCents = totalInclCents - discountCents;
  const newGstCents = gstFromInclCents(newTotalInclCents);
  const newNetCents = newTotalInclCents - newGstCents;
  return {
    net: fromCents(newNetCents),
    gst: fromCents(newGstCents),
    totalIncl: fromCents(newTotalInclCents),
    discountIncl: discount,
    discountNet: fromCents(discountNetCents),
    linesNet,
    linesGst,
    linesTotalIncl,
  };
}

function renderTotals() {
  const totals = computeTotals(lineRows, currentDiscountIncl());
  const amountEl = document.getElementById("billing-discount-incl");
  if (amountEl) {
    const typed = round2(Math.abs(Number(amountEl.value) || 0));
    if (typed > totals.linesTotalIncl) {
      amountEl.value = totals.discountIncl > 0 ? String(totals.discountIncl) : "";
    }
  }
  const note = currentDiscountNote();
  const discountLabel = note ? `Discount — ${Admin.escapeHtml(note)}` : "Discount";
  const discountRow =
    totals.discountIncl > 0
      ? `<p class="discount-row"><span>${discountLabel}</span><span>−${money(
          totals.discountNet
        )}</span></p>`
      : "";
  billingTotalsEl.innerHTML = `
    <p><span>Subtotal excl. GST</span><span>${money(totals.linesNet)}</span></p>
    ${discountRow}
    <p><span>GST (15%)</span><span>${money(totals.gst)}</span></p>
    <p><span>Total incl. GST</span><span>${money(totals.totalIncl)}</span></p>
  `;
  if (currentBill) {
    currentBill.discountIncl = totals.discountIncl;
    currentBill.discountNote = totals.discountIncl > 0 ? note : "";
    currentBill.totals = totals;
  }
  updatePaymentSummary();
}

function collectBill() {
  const value = (name) => String(billingInput(name)?.value || "").trim();
  const discountIncl = currentDiscountIncl();
  const payload = {
    customerId: value("customerId"),
    vehicleId: value("vehicleId"),
    customerName: value("customerName"),
    customerEmail: value("customerEmail"),
    customerPhone: value("customerPhone"),
    registration: value("registration"),
    vehicle: value("vehicle"),
    notes: capitalizeLineDescription(billingInput("notes")?.value || ""),
    internalNotes: String(billingInput("internalNotes")?.value || "").trim(),
    validUntil: billingInput("validUntil")?.value || "",
    discountIncl,
    discountNote: discountIncl > 0 ? currentDiscountNote() : "",
    lines: lineRows.map((line) => ({
      ...line,
      description: capitalizeLineDescription(line.description),
    })),
  };
  if (currentBill?.jobId) payload.jobId = currentBill.jobId;
  if (currentBill?.kind === "invoice") {
    payload.issuedAt = billingInput("issuedAt")?.value || "";
    payload.payments = paymentRows.map((p) => ({ ...p }));
    payload.wofExpiry = invoiceLinesHaveWof()
      ? String(document.getElementById("billing-wof-expiry")?.value || "").trim()
      : "";
  }
  return payload;
}

function invoiceTotalIncl() {
  return computeTotals(lineRows, currentDiscountIncl()).totalIncl;
}

function paymentsTotal() {
  return round2(paymentRows.reduce((sum, p) => sum + (Number(p.amount) || 0), 0));
}

function invoiceBalanceDue() {
  const total = Number(currentBill?.totals?.totalIncl) || invoiceTotalIncl();
  const credits = Number(currentBill?.referralCreditTotal) || 0;
  return round2(Math.max(0, total - paymentsTotal() - credits));
}

function selectedPayMethod() {
  return (
    document.querySelector("[data-pay-method].is-active")?.dataset.payMethod || ""
  );
}

function requirePayMethod() {
  const method = selectedPayMethod();
  if (method) return method;
  alert("Choose Cash, EFTPOS or Credits.");
  return "";
}

function updatePaymentSummary() {
  const el = document.getElementById("billing-payment-summary");
  if (!el || currentBill?.kind !== "invoice") return;
  const total = Number(currentBill.totals?.totalIncl) || invoiceTotalIncl();
  const paid = paymentsTotal();
  const credits = Number(currentBill.referralCreditTotal) || 0;
  const due = invoiceBalanceDue();
  let status =
    paid + credits <= 0 ? "Unpaid" : due <= 0 ? "Paid" : "Deposit / partial";
  if (due > 0 && currentBill.overdue) status = "Overdue";
  const creditBit =
    credits > 0 ? ` · Referral credit ${money(credits)}` : "";
  el.textContent = `Status: ${status} · Paid ${money(paid)}${creditBit} · Balance due ${money(due)} · Invoice ${money(total)}`;
  const amountEl = document.getElementById("billing-pay-amount");
  if (amountEl) amountEl.placeholder = due > 0 ? due.toFixed(2) : "0.00";
  const hint = document.getElementById("billing-pay-full-hint");
  if (hint) {
    hint.textContent =
      due > 0
        ? selectedPayMethod() === "Credits"
          ? `Add payment applies whole $20 referral credit(s) against the ${money(due)} due.`
          : `Leave Amount empty to record the full ${money(due)}, or type part of it (e.g. half cash, half EFTPOS).`
        : "Nothing left to pay.";
  }
}

async function renderReferralCredits() {
  const box = document.getElementById("billing-referral-credits");
  const summaryEl = document.getElementById("billing-referral-summary");
  const actionsEl = document.getElementById("billing-referral-actions");
  if (!box || !summaryEl || !actionsEl) return;
  if (!currentBill || currentBill.kind !== "invoice" || currentBill.status === "void") {
    box.hidden = true;
    return;
  }

  const applied = Number(currentBill.referralCreditTotal) || 0;
  const customerId = String(currentBill.customerId || "").trim();
  let available = 0;
  let creditCount = 0;
  if (customerId) {
    try {
      const bal = await Admin.api(
        `/api/referral-credits?customerId=${encodeURIComponent(customerId)}`
      );
      available = Number(bal.balance) || 0;
      creditCount = Number(bal.creditCount) || 0;
    } catch {
      available = 0;
    }
  }

  const total = Number(currentBill.totals?.totalIncl) || invoiceTotalIncl();
  const canApply =
    customerId &&
    available >= 20 &&
    total + 0.001 >= 50 &&
    invoiceBalanceDue() + 0.001 >= 20;

  box.hidden = false;
  summaryEl.textContent =
    applied > 0
      ? `Applied on this invoice: ${money(applied)}. Available wallet: ${money(available)} (${creditCount} credit${creditCount === 1 ? "" : "s"}).`
      : available > 0
        ? `Available wallet: ${money(available)} (${creditCount} credit${creditCount === 1 ? "" : "s"}). Min spend $50 · whole $20 only.`
        : "No referral credits on this customer.";

  actionsEl.innerHTML = "";
  if (canApply) {
    const applyBtn = document.createElement("button");
    applyBtn.type = "button";
    applyBtn.className = "primary";
    applyBtn.id = "btn-apply-referral-credits";
    const due = invoiceBalanceDue();
    const maxApply = Math.min(available, Math.floor(due / 20) * 20);
    applyBtn.textContent =
      maxApply > 20
        ? `Apply referral credits (up to ${money(maxApply)})`
        : "Apply referral credit ($20)";
    applyBtn.addEventListener("click", async () => {
      try {
        const result = await Admin.api(
          `/api/billing/${currentBill.id}/apply-referral-credits`,
          { method: "POST", body: "{}" }
        );
        currentBill = result.doc;
        paymentRows = (currentBill.payments || []).map((p) => ({
          id: p.id || crypto.randomUUID(),
          amount: Number(p.amount) || 0,
          paidAt: p.paidAt || "",
          note: p.note || "",
        }));
        renderPayments();
        await renderReferralCredits();
        Admin.showStatus?.(
          `Applied ${money(result.appliedAmount)} referral credit.`
        );
      } catch (err) {
        alert(err.message || "Could not apply referral credits.");
      }
    });
    actionsEl.appendChild(applyBtn);
  }
  if (applied > 0) {
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "ghost";
    removeBtn.id = "btn-remove-referral-credits";
    removeBtn.textContent = "Remove referral credits";
    removeBtn.addEventListener("click", async () => {
      if (!confirm("Remove referral credits from this invoice?")) return;
      try {
        const result = await Admin.api(
          `/api/billing/${currentBill.id}/remove-referral-credits`,
          { method: "POST", body: "{}" }
        );
        currentBill = result.doc;
        paymentRows = (currentBill.payments || []).map((p) => ({
          id: p.id || crypto.randomUUID(),
          amount: Number(p.amount) || 0,
          paidAt: p.paidAt || "",
          note: p.note || "",
        }));
        renderPayments();
        await renderReferralCredits();
      } catch (err) {
        alert(err.message || "Could not remove referral credits.");
      }
    });
    actionsEl.appendChild(removeBtn);
  }
}

function renderPayments() {
  if (!billingPaymentsEl) return;
  const creditRows = (currentBill?.referralCreditsApplied || []).filter(
    (row) => Number(row.amount) > 0
  );
  const payHtml = paymentRows.length
    ? paymentRows
        .map(
          (p, index) => `<tr data-index="${index}">
          <td>${Admin.escapeHtml(Admin.formatDateShort(p.paidAt) || "—")}</td>
          <td><input class="price pay-amount-edit" type="number" min="0" step="0.01" inputmode="decimal" data-pay-amount="${index}" value="${Admin.escapeAttr(
            round2(Number(p.amount) || 0).toFixed(2)
          )}" /></td>
          <td>${Admin.escapeHtml(p.note || "")}</td>
          <td><button type="button" class="ghost" data-remove-pay="${index}">×</button></td>
        </tr>`
        )
        .join("")
    : "";
  const creditHtml = creditRows
    .map(
      (row) => `<tr>
          <td>${Admin.escapeHtml(Admin.formatDateShort(row.usedAt) || "—")}</td>
          <td>${money(row.amount)}</td>
          <td>Referral credit</td>
          <td></td>
        </tr>`
    )
    .join("");
  if (!payHtml && !creditHtml) {
    billingPaymentsEl.innerHTML =
      '<tr><td colspan="4" class="muted">No payments yet.</td></tr>';
  } else {
    billingPaymentsEl.innerHTML = `${creditHtml}${payHtml}`;
    billingPaymentsEl.querySelectorAll("[data-remove-pay]").forEach((btn) => {
      btn.addEventListener("click", () => {
        paymentRows.splice(Number(btn.dataset.removePay), 1);
        renderPayments();
        scheduleBillAutosave();
      });
    });
    billingPaymentsEl.querySelectorAll("[data-pay-amount]").forEach((input) => {
      input.addEventListener("input", (event) => event.stopPropagation());
      input.addEventListener("change", (event) => {
        event.stopPropagation();
        const row = paymentRows[Number(input.dataset.payAmount)];
        if (!row) return;
        const previous = round2(Number(row.amount) || 0);
        const max = round2(invoiceBalanceDue() + previous);
        let next = round2(Math.max(0, Number(input.value) || 0));
        if (next > max) {
          alert(`This payment can be at most ${money(max)} (the invoice total minus other payments).`);
          next = max;
        }
        if (!(next > 0)) {
          input.value = previous.toFixed(2);
          return;
        }
        row.amount = next;
        renderPayments();
        scheduleBillAutosave();
      });
    });
  }
  updatePaymentSummary();
}

async function applyCreditsAsPayment() {
  if (!currentBill?.id || currentBill.unsaved) {
    alert("Save the invoice first, then apply credits.");
    return;
  }
  try {
    const result = await Admin.api(
      `/api/billing/${currentBill.id}/apply-referral-credits`,
      { method: "POST", body: "{}" }
    );
    currentBill = result.doc;
    paymentRows = (currentBill.payments || []).map((p) => ({
      id: p.id || crypto.randomUUID(),
      amount: Number(p.amount) || 0,
      paidAt: p.paidAt || "",
      note: p.note || "",
    }));
    renderPayments();
    await renderReferralCredits();
    Admin.showStatus?.(
      `Applied ${money(result.appliedAmount)} referral credit.`
    );
  } catch (err) {
    alert(err.message || "Could not apply referral credits.");
  }
}

function addPaymentRow(amount, note) {
  const amt = round2(Number(amount) || 0);
  if (amt <= 0) {
    alert("Nothing left to pay.");
    return false;
  }
  const dateEl = document.getElementById("billing-pay-date");
  paymentRows.push({
    id: crypto.randomUUID(),
    amount: amt,
    paidAt: dateEl?.value || Admin.todayIso(),
    note: String(note || "").trim(),
  });
  renderPayments();
  scheduleBillAutosave();
  return true;
}

let billEditGen = 0;
let billSaveSeq = 0;
let billSaveChain = Promise.resolve();

function nextBillSaveSeq() {
  const stored = Number(currentBill?.saveSeq) || 0;
  billSaveSeq = Math.max(billSaveSeq, stored) + 1;
  return billSaveSeq;
}

async function saveBillOnce(opts = {}) {
  if (!currentBill) return null;
  if (currentBill.status === "void") {
    throw new Error("This document has been voided.");
  }
  const genAtStart = billEditGen;
  const payload = collectBill();
  payload.saveSeq = nextBillSaveSeq();
  const hasCustomer = Boolean(
    payload.customerId ||
      String(payload.customerName || "").trim() ||
      String(payload.registration || "").trim()
  );
  const creating = Boolean(currentBill.unsaved || !currentBill.id);
  if (creating) {
    if (!hasCustomer) {
      throw new Error("Choose a customer (or enter a name / plate) before saving.");
    }
    currentBill = await Admin.api("/api/billing", {
      method: "POST",
      body: JSON.stringify({
        preset: currentBill.preset || "custom",
        ...payload,
      }),
    });
  } else {
    currentBill = await Admin.api(`/api/billing/${currentBill.id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  }
  if (creating) {
    // New invoice may have created/updated a customer — refresh on next open.
    customerDirectoryLoadedAt = 0;
  }
  const stale = payload.saveSeq < (Number(currentBill?.saveSeq) || 0);
  billSaveSeq = Math.max(billSaveSeq, Number(currentBill?.saveSeq) || 0);
  const editedDuringSave = stale || billEditGen !== genAtStart;
  if (opts.refresh !== false && !editedDuringSave) fillForm(currentBill);
  updateActionButtons();
  const msg =
    opts.autosave
      ? editedDuringSave
        ? "Still editing — saving again"
        : "Autosaved"
      : currentBill.kind === "quote" && currentBill.status === "sent"
        ? "Saved — send email again if the customer needs the update"
        : currentBill.number
          ? `Saved ${currentBill.number}`
          : "Saved";
  Admin.showBillingStatus(msg);
  if (editedDuringSave && opts.autosave) billAutosave.schedule();
  return { doc: currentBill, editedDuringSave };
}

async function saveBill(opts = {}) {
  const run = async () => {
    const untilClean = Boolean(opts.untilClean) || (!opts.autosave && opts.refresh !== false);
    let last = null;
    for (let pass = 0; pass < 8; pass += 1) {
      last = await saveBillOnce(opts);
      if (!untilClean || !last?.editedDuringSave) break;
    }
    return last?.doc || currentBill;
  };
  const pending = billSaveChain.then(run, run);
  billSaveChain = pending.catch(() => {});
  return pending;
}

async function saveBillLatest() {
  billAutosave.cancel();
  return saveBill({ untilClean: true });
}

const billAutosave = Admin.createAutosave({
  isReady: () =>
    Boolean(
      currentBill &&
        !currentBill.unsaved &&
        currentBill.id &&
        billingEditView &&
        !billingEditView.hidden &&
        currentBill.status !== "void" &&
        billingCustomerSelect?.value &&
        billingVehicleSelect?.value
    ),
  save: () => saveBill({ autosave: true, refresh: false }),
  onSaving: (msg) => {
    if (msg) Admin.showBillingStatus(msg);
  },
  onError: (err) => Admin.showBillingStatus(err.message || "Save failed"),
});

function scheduleBillAutosave() {
  billEditGen += 1;
  billAutosave.schedule();
}

function updateActionButtons() {
  const doc = currentBill;
  const saveBtn = document.getElementById("btn-billing-save");
  const convertBtn = document.getElementById("btn-billing-convert");
  const openInvBtn = document.getElementById("btn-billing-open-invoice");
  const emailBtn = document.getElementById("btn-billing-email");
  const reviseBtn = document.getElementById("btn-billing-revise");
  const voidBtn = document.getElementById("btn-billing-void");
  const unvoidBtn = document.getElementById("btn-billing-unvoid");
  const deleteBtn = document.getElementById("btn-billing-delete");
  const addLineBtn = document.getElementById("btn-add-line");

  const linesEditable = canEditLines(doc);
  const quoteLocked =
    doc.kind === "quote" && (doc.status === "accepted" || doc.status === "invoiced");

  if (saveBtn) {
    if (doc.kind === "quote") {
      saveBtn.hidden = doc.status === "void";
      saveBtn.textContent = "Save changes";
      saveBtn.classList.toggle("primary", linesEditable);
      saveBtn.classList.toggle("ghost", !linesEditable);
    } else {
      // Invoices: always allow Save for payment updates (even when lines are locked).
      saveBtn.hidden = doc.status === "void";
      saveBtn.textContent = "Save";
      saveBtn.classList.add("primary");
      saveBtn.classList.remove("ghost");
    }
  }

  const unsaved = Boolean(doc.unsaved || !doc.id);
  // Draft / sent / accepted quotes can convert without waiting for email Accept.
  convertBtn.hidden = !(
    doc.kind === "quote" &&
    !unsaved &&
    !doc.invoiceId &&
    (doc.status === "draft" || doc.status === "sent" || doc.status === "accepted")
  );
  if (openInvBtn) {
    openInvBtn.hidden = !(
      doc.kind === "quote" &&
      doc.invoiceId &&
      doc.invoiceId !== doc.id
    );
  }
  if (reviseBtn) reviseBtn.hidden = !quoteLocked;
  const previewBtn = document.getElementById("btn-billing-preview");
  if (previewBtn) {
    previewBtn.hidden = doc.status === "void";
  }
  const jobBtn = document.getElementById("btn-billing-job");
  const canJob =
    !unsaved &&
    ((doc.kind === "quote" && (doc.status === "accepted" || doc.status === "invoiced")) ||
      (doc.kind === "invoice" && doc.status !== "void"));
  if (jobBtn) {
    jobBtn.hidden = !canJob;
    jobBtn.textContent = doc.jobId ? "Open job card" : "Create job card";
  }
  const reportBtn = document.getElementById("btn-billing-report");
  if (reportBtn) {
    const canReport = !unsaved && doc.kind === "invoice" && doc.status !== "void";
    reportBtn.hidden = !canReport;
    reportBtn.textContent = doc.reportId ? "Open report" : "Create report";
  }
  emailBtn.textContent = "Send email";
  emailBtn.hidden =
    unsaved ||
    doc.status === "void" ||
    (doc.kind === "quote" && (doc.status === "accepted" || doc.status === "invoiced"));
  emailBtn.classList.toggle("primary", !linesEditable || doc.status === "sent");
  emailBtn.classList.toggle("ghost", linesEditable && doc.status === "draft");
  voidBtn.hidden =
    Admin.isTechnician?.() ||
    unsaved ||
    doc.status === "void" ||
    doc.status === "invoiced" ||
    doc.status === "draft";
  if (unvoidBtn) {
    unvoidBtn.hidden =
      Admin.isTechnician?.() || unsaved || doc.status !== "void";
  }
  deleteBtn.hidden = doc.status !== "draft" && !unsaved;
  addLineBtn.hidden = !linesEditable;
  const tyreSearchLabel = document.getElementById("billing-tyre-search-label");
  if (tyreSearchLabel) tyreSearchLabel.hidden = !linesEditable;
  if (!linesEditable) {
    const tyreResults = document.getElementById("billing-tyre-results");
    if (tyreResults) {
      tyreResults.hidden = true;
      tyreResults.innerHTML = "";
    }
  }
  setDiscountFieldsEditable(linesEditable);
}

async function showList(opts = {}) {
  try {
    await billAutosave.flush();
  } catch {
    /* still leave the editor */
  }
  billAutosave.cancel();
  currentBill = null;
  if (opts.kind === "invoice" || opts.kind === "quote") listKind = opts.kind;
  if (opts.filter) listFilter = opts.filter;
  else if (opts.kind) listFilter = "all";
  if (opts.month) listMonth = String(opts.month);
  else if (opts.kind) listMonth = "";
  applyPartyOpts(opts);
  if (opts.kind) {
    if (billingSearch) billingSearch.value = "";
    resetBillingPartyFields();
  }
  billingEditView.hidden = true;
  billingListView.hidden = false;
  Admin.setSection(listKind === "invoice" ? "invoices" : "quotes");
  updateListChrome();
  Admin.setViewTitle(listTitle());
  try {
    await loadBillingList();
  } catch (err) {
    alert(err.message);
  }
}

billingSearch?.addEventListener("input", renderBillingList);
billingSearch?.addEventListener("search", renderBillingList);

billingCustomerSelect?.addEventListener("change", async () => {
  if (fillingBillForm || !canEditCustomer(currentBill)) return;
  const customerId = billingCustomerSelect.value;
  await loadCustomerDirectory();
  Admin.fillCustomerSelect(billingCustomerSelect, customerDirectory, customerId);
  Admin.fillVehicleSelect(billingVehicleSelect, selectedBillingCustomer(), "");
  syncBillingPartyFields();
  scheduleBillAutosave();
});
billingVehicleSelect?.addEventListener("change", () => {
  if (fillingBillForm || !canEditCustomer(currentBill)) return;
  syncBillingPartyFields();
  scheduleBillAutosave();
});

document.getElementById("billing-plate-find")?.addEventListener("input", onBillingPlateFindInput);
document.getElementById("billing-plate-find")?.addEventListener("search", onBillingPlateFindInput);
document.getElementById("billing-plate-find")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") event.preventDefault();
});
billingForm?.addEventListener("submit", (event) => event.preventDefault());

document.getElementById("billing-field-issuedAt")?.addEventListener("change", () => {
  if (!currentBill || currentBill.kind !== "invoice" || !canEditCustomer(currentBill)) return;
  scheduleBillAutosave();
});

document.getElementById("billing-wof-expiry")?.addEventListener("change", () => {
  if (!canEditCustomer(currentBill)) return;
  scheduleBillAutosave();
});
document.querySelectorAll("[data-wof-days]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (!canEditCustomer(currentBill)) return;
    const input = document.getElementById("billing-wof-expiry");
    if (!input) return;
    input.value = plusDays(Admin.todayIso(), Number(btn.dataset.wofDays) || 364);
    scheduleBillAutosave();
  });
});

document.getElementById("btn-billing-back").addEventListener("click", () => showList());

document.getElementById("billing-discount-incl")?.addEventListener("input", () => {
  renderTotals();
  scheduleBillAutosave();
});
document.getElementById("billing-discount-note")?.addEventListener("input", () => {
  renderTotals();
  scheduleBillAutosave();
});

document.getElementById("btn-add-line").addEventListener("click", () => {
  if (!canEditLines(currentBill)) return;
  lineRows.push(newLine());
  renderLines();
  scheduleBillAutosave();
});

document.getElementById("btn-billing-save").addEventListener("click", async () => {
  const btn = document.getElementById("btn-billing-save");
  try {
    if (btn) btn.disabled = true;
    Admin.showBillingStatus("Saving…");
    await saveBillLatest();
  } catch (err) {
    alert(err.message);
  } finally {
    if (btn) btn.disabled = false;
    updateActionButtons();
  }
});

document.getElementById("btn-billing-revise")?.addEventListener("click", async () => {
  if (!currentBill || currentBill.kind !== "quote") return;
  if (
    !confirm(
      `Create a new draft quote from ${currentBill.number}? The original stays as-is; you can edit the new one and send it.`
    )
  ) {
    return;
  }
  try {
    const doc = await Admin.api(`/api/billing/${currentBill.id}/revise`, {
      method: "POST",
      body: "{}",
    });
    await openDoc(doc.id);
    Admin.showBillingStatus(`${doc.number} created — edit and Save changes`);
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("btn-billing-preview")?.addEventListener("click", async () => {
  const btn = document.getElementById("btn-billing-preview");
  try {
    if (btn) btn.disabled = true;
    Admin.showBillingStatus("Saving…");
    await saveBillLatest();
    const doc = currentBill;
    if (!doc?.id || doc.status === "void") {
      throw new Error("Save this invoice or quote first.");
    }
    const params = new URLSearchParams();
    if (doc.viewToken) params.set("v", doc.viewToken);
    if (doc.kind === "quote" && doc.acceptToken) params.set("t", doc.acceptToken);
    params.set("preview", "1");
    const url = `${location.origin}/b/${doc.id}?${params.toString()}`;
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      throw new Error("Allow pop-ups to open the customer preview.");
    }
  } catch (err) {
    alert(err.message);
  } finally {
    if (btn) btn.disabled = false;
    updateActionButtons();
  }
});

document.getElementById("btn-billing-email").addEventListener("click", async () => {
  const btn = document.getElementById("btn-billing-email");
  try {
    Admin.showBillingStatus("Saving…");
    await saveBillLatest();
    if (!currentBill.customerEmail) {
      throw new Error("Add the customer email first.");
    }
    if (!Admin.confirmPublicCustomerLink("quote / invoice")) return;
    btn.disabled = true;
    btn.textContent = "Sending…";
    const result = await Admin.api(`/api/billing/${currentBill.id}/email`, {
      method: "POST",
      body: JSON.stringify({ baseUrl: location.origin }),
    });
    currentBill = result.doc || currentBill;
    fillForm(currentBill);
    const copyNote = Admin.workshopCopyMessage?.(result.workshopCopy) || "";
    Admin.showBillingStatus(`Email sent to ${result.to}${copyNote ? ` · ${copyNote}` : ""}`);
    alert(`Email sent to ${result.to}${copyNote ? `\n${copyNote}` : ""}`);
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
    updateActionButtons();
  }
});

document.getElementById("btn-billing-convert").addEventListener("click", async () => {
  if (!currentBill?.id) return;
  try {
    await billAutosave.flush();
    if (currentBill.status === "draft" || currentBill.status === "sent") {
      const ok = confirm(
        "Convert this quote to an invoice now?\n\nYou do not need to email the customer first. Use this when they already agreed (e.g. at the counter)."
      );
      if (!ok) return;
    }
    const invoice = await Admin.api(`/api/billing/${currentBill.id}/convert`, {
      method: "POST",
      body: "{}",
    });
    await openDoc(invoice.id);
    Admin.showBillingStatus(`${invoice.number} is now the invoice`);
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("btn-billing-open-invoice").addEventListener("click", async () => {
  if (currentBill?.invoiceId) await openDoc(currentBill.invoiceId);
});

document.getElementById("btn-billing-job")?.addEventListener("click", async () => {
  if (!currentBill) return;
  try {
    await billAutosave.flush();
    if (!currentBill.jobId) {
      const job = await Admin.api(`/api/jobs/from-quote/${currentBill.id}`, {
        method: "POST",
        body: "{}",
      });
      currentBill.jobId = job.id;
      updateActionButtons();
    }
    Admin.setSection("jobs");
    if (!window.DeaneJobs?.openJob) {
      throw new Error("Jobs page did not load. Refresh Admin and try Open job card again.");
    }
    await window.DeaneJobs.openJob(currentBill.jobId);
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("btn-billing-report")?.addEventListener("click", async () => {
  if (!currentBill || currentBill.kind !== "invoice") return;
  try {
    await billAutosave.flush();
    if (currentBill.reportId && window.DeaneAdmin?.openReport) {
      Admin.setSection("reports");
      await window.DeaneAdmin.openReport(currentBill.reportId);
      return;
    }
    const report = await Admin.api(`/api/reports/from-invoice/${currentBill.id}`, {
      method: "POST",
      body: "{}",
    });
    currentBill.reportId = report.id;
    updateActionButtons();
    Admin.setSection("reports");
    await window.DeaneAdmin.openReport(report.id);
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("btn-billing-void").addEventListener("click", async () => {
  if (!currentBill || !confirm("Void this document? It will stay in the list but cannot be used.")) {
    return;
  }
  billAutosave.cancel();
  try {
    currentBill = await Admin.api(`/api/billing/${currentBill.id}/void`, {
      method: "POST",
      body: "{}",
    });
    fillForm(currentBill);
    Admin.showBillingStatus("Voided");
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("btn-billing-unvoid")?.addEventListener("click", async () => {
  if (
    !currentBill ||
    !confirm(
      "Restore this voided document?\n\nIt will return to the normal list so you can edit the name, payments, and email again."
    )
  ) {
    return;
  }
  billAutosave.cancel();
  try {
    currentBill = await Admin.api(`/api/billing/${currentBill.id}/unvoid`, {
      method: "POST",
      body: "{}",
    });
    fillForm(currentBill);
    Admin.showBillingStatus("Restored from void");
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("btn-billing-delete").addEventListener("click", async () => {
  if (!currentBill) return;
  if (currentBill.unsaved || !currentBill.id) {
    billAutosave.cancel();
    currentBill = null;
    await showList();
    return;
  }
  if (!confirm("Delete this draft permanently?")) return;
  billAutosave.cancel();
  try {
    await Admin.api(`/api/billing/${currentBill.id}`, { method: "DELETE" });
    currentBill = null;
    await showList();
  } catch (err) {
    alert(err.message);
  }
});

document.querySelectorAll("[data-pay-method]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-pay-method]").forEach((other) => {
      other.classList.toggle("is-active", other === btn);
    });
    updatePaymentSummary();
  });
});

document.getElementById("btn-add-payment")?.addEventListener("click", async () => {
  if (currentBill?.kind !== "invoice") return;
  const method = requirePayMethod();
  if (!method) return;
  if (method === "Credits") {
    await applyCreditsAsPayment();
    return;
  }
  const due = invoiceBalanceDue();
  const amountEl = document.getElementById("billing-pay-amount");
  const typed = round2(Math.max(0, Number(amountEl?.value) || 0));
  if (typed > due + 0.009) {
    alert(`Only ${money(due)} is left to pay.`);
    return;
  }
  if (addPaymentRow(typed > 0 ? typed : due, method) && amountEl) amountEl.value = "";
});

document.getElementById("btn-add-deposit-30")?.addEventListener("click", () => {
  if (currentBill?.kind !== "invoice") return;
  const method = requirePayMethod();
  if (!method) return;
  if (method === "Credits") {
    alert("Use Cash or EFTPOS for a 30% deposit. Credits are whole $20 amounts only.");
    return;
  }
  const total = Number(currentBill.totals?.totalIncl) || invoiceTotalIncl();
  addPaymentRow(round2(total * 0.3), method);
});

window.addEventListener("beforeunload", () => {
  billAutosave.flush();
});
function onBillFormEdited() {
  if (fillingBillForm) return;
  scheduleBillAutosave();
}
billingForm?.addEventListener("input", onBillFormEdited);
billingForm?.addEventListener("change", onBillFormEdited);

/** Retail prices set incl GST (e.g. $288) cannot be stored exactly ex GST, so snap back to the whole dollar. */
function wholeDollarIncl(excl) {
  const incl = (Number(excl) || 0) * 1.15;
  const dollars = Math.round(incl);
  return dollars > 0 && Math.abs(incl - dollars) < 0.01 ? dollars : 0;
}

function tyreSaleSplit(sellExcl) {
  const incl = wholeDollarIncl(sellExcl);
  const priced = incl
    ? { unitPriceIncl: exclFromIncl(incl), gstInclUnit: incl }
    : { unitPriceIncl: round2(Math.max(0, Number(sellExcl) || 0)), gstInclUnit: 0 };
  const feeIncl = round2(TYRE_STEWARDSHIP_EXCL * 1.15);
  const fee = { unitPriceIncl: exclFromIncl(feeIncl), gstInclUnit: feeIncl };
  if (priced.gstInclUnit > feeIncl) {
    const tyreIncl = round2(priced.gstInclUnit - feeIncl);
    return { tyre: { unitPriceIncl: exclFromIncl(tyreIncl), gstInclUnit: tyreIncl }, fee };
  }
  return {
    tyre: {
      unitPriceIncl: round2(Math.max(0, Number(priced.unitPriceIncl) - TYRE_STEWARDSHIP_EXCL)),
      gstInclUnit: 0,
    },
    fee: { unitPriceIncl: TYRE_STEWARDSHIP_EXCL, gstInclUnit: 0 },
  };
}

function pairedFeeLine(tyreLine) {
  const feeId = tyreFeeLineIds.get(tyreLine?.id);
  if (feeId) {
    const linked = lineRows.find((row) => row.id === feeId);
    if (linked) return linked;
    tyreFeeLineIds.delete(tyreLine.id);
  }
  const index = lineRows.indexOf(tyreLine);
  const next = lineRows[index + 1];
  if (next && isStewardshipFeeLine(next)) return next;
  return null;
}

function syncCompanionQty(tyreLine, companion) {
  if (!companion) return;
  companion.qty = tyreLine.qty;
  const index = lineRows.indexOf(companion);
  const qtyInput = billingLinesEl?.querySelector(`tr[data-index="${index}"] [data-field="qty"]`);
  if (qtyInput) qtyInput.value = String(companion.qty);
  const totalCell = billingLinesEl?.querySelector(`tr[data-index="${index}"] .total`);
  if (totalCell) totalCell.textContent = money(lineAmounts(companion).totalIncl);
}

function syncTyreFeeQty(tyreLine) {
  syncCompanionQty(tyreLine, pairedFeeLine(tyreLine));
}

function pairedFitLine(tyreLine) {
  const fitId = tyreFitLineIds.get(tyreLine?.id);
  if (fitId) {
    const linked = lineRows.find((row) => row.id === fitId);
    if (linked) return linked;
    tyreFitLineIds.delete(tyreLine.id);
  }
  const index = lineRows.indexOf(tyreLine);
  return [lineRows[index + 1], lineRows[index + 2]].find((row) => row && isFittingLine(row)) || null;
}

function syncTyreFitQty(tyreLine) {
  syncCompanionQty(tyreLine, pairedFitLine(tyreLine));
}

let serviceStockRows = null;
let serviceStockDismissed = false;
let serviceStockOptionsReady = false;
let billingFilterLookup = null;
let billingFilterPlate = "";
let billingFilterVehicleId = "";
let billingFilterSeq = 0;
let billingFilterBusy = false;

function billingPlateNow() {
  const typed = String(document.getElementById("billing-plate-find")?.value || "").trim();
  const saved = String(billingInput("registration")?.value || currentBill?.registration || "").trim();
  return (typed || saved).toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function billingFilterHtml(result) {
  if (!result) return "";
  const vehicles = result.vehicles || [];
  const selected =
    vehicles.find((row) => row.id === (result.selectedId || billingFilterVehicleId)) ||
    (vehicles.length === 1 ? vehicles[0] : null);
  const picker =
    vehicles.length > 1
      ? `<div class="parts-guide-filters">${vehicles
          .map((row) => {
            const active = row.id === (selected?.id || "") ? " active" : "";
            return `<button type="button" class="ghost${active}" data-billing-filter-vehicle="${Admin.escapeAttr(
              row.id
            )}">${Admin.escapeHtml(row.label || row.model || "Vehicle")}</button>`;
          })
          .join("")}</div>`
      : "";
  if (!selected) {
    return `<h3>Filters for ${Admin.escapeHtml(result.plate)}</h3>${picker}<p class="muted small">Pick the year and engine that match this car.</p>`;
  }
  const oil = (selected.oil || [])
    .map((row) => {
      const stock = (row.stock || [])
        .map((hit) => `${hit.partNumber || hit.name} (${hit.supplier || "stock"}, ${Number(hit.qtyOnHand) || 0} on hand)`)
        .join("; ");
      return `Ryco ${row.ryco}${row.grade ? ` ${row.grade}` : ""}${stock ? ` → ${stock}` : " → no matching oil filter in stock"}`;
    })
    .join("<br>");
  const air = (selected.air || [])
    .map((row) => {
      const my = row.my2016 ? `My2016 ${row.my2016}` : "My2016 no match yet";
      const qty = row.stock ? `${Number(row.stock.qtyOnHand) || 0} in stock` : "";
      return `Ryco ${row.ryco || "—"} · ${my}${qty ? ` · ${qty}` : ""}`;
    })
    .join("<br>");
  const cabin = selected.cabinNotFitted
    ? "Not fitted"
    : (selected.cabin || [])
        .map((row) => {
          const my = row.my2016 ? `My2016 ${row.my2016}` : "My2016 no match yet";
          const qty = row.stock ? `${Number(row.stock.qtyOnHand) || 0} in stock` : "";
          return `Ryco ${row.ryco || "—"} · ${my}${qty ? ` · ${qty}` : ""}`;
        })
        .join("<br>") || "Ryco has no cabin filter listed.";
  const oilGrade = selected.oilGrade || result.oilGrade || "";
  const oilLitres = Number(selected.oilLitres || result.oilLitres) || 0;
  const otherGrades = (selected.oilGrades || result.oilGrades || []).filter((grade) => grade && grade !== oilGrade);
  const engineOil = oilGrade
    ? `${oilGrade}${oilLitres ? ` · ${oilLitres} L with filter` : ""}${
        otherGrades.length ? `<br><span class="muted small">Also listed: ${Admin.escapeHtml(otherGrades.join(", "))}</span>` : ""
      }`
    : "Navigator Pro has no engine oil listed.";
  return `<h3>Filters for ${Admin.escapeHtml(result.plate)}</h3>
    <p class="muted small">${Admin.escapeHtml(selected.label || "")}</p>
    ${picker}
    <p><strong>Engine oil</strong><br>${engineOil}</p>
    <p><strong>Oil filter</strong><br>${oil || "Ryco has no oil filter listed."}</p>
    <p><strong>Air filter</strong><br>${air || "Ryco has no air filter listed."}</p>
    <p><strong>Cabin filter</strong><br>${cabin}</p>`;
}

function preselectBillingOilFilter(result) {
  const select = document.getElementById("billing-service-filter");
  if (!select || select.value) return;
  const hits = result?.oilStock || [];
  const match = hits.find((row) => Number(row.qtyOnHand) > 0) || hits[0];
  if (match?.id && [...select.options].some((opt) => opt.value === match.id)) {
    select.value = match.id;
  }
}

function preselectBillingEngineOil(result) {
  const litresEl = document.getElementById("billing-service-litres");
  const litres = Number(result?.oilLitres) || 0;
  if (litresEl && litres > 0 && (!litresEl.value || Number(litresEl.value) === 4)) {
    litresEl.value = String(litres);
  }
  const select = document.getElementById("billing-service-oil");
  const grade = String(result?.oilGrade || "").toUpperCase();
  if (!select || select.value || !grade) return;
  const rows = serviceStockRows || [];
  const match = rows.find((row) => {
    if (row.category !== "engine_oil") return false;
    const text = `${row.name || ""} ${row.partNumber || ""}`.toUpperCase().replace(/\s+/g, "");
    return text.includes(grade.replace("-", "")) || text.includes(grade);
  });
  if (match?.id && [...select.options].some((opt) => opt.value === match.id)) {
    select.value = match.id;
  }
}

function renderBillingFilterLookup(message, bad) {
  const panel = document.getElementById("billing-filter-lookup");
  if (!panel) return;
  if (message) {
    panel.hidden = false;
    panel.innerHTML = `<p class="${bad ? "status-line error" : "muted small"}">${Admin.escapeHtml(message)}</p>`;
    return;
  }
  if (!billingFilterLookup) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }
  panel.hidden = false;
  panel.innerHTML = billingFilterHtml(billingFilterLookup);
  preselectBillingOilFilter(billingFilterLookup);
  preselectBillingEngineOil(billingFilterLookup);
}

async function refreshBillingFilterLookup(vehicleId) {
  const panel = document.getElementById("billing-filter-lookup");
  if (!panel) return;
  const plate = billingPlateNow();
  if (!plate || plate.length < 3) {
    billingFilterLookup = null;
    billingFilterPlate = "";
    billingFilterVehicleId = "";
    renderBillingFilterLookup();
    return;
  }
  const nextVehicle = String(vehicleId || billingFilterVehicleId || "");
  if (billingFilterLookup && billingFilterPlate === plate && (!nextVehicle || billingFilterLookup.selectedId === nextVehicle)) {
    renderBillingFilterLookup();
    return;
  }
  if (billingFilterBusy && billingFilterPlate === plate && !vehicleId) return;
  const seq = ++billingFilterSeq;
  billingFilterPlate = plate;
  billingFilterBusy = true;
  renderBillingFilterLookup("Looking up Navigator Pro for this plate…");
  try {
    const query = nextVehicle
      ? `/api/filter-lookup?plate=${encodeURIComponent(plate)}&vehicleId=${encodeURIComponent(nextVehicle)}`
      : `/api/filter-lookup?plate=${encodeURIComponent(plate)}`;
    const result = await Admin.api(query);
    if (seq !== billingFilterSeq) return;
    billingFilterLookup = result;
    billingFilterVehicleId = result.selectedId || nextVehicle;
    renderBillingFilterLookup();
  } catch (err) {
    if (seq !== billingFilterSeq) return;
    billingFilterLookup = null;
    renderBillingFilterLookup(err.message || "Could not look up filters for that plate.", true);
  } finally {
    if (seq === billingFilterSeq) billingFilterBusy = false;
  }
}

function stockUseLabel(item) {
  const name = String(item?.name || "").trim();
  const part = String(item?.partNumber || "").trim();
  const supplier = String(item?.supplier || "").trim();
  const bits = [name];
  if (part && !name.toLowerCase().includes(part.toLowerCase())) bits.push(part);
  if (supplier) bits.push(supplier);
  return bits.filter(Boolean).join(" · ");
}

function stockOnHandLabel(item) {
  const qty = Number(item?.qtyOnHand) || 0;
  const unit = item?.unit === "litre" ? " L" : "";
  return `${qty}${unit} on hand`;
}

function lineUsesStockCategory(line, rows, category) {
  const linked = rows.find((row) => row.id === String(line?.stockItemId || "").trim());
  if (linked?.category === category) return true;
  const text = String(line?.description || "");
  if (category === "oil_filter") return /oil filter/i.test(text);
  if (category === "engine_oil") {
    return /engine oil|机油|\d\s*w\s*[- ]?\s*\d{2}/i.test(text) && !/filter/i.test(text);
  }
  return false;
}

function fillServiceStockSelect(select, rows, placeholder) {
  if (!select) return;
  const current = select.value;
  select.innerHTML =
    `<option value="">${Admin.escapeHtml(placeholder)}</option>` +
    rows
      .map((row) => {
        const label = `${stockUseLabel(row)} · ${stockOnHandLabel(row)}`;
        return `<option value="${Admin.escapeAttr(row.id)}">${Admin.escapeHtml(label)}</option>`;
      })
      .join("");
  if (current && rows.some((row) => row.id === current)) select.value = current;
}

async function refreshServiceStockPrompt() {
  const panel = document.getElementById("billing-service-stock");
  if (!panel) return;
  const editable = canEditLines(currentBill);
  const needsService = lineRows.some((line) => lineNeedsServiceStock(line.description));
  if (!editable || !needsService || serviceStockDismissed) {
    panel.hidden = true;
    return;
  }
  if (!serviceStockRows) {
    try {
      const rows = await Admin.api("/api/inventory");
      serviceStockRows = Array.isArray(rows) ? rows : [];
    } catch {
      panel.hidden = true;
      return;
    }
  }
  const needOil = !lineRows.some((line) => lineUsesStockCategory(line, serviceStockRows, "engine_oil"));
  const needFilter = !lineRows.some((line) => lineUsesStockCategory(line, serviceStockRows, "oil_filter"));
  if (!needOil && !needFilter) {
    panel.hidden = true;
    return;
  }
  const oils = serviceStockRows
    .filter((row) => row.category === "engine_oil")
    .sort((a, b) => stockUseLabel(a).localeCompare(stockUseLabel(b)));
  const filters = serviceStockRows
    .filter((row) => row.category === "oil_filter")
    .sort((a, b) => stockUseLabel(a).localeCompare(stockUseLabel(b), undefined, { numeric: true }));
  if (!serviceStockOptionsReady) {
    fillServiceStockSelect(document.getElementById("billing-service-oil"), oils, "Choose oil");
    fillServiceStockSelect(document.getElementById("billing-service-filter"), filters, "Choose oil filter");
    serviceStockOptionsReady = true;
  }
  const oilField = document.getElementById("billing-service-oil-field");
  const litresField = document.getElementById("billing-service-litres-field");
  const filterField = document.getElementById("billing-service-filter-field");
  if (oilField) oilField.hidden = !needOil;
  if (litresField) litresField.hidden = !needOil;
  if (filterField) filterField.hidden = !needFilter;
  panel.hidden = false;
  preselectBillingOilFilter(billingFilterLookup);
  preselectBillingEngineOil(billingFilterLookup);
}

function includedStockLine(item, qty) {
  return newLine({
    description: stockUseLabel(item),
    qty,
    unitPriceIncl: 0,
    gstInclUnit: 0,
    stockItemId: item.id,
  });
}

function serviceStockInsertAt() {
  let at = 0;
  while (
    at < lineRows.length &&
    (lineIsHeadline(lineRows[at].description) || lineNeedsServiceStock(lineRows[at].description))
  ) {
    at += 1;
  }
  return at;
}

function addServiceStockLines() {
  const rows = serviceStockRows || [];
  const needOil = !document.getElementById("billing-service-oil-field")?.hidden;
  const needFilter = !document.getElementById("billing-service-filter-field")?.hidden;
  const oil = needOil ? rows.find((row) => row.id === document.getElementById("billing-service-oil")?.value) : null;
  const filter = needFilter
    ? rows.find((row) => row.id === document.getElementById("billing-service-filter")?.value)
    : null;
  if (!oil && !filter) {
    alert("Choose the engine oil, the oil filter, or both.");
    return;
  }
  let at = serviceStockInsertAt();
  if (oil) {
    const litres = Math.round((Number(document.getElementById("billing-service-litres")?.value) || 0) * 1000) / 1000;
    if (!(litres > 0)) {
      alert("Enter how many litres of oil were used.");
      return;
    }
    lineRows.splice(at, 0, includedStockLine(oil, litres));
    at += 1;
  }
  if (filter) lineRows.splice(at, 0, includedStockLine(filter, 1));
  renderLines();
  scheduleBillAutosave();
}

function pushBillLine(line) {
  const last = lineRows[lineRows.length - 1];
  const replaceBlank = last && !String(last.description || "").trim() && !(Number(last.unitPriceIncl) > 0);
  if (replaceBlank) lineRows.pop();
  lineRows.push(line);
}

/** Tyre, Tyrewise, and fitting lines whose incl-GST amounts add up to the website fitted price. */
function addTyreAtWebsitePrice({ description, stockItemId = "", invoice, fitted }) {
  if (!canEditLines(currentBill) || !invoice?.tyre) return;
  const line = newLine({
    description,
    qty: 1,
    unitPriceIncl: invoice.tyre.unitPriceIncl,
    gstInclUnit: invoice.tyre.gstInclUnit,
    stockItemId,
  });
  const feeLine = invoice.fee
    ? newLine({
        description: "Tyre stewardship fee",
        qty: 1,
        unitPriceIncl: invoice.fee.unitPriceIncl,
        gstInclUnit: invoice.fee.gstInclUnit,
      })
    : null;
  const fitLine = invoice.fitting
    ? newLine({
        description: TYRE_FITTING_DESC,
        qty: 1,
        unitPriceIncl: invoice.fitting.unitPriceIncl,
        gstInclUnit: invoice.fitting.gstInclUnit,
      })
    : null;
  pushBillLine(line);
  if (feeLine) {
    tyreFeeLineIds.set(line.id, feeLine.id);
    lineRows.push(feeLine);
  }
  if (fitLine) {
    tyreFitLineIds.set(line.id, fitLine.id);
    lineRows.push(fitLine);
  }
  renderLines();
  renderTotals();
  scheduleBillAutosave();
  const amount = Number(fitted) || Number(invoice.fittedIncl) || 0;
  if (amount > 0) {
    Admin.showBillingStatus(
      `Added at ${money(amount)} fitted — same as the website. That total is the tyre, the Tyrewise fee, and fitting.`
    );
  }
}

function addLineFromStock(item) {
  if (!canEditLines(currentBill)) return;
  const description = [item?.name, item?.partNumber].filter(Boolean).join(" ");
  if (item?.category === "tyre" && item.websiteTyre?.invoice) {
    addTyreAtWebsitePrice({
      description,
      stockItemId: item.id || "",
      invoice: item.websiteTyre.invoice,
      fitted: item.websiteTyre.fitted,
    });
    return;
  }
  const sell = Number(item?.sellPrice) || 0;
  const incl = wholeDollarIncl(sell);
  const split = item?.category === "tyre" ? tyreSaleSplit(sell) : null;
  const line = newLine({
    description,
    qty: 1,
    unitPriceIncl: split ? split.tyre.unitPriceIncl : incl ? exclFromIncl(incl) : sell,
    gstInclUnit: split ? split.tyre.gstInclUnit : incl,
    stockItemId: item?.id || "",
  });
  const feeLine = split
    ? newLine({
        description: "Tyre stewardship fee",
        qty: 1,
        unitPriceIncl: split.fee.unitPriceIncl,
        gstInclUnit: split.fee.gstInclUnit,
      })
    : null;
  pushBillLine(line);
  if (feeLine) {
    tyreFeeLineIds.set(line.id, feeLine.id);
    lineRows.push(feeLine);
  }
  renderLines();
  renderTotals();
  scheduleBillAutosave();
}

const billingTyreSearch = document.getElementById("billing-tyre-search");
const billingTyreResults = document.getElementById("billing-tyre-results");
let billingTyreTimer = 0;

function tyreChoiceMeta(row) {
  const where = row.workshopQty > 0 ? `Workshop ${row.workshopQty}` : row.supplierInStock ? "Supplier has it" : "Order in";
  return [row.loadSpeed, row.tier, row.special ? "Special" : "", where].filter(Boolean).join(" · ");
}

function renderTyreSizeChoices(data) {
  if (!billingTyreResults) return;
  const sizes = data?.sizes || [];
  billingTyreResults.hidden = false;
  if (!sizes.length) {
    billingTyreResults.innerHTML = `<p class="muted small stock-result-empty">No website price for that size yet.</p>`;
    return;
  }
  billingTyreResults.innerHTML = sizes
    .slice(0, 12)
    .map((size) => {
      const from = size.fromPrice ? ` · from ${money(size.fromPrice)}` : "";
      return `<button type="button" class="stock-result" data-tyre-size="${Admin.escapeAttr(size.size)}"><span><strong>${Admin.escapeHtml(size.size)}</strong><span class="muted small">${size.count} on the website${from}</span></span></button>`;
    })
    .join("");
  billingTyreResults.querySelectorAll("[data-tyre-size]").forEach((btn) => {
    btn.addEventListener("mousedown", (event) => {
      event.preventDefault();
      if (billingTyreSearch) billingTyreSearch.value = btn.dataset.tyreSize || "";
      runBillingTyreSearch();
    });
  });
}

function renderTyreChoices(data) {
  if (!billingTyreResults) return;
  const rows = data?.rows || [];
  if (!rows.length) {
    renderTyreSizeChoices(data);
    return;
  }
  billingTyreResults.hidden = false;
  billingTyreResults.innerHTML = rows
    .map((row, index) => {
      const name = [row.brand, row.pattern].filter(Boolean).join(" ");
      return `<button type="button" class="stock-result" data-tyre-pick="${index}">
        <span><strong>${Admin.escapeHtml(name)}</strong><span class="muted small">${Admin.escapeHtml(tyreChoiceMeta(row))}</span></span>
        <span class="stock-sell"><strong>${money(row.sellPrice)}</strong><span class="muted small">fitted, same as website</span></span>
      </button>`;
    })
    .join("");
  billingTyreResults.querySelectorAll("[data-tyre-pick]").forEach((btn) => {
    btn.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const row = rows[Number(btn.dataset.tyrePick)];
      if (!row?.invoice) return;
      const description = [row.size, row.brand, row.pattern, row.loadSpeed].filter(Boolean).join(" ");
      addTyreAtWebsitePrice({ description, invoice: row.invoice, fitted: row.sellPrice });
      if (billingTyreSearch) billingTyreSearch.value = "";
      billingTyreResults.hidden = true;
      billingTyreResults.innerHTML = "";
    });
  });
}

async function runBillingTyreSearch() {
  const q = String(billingTyreSearch?.value || "").trim();
  if (!billingTyreResults) return;
  if (q.length < 3) {
    billingTyreResults.hidden = true;
    billingTyreResults.innerHTML = "";
    return;
  }
  try {
    renderTyreChoices(await Admin.api(`/api/billing/tyre-prices?size=${encodeURIComponent(q)}`));
  } catch (err) {
    billingTyreResults.hidden = false;
    billingTyreResults.innerHTML = `<p class="muted small stock-result-empty">${Admin.escapeHtml(err.message || "Could not load website tyre prices.")}</p>`;
  }
}

billingTyreSearch?.addEventListener("input", () => {
  clearTimeout(billingTyreTimer);
  billingTyreTimer = setTimeout(runBillingTyreSearch, 220);
});
billingTyreSearch?.addEventListener("search", runBillingTyreSearch);

document.getElementById("billing-filter-lookup")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-billing-filter-vehicle]");
  if (!button) return;
  billingFilterVehicleId = button.dataset.billingFilterVehicle || "";
  billingFilterLookup = null;
  refreshBillingFilterLookup(billingFilterVehicleId);
});

document.getElementById("billing-service-stock-add")?.addEventListener("click", () => {
  addServiceStockLines();
});
document.getElementById("billing-service-stock-skip")?.addEventListener("click", () => {
  serviceStockDismissed = true;
  const panel = document.getElementById("billing-service-stock");
  if (panel) panel.hidden = true;
});

window.DeaneBilling = { showList, openDoc, createFromJob, addLineFromStock };
})();

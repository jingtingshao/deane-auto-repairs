const loginView = document.getElementById("login-view");
const app = document.getElementById("app");
const loginForm = document.getElementById("login-form");
const loginError = document.getElementById("login-error");
const listView = document.getElementById("list-view");
const editView = document.getElementById("edit-view");
const reportList = document.getElementById("report-list");
const reportSearch = document.getElementById("report-search");
const reportForm = document.getElementById("report-form");
const checklistEl = document.getElementById("checklist");
const actionsEl = document.getElementById("actions");
const saveStatus = document.getElementById("save-status");
const viewTitle = document.getElementById("view-title");
const vehiclePhotosEl = document.getElementById("vehicle-photos");
const photoInput = document.getElementById("photo-input");

function sentenceCase(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const lower = text.toLocaleLowerCase("en-NZ");
  return lower.charAt(0).toLocaleUpperCase("en-NZ") + lower.slice(1);
}

/** Keep in sync with data/names.js */
function capitalizeGivenName(value) {
  return String(value || "").replace(/[A-Za-zÀ-ÿ]+/g, (word) => {
    const lower = word.toLocaleLowerCase("en-NZ");
    return lower.charAt(0).toLocaleUpperCase("en-NZ") + lower.slice(1);
  });
}

function uppercaseFamilyName(value) {
  return String(value || "").toLocaleUpperCase("en-NZ");
}

function capitalizeVehicleDescription(value) {
  return capitalizeGivenName(value);
}

function formatFullCustomerName(value) {
  const raw = String(value || "");
  const trailing = raw.match(/\s+$/)?.[0] || "";
  const body = trailing ? raw.slice(0, -trailing.length) : raw;
  if (!body) return raw;
  const parts = body.split(/(\s+)/);
  const wordIndexes = [];
  parts.forEach((part, index) => {
    if (part && !/^\s+$/.test(part)) wordIndexes.push(index);
  });
  if (!wordIndexes.length) return raw;
  if (wordIndexes.length === 1) {
    parts[wordIndexes[0]] = capitalizeGivenName(parts[wordIndexes[0]]);
  } else {
    const lastIndex = wordIndexes.pop();
    wordIndexes.forEach((index) => {
      parts[index] = capitalizeGivenName(parts[index]);
    });
    parts[lastIndex] = uppercaseFamilyName(parts[lastIndex]);
  }
  return parts.join("") + trailing;
}

function applyLiveTransform(input, transform) {
  if (!input) return;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  const next = transform(input.value);
  if (next === input.value) return;
  input.value = next;
  try {
    input.setSelectionRange(start, end);
  } catch {
    /* some input types do not support selection */
  }
}

function sentenceCaseLive(value) {
  const raw = String(value || "");
  const match = raw.match(/^(\s*)(.*?)(\s*)$/);
  if (!match) return raw;
  const [, lead, body, trail] = match;
  if (!body) return raw;
  const lower = body.toLocaleLowerCase("en-NZ");
  return lead + lower.charAt(0).toLocaleUpperCase("en-NZ") + lower.slice(1) + trail;
}

let current = null;
let checklistMeta = null;
let reportDocs = [];
let reportCustomerDirectory = [];
let staffSession = { role: "admin", username: "admin" };
const reportCustomerSelect = document.getElementById("report-customer-id");
const reportVehicleSelect = document.getElementById("report-vehicle-id");

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(path, { ...options, headers, credentials: "include" });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    showLogin();
    throw new Error(data.error || "Please sign in again.");
  }
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

function showStatus(msg) {
  saveStatus.hidden = false;
  saveStatus.textContent = msg;
  setTimeout(() => {
    saveStatus.hidden = true;
  }, 2500);
}

function avatarLabel(role, username) {
  if (role === "technician") return String(username || "").slice(-2).toUpperCase() || "T";
  return "DA";
}

function applyStaffSession(data = {}) {
  staffSession = {
    role: data.role === "technician" ? "technician" : "admin",
    username: String(data.username || (data.role === "technician" ? "" : "admin")).trim() || "admin",
  };
  document.body.dataset.role = staffSession.role;
  const logoutBtn = document.getElementById("btn-logout");
  if (logoutBtn) {
    logoutBtn.textContent = avatarLabel(staffSession.role, staffSession.username);
    logoutBtn.title = `Signed in as ${staffSession.username}. Sign out`;
  }
}

function homeSection() {
  return staffSession.role === "technician" ? "calendar" : "dashboard";
}

function isTechnician() {
  return staffSession.role === "technician";
}

function showApp() {
  loginView.hidden = true;
  app.hidden = false;
  window.DeaneBookingAlerts?.start?.();
}

let deviceChallengeId = "";

function showPasswordLogin() {
  const loginFormEl = document.getElementById("login-form");
  const deviceForm = document.getElementById("device-verify-form");
  if (loginFormEl) loginFormEl.hidden = false;
  if (deviceForm) deviceForm.hidden = true;
  deviceChallengeId = "";
  const codeInput = document.getElementById("device-code");
  if (codeInput) codeInput.value = "";
  const deviceError = document.getElementById("device-verify-error");
  if (deviceError) deviceError.hidden = true;
}

function showDeviceVerify(data) {
  const loginFormEl = document.getElementById("login-form");
  const deviceForm = document.getElementById("device-verify-form");
  if (loginFormEl) loginFormEl.hidden = true;
  if (deviceForm) deviceForm.hidden = false;
  deviceChallengeId = String(data?.challengeId || "");
  const hint = document.getElementById("device-verify-hint");
  if (hint) {
    const email = data?.emailHint || "the workshop email";
    hint.textContent = `This computer is new. We sent a 6-digit code to ${email}. Enter it below to finish signing in.`;
  }
  const codeInput = document.getElementById("device-code");
  if (codeInput) {
    codeInput.value = "";
    codeInput.focus();
  }
}

function showLogin() {
  window.DeaneBookingAlerts?.stop?.();
  loginView.hidden = false;
  app.hidden = true;
  document.body.removeAttribute("data-role");
  staffSession = { role: "admin", username: "admin" };
  const pinInput = document.getElementById("pin");
  const userInput = document.getElementById("username");
  if (pinInput) pinInput.value = "";
  if (userInput) userInput.value = "";
  showPasswordLogin();
}

async function enterAppAfterLogin(data) {
  applyStaffSession(data);
  showApp();
  if (data.role === "technician") {
    setSection("calendar");
    window.DeaneCalendar?.showList?.();
  } else {
    setSection("dashboard");
    await window.DeaneDashboard?.load?.();
  }
}

function todayOverline() {
  return new Intl.DateTimeFormat("en-NZ", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Pacific/Auckland",
  })
    .format(new Date())
    .toUpperCase();
}

function setOverline(text) {
  const el = document.getElementById("view-overline");
  if (el) el.textContent = text || "";
}

function setSection(name) {
  if (name === "billing") name = "quotes";
  if (isTechnician() && (name === "dashboard" || name === "referrals" || name === "sms_inbox" || name === "supplier_invoices" || name === "suppliers" || name === "reorder" || name === "stock" || name === "tyre_prices" || name === "cash_expenses")) {
    name = "calendar";
  }
  const dashboardSection = document.getElementById("dashboard-section");
  const reportsSection = document.getElementById("reports-section");
  const billingSection = document.getElementById("billing-section");
  const customersSection = document.getElementById("customers-section");
  const referralsSection = document.getElementById("referrals-section");
  const smsInboxSection = document.getElementById("sms-inbox-section");
  const jobsSection = document.getElementById("jobs-section");
  const calendarSection = document.getElementById("calendar-section");
  const supplierInvoicesSection = document.getElementById("supplier-invoices-section");
  const suppliersSection = document.getElementById("suppliers-section");
  const partsGuideSection = document.getElementById("parts-guide-section");
  const batteryFinderSection = document.getElementById("battery-finder-section");
  const filterFinderSection = document.getElementById("filter-finder-section");
  const reorderSection = document.getElementById("reorder-section");
  const stockSection = document.getElementById("stock-section");
  const tyrePricesSection = document.getElementById("tyre-prices-section");
  const cashExpensesSection = document.getElementById("cash-expenses-section");
  const btnNew = document.getElementById("btn-new");
  const billingOpen = name === "quotes" || name === "invoices";
  if (app) app.dataset.section = name;
  if (dashboardSection) dashboardSection.hidden = name !== "dashboard";
  if (reportsSection) reportsSection.hidden = name !== "reports";
  if (billingSection) billingSection.hidden = !billingOpen;
  if (customersSection) customersSection.hidden = name !== "customers";
  if (referralsSection) referralsSection.hidden = name !== "referrals";
  if (smsInboxSection) smsInboxSection.hidden = name !== "sms_inbox";
  if (jobsSection) jobsSection.hidden = name !== "jobs";
  if (calendarSection) calendarSection.hidden = name !== "calendar";
  if (supplierInvoicesSection) supplierInvoicesSection.hidden = name !== "supplier_invoices";
  if (suppliersSection) suppliersSection.hidden = name !== "suppliers";
  if (partsGuideSection) partsGuideSection.hidden = name !== "parts_guide";
  if (batteryFinderSection) batteryFinderSection.hidden = name !== "battery_finder";
  if (filterFinderSection) filterFinderSection.hidden = name !== "filter_finder";
  if (reorderSection) reorderSection.hidden = name !== "reorder";
  if (stockSection) stockSection.hidden = name !== "stock";
  if (tyrePricesSection) tyrePricesSection.hidden = name !== "tyre_prices";
  if (cashExpensesSection) cashExpensesSection.hidden = name !== "cash_expenses";
  if (btnNew) {
    if (
      name === "supplier_invoices" ||
      name === "suppliers" ||
      name === "parts_guide" ||
      name === "battery_finder" ||
      name === "filter_finder" ||
      name === "reorder" ||
      name === "stock" ||
      name === "tyre_prices" ||
      name === "calendar" ||
      name === "sms_inbox" ||
      name === "referrals" ||
      name === "cash_expenses"
    ) {
      btnNew.hidden = true;
    } else {
      btnNew.hidden = false;
      btnNew.textContent = "+ New customer";
    }
  }
  const navMap = {
    dashboard: "nav-dashboard",
    reports: "nav-reports",
    quotes: "nav-quotes",
    invoices: "nav-invoices",
    customers: "nav-customers",
    referrals: "nav-referrals",
    sms_inbox: "nav-sms-inbox",
    jobs: "nav-jobs",
    calendar: "nav-calendar",
    supplier_invoices: "nav-supplier-invoices",
    suppliers: "nav-suppliers",
    parts_guide: "nav-parts-guide",
    battery_finder: "nav-battery",
    filter_finder: "nav-filter",
    reorder: "nav-reorder",
    stock: "nav-stock",
    tyre_prices: "nav-tyre-prices",
    cash_expenses: "nav-cash-expenses",
  };
  Object.entries(navMap).forEach(([section, id]) => {
    document.getElementById(id)?.classList.toggle("active", name === section);
  });
  if (name === "reports") {
    setOverline("SERVICE REPORTS");
    if (listView && !listView.hidden) viewTitle.textContent = "Reports";
  }
  if (name === "dashboard") {
    setOverline(todayOverline());
    if (viewTitle) viewTitle.innerHTML = "Today in the <em>workshop.</em>";
    window.DeaneDashboard?.load?.();
  }
  if (name === "quotes") {
    setOverline("QUOTES");
    viewTitle.textContent = "Quotes";
  }
  if (name === "invoices") {
    setOverline("INVOICES");
    viewTitle.textContent = "Invoices";
  }
  if (name === "jobs") setOverline("JOB BOARD");
  if (name === "calendar") {
    setOverline("CALENDAR");
    viewTitle.textContent = "Workshop calendar";
  }
  if (name === "supplier_invoices") {
    setOverline("PARTS INVOICES");
    viewTitle.textContent = "Supplier invoices";
  }
  if (name === "suppliers") {
    setOverline("SUPPLIERS");
    viewTitle.textContent = "Suppliers";
  }
  if (name === "parts_guide") {
    setOverline("PARTS GUIDE");
    viewTitle.textContent = "Where to buy parts";
    window.DeanePartsGuide?.show?.();
  }
  if (name === "battery_finder") {
    setOverline("BATTERY");
    viewTitle.textContent = "Find the right battery";
    window.DeaneBatteryFinder?.show?.();
  }
  if (name === "filter_finder") {
    setOverline("FILTER");
    viewTitle.textContent = "Find the right filters";
    window.DeaneFilterFinder?.show?.();
  }
  if (name === "reorder") {
    setOverline("TO ORDER");
    viewTitle.textContent = "What to order";
    window.DeaneReorder?.show?.();
  }
  if (name === "stock") {
    setOverline("STOCK");
    viewTitle.textContent = "Workshop stock";
    window.DeaneInventory?.show?.();
  }
  if (name === "tyre_prices") {
    setOverline("TYRE PRICES");
    viewTitle.textContent = "Tyre prices";
    window.DeaneTyrePrices?.show?.();
  }
  if (name === "cash_expenses") {
    setOverline("CASH OUT");
    viewTitle.textContent = "Cash expenses";
    window.DeaneCashExpenses?.show?.();
  }
  if (name === "customers") {
    setOverline("CUSTOMERS");
    viewTitle.textContent = "Customers";
  }
  if (name === "referrals") {
    setOverline("REFERRALS");
    viewTitle.textContent = "Referral program";
  }
  if (name === "sms_inbox") {
    setOverline("SMS INBOX");
    viewTitle.textContent = "SMS Inbox";
  }
}

function confirmPublicCustomerLink(kind) {
  const origin = location.origin;
  if (!/localhost|127\.0\.0\.1/i.test(origin)) return true;
  return confirm(
    `This ${kind} link is ${origin}, which only works on this computer.\n\n` +
      "The customer cannot open it on their phone until the workshop app is hosted on a public website.\n\n" +
      "Send / copy anyway?"
  );
}

function formatDateShort(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const iso = raw.slice(0, 10);
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return iso || raw;
  return new Intl.DateTimeFormat("en-NZ", {
    timeZone: "Pacific/Auckland",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).format(d);
}

function formatDateTimeShort(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return formatDateShort(raw);
  const date = formatDateShort(raw);
  const time = new Intl.DateTimeFormat("en-NZ", {
    timeZone: "Pacific/Auckland",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return `${date} ${time}`;
}

function workshopCopyMessage(workshopCopy) {
  if (!workshopCopy || workshopCopy.skipped) return "";
  if (workshopCopy.ok) {
    const to = Array.isArray(workshopCopy.to)
      ? workshopCopy.to.join(", ")
      : workshopCopy.to || "workshop";
    return `Copy emailed to ${to}`;
  }
  if (workshopCopy.error) {
    return `Workshop copy failed: ${workshopCopy.error}`;
  }
  return "";
}

window.DeaneAdmin = {
  api,
  showStatus,
  escapeHtml,
  escapeAttr,
  setSection,
  confirmPublicCustomerLink,
  workshopCopyMessage,
  formatDateShort,
  formatDateTimeShort,
  sentenceCase,
  capitalizeGivenName,
  uppercaseFamilyName,
  capitalizeVehicleDescription,
  formatFullCustomerName,
  applyLiveTransform,
  sentenceCaseLive,
  NZ_TZ: "Pacific/Auckland",
  todayIso() {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Pacific/Auckland",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  },
  createAutosave({ delay = 30000, isReady, save, onSaving, onError }) {
    let timer = null;
    let inflight = null;
    let queued = false;

    async function run() {
      timer = null;
      if (!isReady()) return;
      if (inflight) {
        queued = true;
        return;
      }
      onSaving?.("Saving…");
      inflight = Promise.resolve()
        .then(() => save())
        .finally(() => {
          inflight = null;
          if (queued) {
            queued = false;
            if (isReady()) schedule();
          }
        });
      try {
        await inflight;
      } catch (err) {
        onError?.(err);
      }
    }

    function schedule() {
      if (!isReady()) return;
      clearTimeout(timer);
      timer = setTimeout(run, delay);
    }

    async function flush() {
      clearTimeout(timer);
      timer = null;
      if (!isReady()) return;
      if (inflight) await inflight;
      if (!isReady()) return;
      await run();
    }

    function cancel() {
      clearTimeout(timer);
      timer = null;
      queued = false;
    }

    return { schedule, flush, cancel };
  },
  customerVehicles(row) {
    if (Array.isArray(row?.vehicles) && row.vehicles.length) return row.vehicles;
    if (Array.isArray(row?.registrations) && row.registrations.length) {
      return row.registrations.map((p) => ({
        id: "",
        registration: String(p || "").trim(),
        vehicle: row.vehicle || "",
      }));
    }
    const plate = String(row?.registration || "").trim();
    return plate ? [{ id: "", registration: plate, vehicle: row?.vehicle || "" }] : [];
  },
  customerById(directory, customerId) {
    const id = String(customerId || "").trim();
    if (!id) return null;
    const rows = (directory || []).filter(
      (row) => String(row?.customerId || row?.id || "") === id
    );
    if (!rows.length) return null;
    const vehicles = [];
    const seen = new Set();
    for (const row of rows) {
      for (const vehicle of this.customerVehicles(row)) {
        const key =
          String(vehicle.registration || "")
            .toUpperCase()
            .replace(/[\s-]/g, "") || String(vehicle.id || "");
        if (!key || seen.has(key)) continue;
        seen.add(key);
        vehicles.push({ ...vehicle });
      }
    }
    return {
      ...rows[0],
      vehicles,
      registrations: vehicles.map((v) => v.registration).filter(Boolean),
      registration: vehicles.map((v) => v.registration).filter(Boolean).join(", "),
    };
  },
  matchCustomer(directory, doc) {
    const list = directory || [];
    if (!doc) return null;
    const linked = (row) =>
      row ? this.customerById(list, row.customerId || row.id) || row : null;
    const id = String(doc.customerId || "").trim();
    if (id) {
      const byId = this.customerById(list, id);
      if (byId) return byId;
    }
    const plate = String(doc.registration || "")
      .toUpperCase()
      .replace(/[\s-]/g, "");
    if (plate) {
      const byPlate = list.find((row) =>
        this.customerVehicles(row).some(
          (v) =>
            String(v.registration || "")
              .toUpperCase()
              .replace(/[\s-]/g, "") === plate
        )
      );
      if (byPlate) return linked(byPlate);
    }
    const name = String(doc.customerName || "").trim().toLowerCase();
    const email = String(doc.customerEmail || "").trim().toLowerCase();
    // Email alone is too weak (shared inboxes) — require the same display name too.
    if (email && name) {
      const byEmailName = list.find((row) => {
        const rowEmail = String(row.customerEmail || "").trim().toLowerCase();
        const rowName = String(
          [row.firstName, row.lastName].filter(Boolean).join(" ") || row.customerName || ""
        )
          .trim()
          .toLowerCase();
        return rowEmail === email && rowName === name;
      });
      if (byEmailName) return linked(byEmailName);
    }
    if (name) {
      const matches = list.filter((row) => {
        const rowName = String(
          [row.firstName, row.lastName].filter(Boolean).join(" ") || row.customerName || ""
        )
          .trim()
          .toLowerCase();
        return rowName === name;
      });
      const ids = new Set(matches.map((row) => String(row.customerId || row.id || "")));
      if (ids.size === 1) return linked(matches[0]);
    }
    return null;
  },
  sameParty(row, doc) {
    if (!row || !doc) return false;
    const plate = String(doc.registration || "")
      .toUpperCase()
      .replace(/[\s-]/g, "");
    const plateHit =
      Boolean(plate) &&
      this.customerVehicles(row).some(
        (v) =>
          String(v.registration || "")
            .toUpperCase()
            .replace(/[\s-]/g, "") === plate
      );
    const docName = String(doc.customerName || "").trim().toLowerCase();
    const rowName = String(
      [row.firstName, row.lastName].filter(Boolean).join(" ") || row.customerName || ""
    )
      .trim()
      .toLowerCase();
    const nameHit = Boolean(docName && rowName && docName === rowName);
    const id = String(doc.customerId || "").trim();
    const idHit = Boolean(id && (row.customerId === id || row.id === id));
    // Id alone is not enough if the form name was changed to someone else.
    if (idHit) return nameHit || plateHit || (!docName && !plate);
    return plateHit || nameHit;
  },
  fillCustomerSelect(selectEl, directory, selectedId = "") {
    if (!selectEl) return;
    const current = String(selectedId || "");
    // Rebuilding hundreds of <option>s on every open was a big part of invoice lag.
    if (selectEl._deaneDirectory === directory && selectEl.options.length > 1) {
      selectEl.value = current;
      if (selectEl.value !== current) selectEl.selectedIndex = 0;
      return;
    }
    const grouped = new Map();
    for (const row of directory || []) {
      const id = String(row?.customerId || "").trim();
      if (!id) continue;
      let entry = grouped.get(id);
      if (!entry) {
        entry = {
          row,
          plates: [],
          seen: new Set(),
        };
        grouped.set(id, entry);
      }
      for (const vehicle of this.customerVehicles(row)) {
        const plate = String(vehicle.registration || "").trim().toUpperCase();
        if (!plate || entry.seen.has(plate)) continue;
        entry.seen.add(plate);
        entry.plates.push(plate);
      }
    }
    const options = [...grouped.entries()]
      .map(([id, entry]) => {
        const row = entry.row;
        const labelName =
          [row.firstName, row.lastName].filter(Boolean).join(" ") ||
          row.customerName;
        const plateLabel =
          entry.plates.length <= 1
            ? entry.plates[0] || ""
            : `${entry.plates[0]} +${entry.plates.length - 1}`;
        const seq = Number(row.customerSeq || row.dailySeq) || 0;
        const label = [seq || "", labelName || "Customer", plateLabel]
          .filter(Boolean)
          .join(" · ");
        const sel = id === current ? " selected" : "";
        return {
          name: String(row.customerName || ""),
          html: `<option value="${escapeAttr(id)}"${sel}>${escapeHtml(label)}</option>`,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((row) => row.html)
      .join("");
    selectEl.innerHTML = `<option value="">Select customer…</option>${options}`;
    selectEl._deaneDirectory = directory;
    selectEl.value = current;
  },
  fillVehicleSelect(selectEl, row, selectedId = "") {
    if (!selectEl) return;
    const vehicles = this.customerVehicles(row);
    const current = String(selectedId || "");
    const currentKey = current.toUpperCase().replace(/[\s-]/g, "");
    const match = current
      ? vehicles.find((v) => {
          const id = v.id || v.registration;
          const plate = String(v.registration || "")
            .toUpperCase()
            .replace(/[\s-]/g, "");
          return id === current || v.registration === current || (currentKey && plate === currentKey);
        })
      : null;
    const selectedValue = match ? match.id || match.registration : "";
    const options = vehicles
      .map((v) => {
        const id = v.id || v.registration;
        const label = [v.registration, v.vehicle].filter(Boolean).join(" · ");
        const sel = selectedValue && id === selectedValue ? " selected" : "";
        return `<option value="${escapeAttr(id)}"${sel}>${escapeHtml(label || "Vehicle")}</option>`;
      })
      .join("");
    selectEl.innerHTML = `<option value="">Select vehicle…</option>${options}`;
    selectEl.value = selectedValue;
  },
  applyPartyToForm(form, row, vehicle) {
    if (!form) return;
    const set = (name, value) => {
      const el = form.elements.namedItem(name);
      if (el) el.value = String(value || "");
    };
    if (!row || !(row.customerId || row.customerName)) {
      set("customerId", "");
      set("customerName", "");
      set("customerEmail", "");
      set("customerPhone", "");
      set("vehicleId", "");
      set("registration", "");
      set("vehicle", "");
      return;
    }
    set("customerId", row.customerId || row.id || "");
    set(
      "customerName",
      formatFullCustomerName(
        [row.firstName, row.lastName].filter(Boolean).join(" ") || row.customerName || ""
      )
    );
    set("customerEmail", row.customerEmail);
    set("customerPhone", row.customerPhone);
    if (vehicle) {
      set("vehicleId", vehicle.id || vehicle.registration || "");
      set("registration", String(vehicle.registration || "").toUpperCase());
      set("vehicle", capitalizeVehicleDescription(vehicle.vehicle || ""));
    } else {
      set("vehicleId", "");
      set("registration", "");
      set("vehicle", "");
    }
  },
  setViewTitle(text) {
    viewTitle.textContent = text;
  },
  showBillingStatus(msg) {
    const el = document.getElementById("billing-save-status");
    if (!el) return;
    el.hidden = false;
    el.textContent = msg;
    setTimeout(() => {
      el.hidden = true;
    }, 2500);
  },
  isTechnician,
  staffRole() {
    return staffSession.role;
  },
  staffUsername() {
    return staffSession.username;
  },
};

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginError.hidden = true;
  const username = document.getElementById("username")?.value.trim() || "";
  const value = document.getElementById("pin").value.trim();
  const submitBtn = loginForm.querySelector('button[type="submit"]');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Signing in…";
  }
  try {
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ username, password: value, pin: value }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 429) {
      throw new Error(data.error || "Too many sign-in attempts. Try again later.");
    }
    if (res.status === 401) {
      throw new Error(data.error || "Wrong username or password");
    }
    if (!res.ok) {
      throw new Error(data.error || `Server error (${res.status}). Is npm start running?`);
    }
    if (data.requiresDeviceCode) {
      showDeviceVerify(data);
      return;
    }
    await enterAppAfterLogin(data);
  } catch (err) {
    loginError.hidden = false;
    const msg = err instanceof Error ? err.message : String(err);
    loginError.textContent = /Failed to fetch|NetworkError|Load failed/i.test(msg)
      ? "Cannot reach server. In the project folder run: npm start — then open http://localhost:5173/admin/"
      : msg;
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Sign in";
    }
  }
});

document.getElementById("device-verify-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const deviceError = document.getElementById("device-verify-error");
  if (deviceError) deviceError.hidden = true;
  const code = document.getElementById("device-code")?.value.trim() || "";
  const form = document.getElementById("device-verify-form");
  const submitBtn = form?.querySelector('button[type="submit"]');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Verifying…";
  }
  try {
    const res = await fetch("/api/admin/login/verify-device", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ challengeId: deviceChallengeId, code }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Wrong code");
    showPasswordLogin();
    await enterAppAfterLogin(data);
  } catch (err) {
    if (deviceError) {
      deviceError.hidden = false;
      deviceError.textContent = err instanceof Error ? err.message : String(err);
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Verify and sign in";
    }
  }
});

document.getElementById("device-resend")?.addEventListener("click", async () => {
  const deviceError = document.getElementById("device-verify-error");
  if (deviceError) deviceError.hidden = true;
  const btn = document.getElementById("device-resend");
  if (btn) btn.disabled = true;
  try {
    const res = await fetch("/api/admin/login/resend-device", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ challengeId: deviceChallengeId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not resend");
    if (deviceError) {
      deviceError.hidden = false;
      deviceError.textContent = `Code sent again to ${data.emailHint || "workshop email"}.`;
    }
  } catch (err) {
    if (deviceError) {
      deviceError.hidden = false;
      deviceError.textContent = err instanceof Error ? err.message : String(err);
    }
  } finally {
    if (btn) btn.disabled = false;
  }
});

document.getElementById("device-cancel")?.addEventListener("click", () => {
  showPasswordLogin();
});

document.getElementById("btn-logout").addEventListener("click", async () => {
  try {
    await fetch("/api/admin/logout", { method: "POST", credentials: "include" });
  } catch {
    /* still sign out locally */
  }
  showLogin();
});

document.getElementById("sidebar-brand")?.addEventListener("click", () => {
  setSection(homeSection());
  if (isTechnician()) window.DeaneCalendar?.showList?.();
});

document.getElementById("nav-dashboard")?.addEventListener("click", () => {
  setSection("dashboard");
});

document.getElementById("btn-search")?.addEventListener("click", () => {
  setSection("customers");
  viewTitle.textContent = "Customers";
  window.DeaneCustomers?.showList?.();
  document.getElementById("customers-search")?.focus();
});

document.getElementById("nav-reports").addEventListener("click", async () => {
  setSection("reports");
  if (editView.hidden) {
    viewTitle.textContent = "Reports";
    await loadList();
  } else {
    viewTitle.textContent = current?.jobNumber || "Reports";
  }
});

document.getElementById("nav-jobs")?.addEventListener("click", () => {
  setSection("jobs");
  window.DeaneJobs?.showList();
});

document.getElementById("nav-calendar")?.addEventListener("click", () => {
  setSection("calendar");
  window.DeaneCalendar?.showList();
});

document.getElementById("nav-supplier-invoices")?.addEventListener("click", () => {
  setSection("supplier_invoices");
  window.DeaneSupplierInvoices?.showList?.();
});

document.getElementById("nav-suppliers")?.addEventListener("click", () => {
  setSection("suppliers");
  window.DeaneSuppliers?.showList?.();
});

document.getElementById("nav-parts-guide")?.addEventListener("click", () => {
  setSection("parts_guide");
});

document.getElementById("nav-battery")?.addEventListener("click", () => {
  setSection("battery_finder");
});

document.getElementById("nav-filter")?.addEventListener("click", () => {
  setSection("filter_finder");
});

document.getElementById("nav-reorder")?.addEventListener("click", () => {
  setSection("reorder");
});

document.getElementById("nav-stock")?.addEventListener("click", () => {
  setSection("stock");
});

document.getElementById("nav-tyre-prices")?.addEventListener("click", () => {
  setSection("tyre_prices");
});

document.getElementById("nav-quotes")?.addEventListener("click", () => {
  setSection("quotes");
  window.DeaneBilling?.showList({ kind: "quote", filter: "all" });
});

document.getElementById("nav-invoices")?.addEventListener("click", () => {
  setSection("invoices");
  window.DeaneBilling?.showList({ kind: "invoice", filter: "all" });
});

document.getElementById("nav-cash-expenses")?.addEventListener("click", () => {
  setSection("cash_expenses");
});

document.getElementById("nav-customers")?.addEventListener("click", () => {
  setSection("customers");
  viewTitle.textContent = "Customers";
  if (window.DeaneCustomers?.showList) {
    window.DeaneCustomers.showList();
  }
});

document.getElementById("nav-referrals")?.addEventListener("click", () => {
  setSection("referrals");
  window.DeaneReferrals?.showList?.();
});

document.getElementById("nav-sms-inbox")?.addEventListener("click", () => {
  setSection("sms_inbox");
  window.DeaneSmsInbox?.showList?.();
});

document.getElementById("btn-back").addEventListener("click", async () => {
  try {
    await reportAutosave.flush();
  } catch {
    /* still leave the editor */
  }
  reportAutosave.cancel();
  current = null;
  editView.hidden = true;
  listView.hidden = false;
  viewTitle.textContent = "Reports";
  await loadList();
});

document.getElementById("btn-new").addEventListener("click", async () => {
  setSection("customers");
  viewTitle.textContent = "Customers";
  if (window.DeaneCustomers?.showList) window.DeaneCustomers.showList();
  if (window.DeaneCustomers?.newCustomer) {
    window.DeaneCustomers.newCustomer();
    return;
  }
  const form = document.getElementById("customer-form");
  if (form) {
    form.hidden = false;
    form.removeAttribute("hidden");
    document.getElementById("customer-first-name")?.focus();
  }
});

function normalizeSearch(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[\s-]/g, "");
}

function matchesReportSearch(report, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  const name = String(report.customerName || "").toLowerCase();
  const plate = normalizeSearch(report.registration);
  const plateQuery = q.replace(/[\s-]/g, "");
  return name.includes(q) || plate.includes(plateQuery) || String(report.jobNumber || "").toLowerCase().includes(q);
}

function renderReportList() {
  if (!reportDocs.length) {
    reportList.innerHTML =
      '<div class="empty">No reports yet. Open an invoice and click <strong>Create report</strong>.</div>';
    return;
  }

  const query = reportSearch?.value || "";
  const reports = reportDocs.filter((r) => matchesReportSearch(r, query));
  if (!reports.length) {
    reportList.innerHTML =
      '<div class="empty">No matching customer name or plate.</div>';
    return;
  }

  reportList.innerHTML = reports
    .map(
      (r) => `
      <article class="report-card billing-card" data-id="${r.id}">
        <div class="billing-number">${escapeHtml(r.jobNumber)}</div>
        <div>
          <h2>${escapeHtml(r.customerName || "Customer")}</h2>
          <p class="muted">${escapeHtml(r.registration || "No plate")} · ${escapeHtml(window.DeaneAdmin.formatDateShort(r.serviceDate) || "")} · ${escapeHtml(labelJob(r.jobType, r.servicePackage))} · ${escapeHtml(r.vehicle || "")}</p>
        </div>
        <span class="badge ${r.status}">${r.status}</span>
      </article>`
    )
    .join("");

  reportList.querySelectorAll(".report-card").forEach((card) => {
    card.addEventListener("click", () => openReport(card.dataset.id));
  });
}

async function loadList() {
  reportDocs = await api("/api/reports");
  renderReportList();
}

reportSearch?.addEventListener("input", renderReportList);
reportSearch?.addEventListener("search", renderReportList);

function labelJob(jobType, pkg) {
  const map = {
    basic_service: "Basic Service",
    standard_service: "Standard Service",
    premium_service: "Premium / European Service",
    diesel_service: "Diesel / 4WD Service",
    european_service: "European Service",
    ppi: "Pre-purchase inspection",
    full_service: "Premium / European Service",
    wof: "WOF",
    standard_wof: "Standard + WOF",
    premium_wof: "Premium / European + WOF",
    diesel_wof: "Diesel / 4WD + WOF",
    european_wof: "European + WOF",
    full_wof: "Premium / European + WOF",
    repair: "Repair",
  };
  if (map[jobType]) return map[jobType];
  if (pkg === "premium" || pkg === "full") return "Premium / European Service";
  if (pkg === "basic") return "Basic Service";
  if (pkg === "standard") return "Standard Service";
  return "Service";
}

function normalizePkg(pkg) {
  if (pkg === "full" || pkg === "premium") return "premium";
  if (pkg === "basic") return "basic";
  return "standard";
}

async function openReport(id) {
  await loadReportCustomerDirectory();
  current = await api(`/api/reports/${id}`);
  listView.hidden = true;
  editView.hidden = false;
  viewTitle.textContent = current.jobNumber;
  fillForm(current);
  await renderChecklist(current.servicePackage, current.checks);
  renderActions(current);
  updatePhotos(current);
}

window.DeaneAdmin.openReport = openReport;

function normalizePlateSearch(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[\s-]/g, "");
}

function selectedReportCustomer() {
  const id = reportCustomerSelect?.value || "";
  return window.DeaneAdmin.customerById(reportCustomerDirectory, id);
}

function selectedReportVehicle(row) {
  const id = reportVehicleSelect?.value || "";
  const vehicles = window.DeaneAdmin.customerVehicles(row);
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

function syncReportPartyFields() {
  const row = selectedReportCustomer();
  const vehicle = selectedReportVehicle(row);
  window.DeaneAdmin.applyPartyToForm(reportForm, row || {}, vehicle);
}

function refreshReportPartySelects(doc = current) {
  window.DeaneAdmin.fillCustomerSelect(
    reportCustomerSelect,
    reportCustomerDirectory,
    doc?.customerId || ""
  );
  const row = selectedReportCustomer();
  window.DeaneAdmin.fillVehicleSelect(
    reportVehicleSelect,
    row,
    doc?.registration || doc?.vehicleId || ""
  );
  syncReportPartyFields();
  if (!doc?.customerId && reportForm) {
    const set = (name, value) => {
      const el = reportForm.elements.namedItem(name);
      if (el && value) el.value = value;
    };
    set("customerName", doc?.customerName);
    set("customerEmail", doc?.customerEmail);
    set("customerPhone", doc?.customerPhone);
    set("registration", doc?.registration);
    set("vehicle", doc?.vehicle);
  }
}

async function loadReportCustomerDirectory() {
  try {
    reportCustomerDirectory = await api("/api/customers");
  } catch {
    reportCustomerDirectory = [];
  }
}

function fillForm(r) {
  const set = (name, value) => {
    const el = reportForm.elements.namedItem(name);
    if (!el) return;
    if (el.type === "checkbox") el.checked = Boolean(value);
    else el.value = value ?? "";
  };
  set("jobNumber", r.jobNumber);
  set("status", r.status);
  set("serviceDate", r.serviceDate);
  set("technicianName", r.technicianName);
  set(
    "jobType",
    r.jobType === "full_service"
      ? "premium_service"
      : r.jobType === "full_wof"
        ? "premium_wof"
        : r.jobType
  );
  set("servicePackage", normalizePkg(r.servicePackage));
  set("odometer", r.odometer);
  set("vin", r.vin);
  set("customerConcern", r.customerConcern);
  set("actionsOther", r.actionsOther);
  set("oilSpec", r.oilSpec);
  set("oilFilter", r.oilFilter);
  set("summary", r.summary);
  set("nextServiceDue", r.nextServiceDue);
  set("technicianComments", r.technicianComments);
  refreshReportPartySelects(r);
}

async function renderChecklist(pkg, checks) {
  checklistMeta = await fetch(`/api/checklist?package=${pkg}`).then((r) => r.json());
  const defaults = checklistMeta.defaults || {};
  checklistEl.innerHTML = checklistMeta.groups
    .map((group) => {
      const rows = group.items
        .map((item) => {
          const state = checks[item.code] || defaults[item.code] || { status: "ok", note: "" };
          return `
          <div class="check-row" data-code="${item.code}">
            <div>
              <span class="code">${item.code}${item.wofFlag ? " · WOF-relevant" : ""}</span>
              ${escapeHtml(item.label)}
            </div>
            <select class="status-select status-${state.status}" data-status>
              <option value="ok" ${state.status === "ok" ? "selected" : ""}>OK</option>
              <option value="watch" ${state.status === "watch" ? "selected" : ""}>Watch</option>
              <option value="attention" ${state.status === "attention" ? "selected" : ""}>Attention</option>
              <option value="na" ${state.status === "na" ? "selected" : ""}>N/A</option>
            </select>
            <input data-note type="text" placeholder="Note for customer" value="${escapeAttr(state.note || "")}" />
          </div>`;
        })
        .join("");
      return `<div class="check-group"><h3>${escapeHtml(group.title)}</h3>${rows}</div>`;
    })
    .join("");

  checklistEl.querySelectorAll("[data-status]").forEach((sel) => {
    sel.addEventListener("change", () => {
      sel.className = `status-select status-${sel.value}`;
      scheduleReportAutosave();
    });
  });
  checklistEl.querySelectorAll("[data-note]").forEach((input) => {
    input.addEventListener("input", scheduleReportAutosave);
  });
}

function renderActions(r) {
  const pkg = normalizePkg(r.servicePackage);
  const fallbackCore =
    pkg === "basic" ? ACTIONS_FALLBACK.basic : ACTIONS_FALLBACK.standard;
  const blocks = [
    ...fallbackCore.map((a) => ({ ...a, group: pkg === "basic" ? "Basic" : "Standard" })),
    ...(pkg === "premium"
      ? ACTIONS_FALLBACK.premiumExtra.map((a) => ({ ...a, group: "Premium" }))
      : []),
    ...(pkg === "basic" ? [] : ACTIONS_FALLBACK.either.map((a) => ({ ...a, group: "Other" }))),
  ];

  // Prefer live checklist actions if loaded
  const live = checklistMeta?.actions;
  const premiumActions = live?.premiumExtra || live?.fullExtra || [];
  const list = live
    ? [
        ...live.standard.map((a) => ({ ...a, group: pkg === "basic" ? "Basic" : "Standard" })),
        ...(pkg === "premium"
          ? premiumActions.map((a) => ({ ...a, group: "Premium" }))
          : []),
        ...((pkg === "basic" ? [] : live.either) || []).map((a) => ({ ...a, group: "Other" })),
      ]
    : blocks;

  actionsEl.innerHTML = list
    .map((a) => {
      const checked = r.actionsDone?.[a.id] ? "checked" : "";
      return `<label><input type="checkbox" data-action="${a.id}" ${checked} /> ${escapeHtml(a.label)}</label>`;
    })
    .join("");
}

const ACTIONS_FALLBACK = {
  basic: [
    { id: "oil", label: "Engine oil replaced" },
    { id: "oil_filter", label: "Oil filter replaced" },
    { id: "washer", label: "Washer fluid topped up" },
  ],
  standard: [
    { id: "oil", label: "Engine oil replaced" },
    { id: "oil_filter", label: "Oil filter replaced" },
    { id: "brake_fluid_topup", label: "Brake fluid topped up" },
    { id: "coolant_topup", label: "Coolant topped up" },
    { id: "power_steering_topup", label: "Power steering fluid topped up" },
    { id: "washer", label: "Washer fluid topped up" },
    { id: "battery", label: "Battery tested" },
    { id: "air_filter", label: "Air filter checked" },
    { id: "exterior_lights", label: "Exterior lights & indicators checked" },
    { id: "dashboard_lights", label: "Dashboard warning lights checked" },
    { id: "tyre_pressures", label: "Tyre pressures set" },
    { id: "cv_boots", label: "Steering system checked" },
    { id: "wheels_on", label: "Brake inspection completed (wheels on)" },
    { id: "oil_leaks", label: "Engine / transmission oil leaks inspected" },
    { id: "service_light", label: "Service light reset (where possible)" },
    { id: "digital_report", label: "Digital service report prepared" },
  ],
  premiumExtra: [
    { id: "wheels_off", label: "Road wheels removed — brake inspection" },
    { id: "brakes_measured", label: "Brake pads / discs inspected (wheels off)" },
    { id: "steering_suspension", label: "Suspension checked" },
    { id: "wheel_bearings", label: "Wheel bearings checked for play" },
    { id: "road_test", label: "Road test completed" },
  ],
  either: [
    { id: "cabin_filter_replaced", label: "Cabin filter replaced" },
    { id: "coolant", label: "Coolant replaced" },
    { id: "brake_flush", label: "Brake fluid flushed" },
    { id: "transmission", label: "Transmission service" },
    { id: "spark_plugs_replaced", label: "Spark plugs replaced" },
  ],
};

function collectPayload() {
  const f = reportForm;
  const checks = {};
  checklistEl.querySelectorAll(".check-row").forEach((row) => {
    checks[row.dataset.code] = {
      status: row.querySelector("[data-status]").value,
      note: row.querySelector("[data-note]").value.trim(),
    };
  });
  const actionsDone = {};
  actionsEl.querySelectorAll("[data-action]").forEach((box) => {
    actionsDone[box.dataset.action] = box.checked;
  });

  return {
    serviceDate: f.serviceDate.value,
    technicianName: f.technicianName.value.trim(),
    jobType: f.jobType.value,
    servicePackage: f.servicePackage.value,
    customerId: f.customerId?.value || "",
    vehicleId: f.vehicleId?.value || "",
    customerName: f.customerName.value.trim(),
    customerEmail: f.customerEmail.value.trim(),
    customerPhone: f.customerPhone.value.trim(),
    registration: f.registration.value.trim(),
    vehicle: f.vehicle.value.trim(),
    odometer: f.odometer.value.trim(),
    vin: f.vin.value.trim(),
    customerConcern: sentenceCase(f.customerConcern.value),
    checks,
    actionsDone,
    actionsOther: sentenceCase(f.actionsOther.value),
    oilSpec: f.oilSpec.value.trim(),
    oilFilter: f.oilFilter.value.trim(),
    summary: sentenceCase(f.summary.value),
    nextServiceDue: f.nextServiceDue.value.trim(),
    technicianComments: sentenceCase(f.technicianComments.value),
    wof: current?.wof || {
      performed: false,
      result: "not_completed",
      expiry: "",
      reference: "",
      failNotes: "",
      repairsForPass: "",
      recheckRequired: false,
    },
  };
}

async function saveReport(opts = {}) {
  if (!current) return null;
  const payload = collectPayload();
  current = await api(`/api/reports/${current.id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  reportForm.elements.namedItem("status").value = current.status;
  showStatus(opts.autosave ? "Autosaved" : "Saved");
  return current;
}

const reportAutosave = window.DeaneAdmin.createAutosave({
  isReady: () =>
    Boolean(current && !editView.hidden && reportCustomerSelect?.value && reportVehicleSelect?.value),
  save: () => saveReport({ autosave: true }),
  onSaving: (msg) => {
    if (msg) showStatus(msg);
  },
  onError: (err) => showStatus(err.message || "Save failed"),
});

function scheduleReportAutosave() {
  reportAutosave.schedule();
}

document.getElementById("btn-save").addEventListener("click", async () => {
  try {
    const beforePkg = current.servicePackage;
    await saveReport();
    if (current.servicePackage !== beforePkg) {
      await renderChecklist(current.servicePackage, current.checks);
      renderActions(current);
    }
  } catch (err) {
    alert(err.message);
  }
});

reportCustomerSelect?.addEventListener("change", async () => {
  const customerId = reportCustomerSelect.value;
  await loadReportCustomerDirectory();
  window.DeaneAdmin.fillCustomerSelect(reportCustomerSelect, reportCustomerDirectory, customerId);
  window.DeaneAdmin.fillVehicleSelect(reportVehicleSelect, selectedReportCustomer(), "");
  syncReportPartyFields();
  scheduleReportAutosave();
});
reportVehicleSelect?.addEventListener("change", () => {
  syncReportPartyFields();
  scheduleReportAutosave();
});

document.getElementById("servicePackage").addEventListener("change", async () => {
  if (!current) return;
  const pkg = normalizePkg(reportForm.servicePackage.value);
  reportForm.servicePackage.value = pkg;
  const checks = pkg === "basic" ? {} : collectPayload().checks;
  await renderChecklist(pkg, checks);
  current.servicePackage = pkg;
  renderActions({ ...current, servicePackage: pkg, actionsDone: collectPayload().actionsDone });
});

reportForm.elements.namedItem("jobType").addEventListener("change", async () => {
  if (!current) return;
  const jobType = reportForm.elements.namedItem("jobType").value;
  if (
    jobType.startsWith("premium") ||
    jobType.startsWith("full") ||
    jobType.startsWith("diesel") ||
    jobType.startsWith("european") ||
    jobType === "ppi"
  ) {
    reportForm.servicePackage.value = "premium";
  } else if (jobType.startsWith("basic")) {
    reportForm.servicePackage.value = "basic";
  } else if (jobType.startsWith("standard")) {
    reportForm.servicePackage.value = "standard";
  } else {
    return;
  }
  document.getElementById("servicePackage").dispatchEvent(new Event("change"));
});

document.querySelectorAll("[data-bulk]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const status = btn.dataset.bulk;
    checklistEl.querySelectorAll("[data-status]").forEach((sel) => {
      sel.value = status;
      sel.className = `status-select status-${status}`;
    });
    scheduleReportAutosave();
  });
});

reportForm.addEventListener("input", scheduleReportAutosave);
reportForm.addEventListener("change", scheduleReportAutosave);
actionsEl.addEventListener("change", scheduleReportAutosave);
window.addEventListener("beforeunload", () => {
  reportAutosave.flush();
});

document.getElementById("btn-publish").addEventListener("click", async () => {
  try {
    await saveReport();
    current = await api(`/api/reports/${current.id}/publish`, { method: "POST", body: "{}" });
    reportForm.elements.namedItem("status").value = current.status;
    const url = current.viewToken
      ? `${location.origin}/r/${current.id}?v=${encodeURIComponent(current.viewToken)}`
      : `${location.origin}/r/${current.id}`;
    await navigator.clipboard.writeText(url);
    showStatus("Published — link copied");
    alert(`Report published.\n\nCustomer link:\n${url}\n\n(Link copied to clipboard)`);
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("btn-email").addEventListener("click", async () => {
  const btn = document.getElementById("btn-email");
  try {
    await saveReport();
    if (!current.customerEmail) {
      throw new Error("Add the customer email on this report first.");
    }
    if (!confirmPublicCustomerLink("report")) return;
    btn.disabled = true;
    btn.textContent = "Sending…";
    const result = await api(`/api/reports/${current.id}/email`, {
      method: "POST",
      body: JSON.stringify({ baseUrl: location.origin }),
    });
    current = result.report || current;
    reportForm.elements.namedItem("status").value = current.status;
    const copyNote = window.DeaneAdmin.workshopCopyMessage(result.workshopCopy);
    showStatus(`Email sent to ${result.to}${copyNote ? ` · ${copyNote}` : ""}`);
    alert(
      `Email sent to ${result.to}${copyNote ? `\n${copyNote}` : ""}\n\nReport link:\n${result.reportUrl}`
    );
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Email customer";
  }
});

document.getElementById("btn-delete").addEventListener("click", async () => {
  if (!current || !confirm("Delete this report permanently?")) return;
  reportAutosave.cancel();
  try {
    await api(`/api/reports/${current.id}`, { method: "DELETE" });
    current = null;
    editView.hidden = true;
    listView.hidden = false;
    viewTitle.textContent = "Reports";
    await loadList();
  } catch (err) {
    alert(err.message);
  }
});

photoInput?.addEventListener("change", async () => {
  if (!current || !photoInput.files?.length) return;
  const body = new FormData();
  for (const file of photoInput.files) {
    body.append("photos", file);
  }
  try {
    current = await api(`/api/reports/${current.id}/photo`, {
      method: "POST",
      body,
    });
    updatePhotos(current);
    showStatus(photoInput.files.length > 1 ? "Photos uploaded" : "Photo uploaded");
  } catch (err) {
    alert(err.message);
  } finally {
    photoInput.value = "";
  }
});

function reportPhotoList(report) {
  const listed = Array.isArray(report?.vehiclePhotos)
    ? report.vehiclePhotos.map((p) => String(p || "").trim()).filter(Boolean)
    : [];
  if (listed.length) return listed;
  const single = String(report?.vehiclePhoto || "").trim();
  return single ? [single] : [];
}

function updatePhotos(report) {
  if (!vehiclePhotosEl) return;
  const photos = reportPhotoList(report);
  if (!photos.length) {
    vehiclePhotosEl.innerHTML = "";
    return;
  }
  const last = photos.length - 1;
  vehiclePhotosEl.innerHTML = photos
    .map(
      (src, i) => `
      <span class="photo-thumb">
        <img src="${escapeAttr(src)}" alt="Vehicle photo ${i + 1}" />
        <button type="button" class="ghost photo-remove" data-photo="${escapeAttr(src)}" aria-label="Remove photo">×</button>
        ${i === 0 ? `<span class="photo-cover-badge">Cover</span>` : ""}
        <span class="photo-order">
          <button type="button" class="ghost" data-photo-move="${i}" data-photo-to="${i - 1}" aria-label="Move photo left"${i === 0 ? " disabled" : ""}>←</button>
          ${i === 0 ? "" : `<button type="button" class="ghost" data-photo-move="${i}" data-photo-to="0" aria-label="Set as cover photo">Cover</button>`}
          <button type="button" class="ghost" data-photo-move="${i}" data-photo-to="${i + 1}" aria-label="Move photo right"${i === last ? " disabled" : ""}>→</button>
        </span>
      </span>`
    )
    .join("");
  vehiclePhotosEl.querySelectorAll("[data-photo-move]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!current) return;
      const from = Number(btn.dataset.photoMove);
      const to = Number(btn.dataset.photoTo);
      if (to < 0 || to > last || from === to) return;
      const next = [...photos];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      try {
        current = await api(`/api/reports/${current.id}/photo-order`, {
          method: "PUT",
          body: JSON.stringify({ photos: next }),
        });
        updatePhotos(current);
        showStatus(to === 0 ? "Cover photo set" : "Photo order saved");
      } catch (err) {
        alert(err.message);
      }
    });
  });
  vehiclePhotosEl.querySelectorAll("[data-photo]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!current) return;
      try {
        current = await api(`/api/reports/${current.id}/photo?url=${encodeURIComponent(btn.dataset.photo)}`, {
          method: "DELETE",
        });
        updatePhotos(current);
        showStatus("Photo removed");
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replaceAll("'", "&#39;");
}

(async function boot() {
  try {
    const session = await api("/api/admin/session");
    applyStaffSession(session);
    showApp();
    if (isTechnician()) {
      setSection("calendar");
      window.DeaneCalendar?.showList?.();
    } else {
      setSection("dashboard");
      await window.DeaneDashboard?.load?.();
    }
  } catch {
    showLogin();
  }
})();

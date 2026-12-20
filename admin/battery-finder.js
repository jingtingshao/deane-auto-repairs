(function () {
  const Admin = window.DeaneAdmin;
  const form = document.getElementById("battery-finder-form");
  const plateEl = document.getElementById("battery-finder-plate");
  const statusEl = document.getElementById("battery-finder-status");
  const resultEl = document.getElementById("battery-finder-result");
  let last = null;
  let selectedId = "";

  function showStatus(msg, bad) {
    if (!statusEl) return;
    statusEl.hidden = !msg;
    statusEl.textContent = msg || "";
    statusEl.classList.toggle("error", Boolean(bad));
  }

  function money(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return "—";
    return `$${Math.round(n)}`;
  }

  function stockText(offer) {
    const qty = Number(offer.qtyOnHand) || 0;
    const stock = qty > 0 ? `${qty} in stock` : "Order";
    return `${stock} · fitted ${money(offer.fittedIncl)} incl GST`;
  }

  function offerBlock(label, offer) {
    if (!offer) return "";
    return `<p class="battery-finder-aa"><strong>${Admin.escapeHtml(label)} ${Admin.escapeHtml(offer.partNumber)}</strong> · ${Admin.escapeHtml(offer.name)}</p>
         <p>${Admin.escapeHtml(stockText(offer))}</p>
         ${offer.fitment ? `<p class="muted small">${Admin.escapeHtml(offer.fitment)}</p>` : ""}`;
  }

  function batteryCard(row) {
    const better = row.better ? `<span class="parts-guide-tag">Better</span>` : "";
    const tech = row.technology ? `<span class="parts-guide-tag">${Admin.escapeHtml(row.technology)}</span>` : "";
    const cca = row.cca ? `${Admin.escapeHtml(row.cca)} CCA` : "";
    const offers = `${offerBlock("AA", row.aa)}${offerBlock("My2016", row.my2016)}`;
    const missing = offers
      ? offers
      : `<p class="battery-finder-aa">No AA or My2016 match yet. Check the code on the old battery.</p>`;
    return `<article class="parts-guide-card battery-finder-card">
      <div class="parts-guide-tags">${better}${tech}</div>
      <h2>${Admin.escapeHtml(row.partNo || "Battery")}</h2>
      <p class="muted small">${cca}${row.note ? ` · ${Admin.escapeHtml(row.note)}` : ""}</p>
      ${missing}
    </article>`;
  }

  function vehicleButton(row) {
    const active = row.id === selectedId ? " active" : "";
    return `<button type="button" class="ghost${active}" data-battery-vehicle="${Admin.escapeAttr(row.id)}">
      ${Admin.escapeHtml(row.label || row.model || "Vehicle")}
    </button>`;
  }

  function render() {
    if (!resultEl) return;
    if (!last) {
      resultEl.innerHTML = "";
      return;
    }
    const vehicles = last.vehicles || [];
    const selected = vehicles.find((row) => row.id === selectedId) || (vehicles.length === 1 ? vehicles[0] : null);
    const picker =
      vehicles.length > 1
        ? `<div class="parts-guide-filters battery-finder-vehicles">${vehicles.map(vehicleButton).join("")}</div>
           <p class="muted small">This plate matches more than one car. Pick the year and engine that match the vehicle.</p>`
        : "";
    if (!selected) {
      resultEl.innerHTML = `${picker}<div class="empty">Pick the car that matches, then the AA and My2016 batteries will show.</div>`;
      return;
    }
    const batteries = selected.batteries || [];
    const cards = batteries.length
      ? batteries.map(batteryCard).join("")
      : `<div class="empty">Battery Town has no battery listed for this car. Check the old battery.</div>`;
    resultEl.innerHTML = `
      <article class="parts-guide-card battery-finder-vehicle">
        <p class="muted small">${Admin.escapeHtml(last.plate)}</p>
        <h2>${Admin.escapeHtml(selected.make)} ${Admin.escapeHtml(selected.model)}</h2>
        <p>${Admin.escapeHtml(selected.year)}${selected.engine ? ` · ${Admin.escapeHtml(selected.engine)}` : ""}</p>
        ${selected.details ? `<p class="muted small">${Admin.escapeHtml(selected.details)}</p>` : ""}
      </article>
      ${picker}
      <div class="battery-finder-list">${cards}</div>
      <p class="muted small">Check the old battery before fitting: size, left or right terminal, and calcium / EFB / AGM. Japanese imports often differ from the catalogue.</p>`;
  }

  async function search(event) {
    event?.preventDefault();
    const plate = String(plateEl?.value || "").trim();
    if (!plate) {
      showStatus("Enter the registration.", true);
      return;
    }
    showStatus("Looking up the plate…");
    if (resultEl) resultEl.innerHTML = "";
    try {
      last = await Admin.api(`/api/battery-lookup?plate=${encodeURIComponent(plate)}`);
      selectedId = last.selectedId || "";
      showStatus("");
      render();
    } catch (err) {
      last = null;
      selectedId = "";
      showStatus(err.message || "Could not look up that plate.", true);
    }
  }

  form?.addEventListener("submit", search);
  resultEl?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-battery-vehicle]");
    if (!button || !last) return;
    selectedId = button.dataset.batteryVehicle || "";
    render();
  });

  function show() {
    plateEl?.focus();
  }

  window.DeaneBatteryFinder = { show };
})();

(function () {
  const Admin = window.DeaneAdmin;
  const form = document.getElementById("filter-finder-form");
  const plateEl = document.getElementById("filter-finder-plate");
  const statusEl = document.getElementById("filter-finder-status");
  const resultEl = document.getElementById("filter-finder-result");
  let last = null;
  let selectedId = "";

  function showStatus(msg, bad) {
    if (!statusEl) return;
    statusEl.hidden = !msg;
    statusEl.textContent = msg || "";
    statusEl.classList.toggle("error", Boolean(bad));
  }

  function stockText(offer) {
    if (!offer) return "My2016 has no match on the sheet.";
    const qty = Number(offer.qtyOnHand) || 0;
    return qty > 0 ? `${qty} in stock` : "Order";
  }

  function oilStockHtml(rows) {
    if (!rows || !rows.length) {
      return `<p class="muted small">No Topstar or MAKA oil filter in stock matches this Ryco number.</p>`;
    }
    return `<ul class="filter-finder-stock">${rows
      .map((row) => {
        const qty = Number(row.qtyOnHand) || 0;
        const stock = qty > 0 ? `${qty} in stock` : "none on hand";
        return `<li><strong>${Admin.escapeHtml(row.partNumber || row.name)}</strong> · ${Admin.escapeHtml(
          row.name || ""
        )} · ${Admin.escapeHtml(row.supplier || "")} · ${Admin.escapeHtml(stock)}</li>`;
      })
      .join("")}</ul>`;
  }

  function filterCard(title, rows, extra) {
    if (extra) {
      return `<article class="parts-guide-card filter-finder-card"><h2>${Admin.escapeHtml(title)}</h2>${extra}</article>`;
    }
    if (!rows || !rows.length) {
      return `<article class="parts-guide-card filter-finder-card"><h2>${Admin.escapeHtml(
        title
      )}</h2><p class="muted small">Ryco has no ${Admin.escapeHtml(title.toLowerCase())} listed for this car.</p></article>`;
    }
    const body = rows
      .map((row) => {
        const ryco = row.ryco ? `Ryco ${row.ryco}` : "Ryco —";
        const showMy2016 = Object.prototype.hasOwnProperty.call(row, "my2016");
        const my = !showMy2016 ? "" : row.my2016 ? `My2016 ${row.my2016}` : row.ryco ? "My2016 no match yet" : "";
        const grade = row.grade ? ` · ${row.grade}` : "";
        const stock = row.my2016 ? stockText(row.stock) : "";
        const oil = row.stock && Array.isArray(row.stock) ? oilStockHtml(row.stock) : "";
        return `<div class="filter-finder-line">
          <p><strong>${Admin.escapeHtml(ryco)}</strong>${my ? ` · ${Admin.escapeHtml(my)}` : ""}${Admin.escapeHtml(grade)}</p>
          ${stock ? `<p class="muted small">${Admin.escapeHtml(stock)}</p>` : ""}
          ${oil}
        </div>`;
      })
      .join("");
    return `<article class="parts-guide-card filter-finder-card"><h2>${Admin.escapeHtml(title)}</h2>${body}</article>`;
  }

  function vehicleButton(row) {
    const active = row.id === selectedId ? " active" : "";
    return `<button type="button" class="ghost${active}" data-filter-vehicle="${Admin.escapeAttr(row.id)}">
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
        ? `<div class="parts-guide-filters filter-finder-vehicles">${vehicles.map(vehicleButton).join("")}</div>
           <p class="muted small">This plate matches more than one car. Pick the year and engine that match the vehicle.</p>`
        : "";
    if (!selected) {
      resultEl.innerHTML = `${picker}<div class="empty">Pick the car that matches, then the filters will show.</div>`;
      return;
    }
    const cabinExtra = selected.cabinNotFitted
      ? `<p>This car was not fitted with a cabin filter.</p>`
      : "";
    const oilGrade = selected.oilGrade || last.oilGrade || "";
    const oilLitres = Number(selected.oilLitres || last.oilLitres) || 0;
    const otherGrades = (selected.oilGrades || last.oilGrades || []).filter((grade) => grade && grade !== oilGrade);
    const oilCard = `<article class="parts-guide-card filter-finder-card"><h2>Engine oil</h2>
        <p><strong>${Admin.escapeHtml(oilGrade || "Grade not listed")}</strong>${
          oilLitres ? ` · ${Admin.escapeHtml(String(oilLitres))} L with filter` : ""
        }</p>
        ${
          otherGrades.length
            ? `<p class="muted small">Also listed: ${Admin.escapeHtml(otherGrades.join(", "))}</p>`
            : ""
        }
      </article>`;
    resultEl.innerHTML = `
      <article class="parts-guide-card filter-finder-vehicle">
        <p class="muted small">${Admin.escapeHtml(last.plate)}</p>
        <h2>${Admin.escapeHtml(selected.make)} ${Admin.escapeHtml(selected.model)}</h2>
        <p>${Admin.escapeHtml(selected.year)}${selected.engine ? ` · ${Admin.escapeHtml(selected.engine)}` : ""}</p>
        ${selected.chassis ? `<p class="muted small">${Admin.escapeHtml(selected.chassis)}</p>` : ""}
      </article>
      ${picker}
      <div class="filter-finder-list">
        ${oilCard}
        ${filterCard("Oil filter", selected.oil)}
        ${filterCard("Air filter", selected.air)}
        ${filterCard("Cabin filter", selected.cabin, cabinExtra)}
      </div>
      <p class="muted small">Confirm the old filter before fitting. Japanese imports often differ from the catalogue.</p>`;
  }

  async function search(event) {
    event?.preventDefault();
    const plate = String(plateEl?.value || "").trim();
    if (!plate) {
      showStatus("Enter the registration.", true);
      return;
    }
    showStatus("Looking up the plate on Navigator Pro…");
    if (resultEl) resultEl.innerHTML = "";
    try {
      last = await Admin.api(`/api/filter-lookup?plate=${encodeURIComponent(plate)}`);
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
  resultEl?.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-filter-vehicle]");
    if (!button || !last) return;
    selectedId = button.dataset.filterVehicle || "";
    const plate = last.plate;
    showStatus("Loading filters for that car…");
    try {
      last = await Admin.api(
        `/api/filter-lookup?plate=${encodeURIComponent(plate)}&vehicleId=${encodeURIComponent(selectedId)}`
      );
      selectedId = last.selectedId || selectedId;
      showStatus("");
      render();
    } catch (err) {
      showStatus(err.message || "Could not load filters for that car.", true);
    }
  });

  function show() {
    plateEl?.focus();
  }

  window.DeaneFilterFinder = { show };
})();

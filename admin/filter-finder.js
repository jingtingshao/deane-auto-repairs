(function () {
  const Admin = window.DeaneAdmin;
  const form = document.getElementById("filter-finder-form");
  const rycoEl = document.getElementById("filter-finder-ryco");
  const statusEl = document.getElementById("filter-finder-status");
  const resultEl = document.getElementById("filter-finder-result");
  let last = null;

  function showStatus(msg, bad) {
    if (!statusEl) return;
    statusEl.hidden = !msg;
    statusEl.textContent = msg || "";
    statusEl.classList.toggle("error", Boolean(bad));
  }

  function stockLine(row) {
    const qty = Number(row.qtyOnHand) || 0;
    const stock = qty > 0 ? `${qty} in stock` : "none on hand";
    return `<li><strong>${Admin.escapeHtml(row.partNumber || row.name)}</strong> · ${Admin.escapeHtml(
      row.name || ""
    )} · ${Admin.escapeHtml(row.supplier || "")} · ${Admin.escapeHtml(stock)}</li>`;
  }

  function choiceList(rows, emptyText) {
    if (!rows || !rows.length) {
      return `<p class="muted small">${Admin.escapeHtml(emptyText)}</p>`;
    }
    return `<ul class="filter-finder-stock">${rows.map(stockLine).join("")}</ul>`;
  }

  function render() {
    if (!resultEl) return;
    if (!last) {
      resultEl.innerHTML = "";
      return;
    }
    if (last.kind === "oil") {
      resultEl.innerHTML = `<article class="parts-guide-card filter-finder-card">
        <h2>Oil filter</h2>
        <p><strong>Ryco ${Admin.escapeHtml(last.ryco)}</strong></p>
        ${choiceList(last.choices, "No Topstar or MAKA oil filter in stock matches this Ryco number.")}
      </article>
      <p class="muted small">Confirm the old filter before fitting. Japanese imports often differ from the catalogue.</p>`;
      return;
    }
    const cards = (last.matches || [])
      .map((row) => {
        const my = row.my2016 ? `My2016 ${row.my2016}` : "My2016 no match yet";
        return `<article class="parts-guide-card filter-finder-card">
          <h2>${Admin.escapeHtml(last.label)}</h2>
          <p><strong>Ryco ${Admin.escapeHtml(row.ryco)}</strong> · ${Admin.escapeHtml(my)}</p>
          ${
            row.my2016
              ? choiceList(row.choices, "This My2016 number is not in stock yet.")
              : `<p class="muted small">No My2016 cross reference on the sheet.</p>`
          }
        </article>`;
      })
      .join("");
    resultEl.innerHTML = `${cards}
      <p class="muted small">Confirm the old filter before fitting. Japanese imports often differ from the catalogue.</p>`;
  }

  async function search(event) {
    event?.preventDefault();
    const ryco = String(rycoEl?.value || "").trim();
    if (!ryco) {
      showStatus("Enter the Ryco number.", true);
      return;
    }
    showStatus("Matching that Ryco number…");
    if (resultEl) resultEl.innerHTML = "";
    try {
      last = await Admin.api(`/api/filter-match?ryco=${encodeURIComponent(ryco)}`);
      showStatus("");
      render();
    } catch (err) {
      last = null;
      showStatus(err.message || "Could not match that Ryco number.", true);
    }
  }

  form?.addEventListener("submit", search);

  function show() {
    rycoEl?.focus();
  }

  window.DeaneFilterFinder = { show };
})();

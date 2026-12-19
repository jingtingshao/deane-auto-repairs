(() => {
  const FORM_ENDPOINT = "/api/booking";

  const promo = document.querySelector("#wof-promo");
  const wofExpires = new Date("2027-01-01T00:00:00+13:00");
  const wofSpecialEnded = Date.now() >= wofExpires.getTime();
  if (wofSpecialEnded) {
    const wofCard = document.querySelector("#wof[data-wof-special]");
    if (wofCard) {
      wofCard.classList.remove("service-card-promo");
      wofCard.removeAttribute("data-wof-special");
      wofCard.querySelector("[data-wof-ribbon]")?.remove();
      const from = wofCard.querySelector("[data-wof-from]");
      if (from) from.textContent = "From";
      const price = wofCard.querySelector("[data-wof-price]");
      if (price) price.textContent = "$79";
      wofCard.querySelector("[data-wof-was]")?.remove();
    }
  }
  if (promo) {
    if (wofSpecialEnded) {
      promo.remove();
      document.body.classList.remove("promo-open");
    } else {
      const closeBtn = promo.querySelector("[data-promo-close]");
      const background = [...document.body.children].filter((el) => el !== promo);
      background.forEach((el) => el.setAttribute("inert", ""));
      const closePromo = () => {
        promo.remove();
        document.body.classList.remove("promo-open");
        background.forEach((el) => el.removeAttribute("inert"));
      };
      closeBtn.addEventListener("click", closePromo);
      promo.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          closePromo();
          return;
        }
        if (event.key === "Tab") {
          event.preventDefault();
          closeBtn.focus();
        }
      });
      closeBtn.focus();
    }
  }

  const header = document.querySelector("[data-header]");
  const nav = document.querySelector("[data-nav]");
  const toggle = document.querySelector("[data-nav-toggle]");
  const year = document.querySelector("[data-year]");
  const form = document.querySelector("[data-booking-form]");
  const status = document.querySelector("[data-form-status]");
  const submitBtn = document.querySelector("[data-submit-btn]");
  const preferredDate = document.querySelector("#date");
  const helpSelect = document.querySelector("#help");
  const submitLabel = submitBtn ? submitBtn.innerHTML : "";
  const TEXT = document.documentElement.lang.startsWith("zh")
    ? {
        sunday: "请选择周一至周六，我们周日休息。",
        sending: "发送中… <span>→</span>",
        sendingStatus: "正在提交您的预约…",
        success: "预约申请已收到。我们会尽快联系您，确认预约时间或商量调整。",
        error:
          '抱歉，暂时无法提交。请致电 <a href="tel:08006259827">0800 625 9827</a> 或发邮件至 <a href="mailto:admin@deaneauto.co.nz">admin@deaneauto.co.nz</a>。',
      }
    : {
        sunday: "Please choose Monday to Saturday; we are closed on Sundays.",
        sending: "Sending… <span>→</span>",
        sendingStatus: "Sending your enquiry…",
        success:
          "Booking request received. We will contact you shortly to confirm the booking or discuss any changes.",
        error:
          'Sorry — we couldn’t send that just now. Please call <a href="tel:08006259827">0800 625 9827</a> or email <a href="mailto:admin@deaneauto.co.nz">admin@deaneauto.co.nz</a>.',
      };

  if (year) year.textContent = String(new Date().getFullYear());

  if (preferredDate) {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const localTomorrow = [
      tomorrow.getFullYear(),
      String(tomorrow.getMonth() + 1).padStart(2, "0"),
      String(tomorrow.getDate()).padStart(2, "0"),
    ].join("-");
    preferredDate.min = localTomorrow;

    preferredDate.addEventListener("input", () => {
      const selected = new Date(`${preferredDate.value}T00:00:00`);
      preferredDate.setCustomValidity(
        selected.getDay() === 0 ? TEXT.sunday : ""
      );
    });
  }

  document.querySelectorAll("[data-booking-type]").forEach((link) => {
    link.addEventListener("click", () => {
      if (!helpSelect) return;
      const wanted = link.dataset.bookingType || "";
      const match = [...helpSelect.options].find(
        (opt) =>
          opt.value === wanted ||
          opt.value.toLowerCase() === wanted.toLowerCase()
      );
      if (match) helpSelect.value = match.value;
    });
  });

  const HELP_ALIASES = {
    "service-wof": "Service + WOF",
    "service+wof": "Service + WOF",
    wof: "WOF",
    service: "Standard Service",
    "car-service": "Standard Service",
    "standard-service": "Standard Service",
    "premium-service": "Premium / European Service",
    "premium-/-european-service": "Premium / European Service",
    "premium-/european-service": "Premium / European Service",
    european: "Premium / European Service",
    "european-service": "Premium / European Service",
    diesel: "Diesel / 4WD Service",
    "diesel-service": "Diesel / 4WD Service",
    "diesel-4wd": "Diesel / 4WD Service",
    "diesel-/4wd-service": "Diesel / 4WD Service",
    ppi: "Pre-Purchase Inspection",
    "pre-purchase": "Pre-Purchase Inspection",
    winz: "WINZ quote",
    brakes: "Brake inspection",
    brake: "Brake inspection",
    "brake-inspection": "Brake inspection",
    "brakes-suspension": "Brake inspection",
    tyres: "Tyres",
    tyre: "Tyres",
    tires: "Tyres",
    tire: "Tyres",
    battery: "Battery",
    batteries: "Battery",
    repairs: "Repairs / other",
    diagnostics: "Repairs / other",
    "diagnostics-repairs": "Repairs / other",
  };

  const applyHelpValue = (value) => {
    if (!helpSelect || !value) return false;
    const raw = String(value).trim();
    const key = raw.toLowerCase().replace(/\s+/g, "-");
    const mapped = HELP_ALIASES[key] || HELP_ALIASES[raw.toLowerCase()] || raw;
    const match = [...helpSelect.options].find(
      (opt) =>
        opt.value === mapped ||
        opt.value.toLowerCase() === mapped.toLowerCase() ||
        opt.value.toLowerCase() === raw.toLowerCase()
    );
    if (!match) return false;
    helpSelect.value = match.value;
    return true;
  };

  const bookingParams = new URLSearchParams(location.search);
  if (applyHelpValue(bookingParams.get("help") || bookingParams.get("type"))) {
    const booking = document.getElementById("book");
    if (booking) booking.scrollIntoView();
  }

  const onScroll = () => {
    if (!header) return;
    header.classList.toggle("is-scrolled", window.scrollY > 12);
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  if (toggle && nav) {
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });

    nav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        nav.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  const reveals = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: "0px 0px -40px 0px" }
    );
    reveals.forEach((el) => observer.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("is-visible"));
  }

  const checklist = document.querySelector("#full-checklist");
  const checklistLinks = document.querySelectorAll("[data-open-checklist], a[href='#full-checklist']");
  const setChecklistOpen = (open) => {
    checklistLinks.forEach((link) => link.setAttribute("aria-expanded", open ? "true" : "false"));
  };
  const openChecklist = () => {
    if (!checklist) return;
    checklist.hidden = false;
    setChecklistOpen(true);
    checklist.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const closeChecklist = () => {
    if (!checklist) return;
    checklist.hidden = true;
    setChecklistOpen(false);
    if (location.hash === "#full-checklist" && history.replaceState) {
      history.replaceState(null, "", `${location.pathname}${location.search}`);
    }
  };

  checklistLinks.forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      if (checklist && !checklist.hidden) {
        closeChecklist();
        return;
      }
      openChecklist();
      if (history.replaceState) {
        history.replaceState(null, "", "#full-checklist");
      } else {
        location.hash = "full-checklist";
      }
    });
  });
  document.querySelectorAll("[data-close-checklist]").forEach((btn) => {
    btn.addEventListener("click", closeChecklist);
  });

  const tyrePanel = document.querySelector("[data-tyre-size-panel]");
  const notesField = document.querySelector("#notes");
  const tyreWidth = document.querySelector("#tyre-width");
  const tyreProfile = document.querySelector("#tyre-profile");
  const tyreRim = document.querySelector("#tyre-rim");
  const tyreBrand = document.querySelector("#tyre-brand");
  const tyreBrandField = document.querySelector("[data-tyre-brand-field]");
  const tyreQuotes = document.querySelector("[data-tyre-quotes]");
  const tyreQuotesNote = document.querySelector("[data-tyre-quotes-note]");
  let tyrePrices = null;
  let tyrePricesLoading = null;

  const tyreSizes = () =>
    Object.keys(tyrePrices?.sizes || {})
      .map((size) => /^(\d{3})\/(\d{2})R(\d{2})$/.exec(size))
      .filter(Boolean)
      .map(([, w, p, r]) => ({ w, p, r }));

  const fillTyreSelect = (select, values, preferred, { allowEmpty = false, emptyLabel = "—" } = {}) => {
    if (!select) return;
    const sorted = [...new Set(values)].sort((a, b) => Number(a) - Number(b));
    const keep = [preferred, select.value].find((v) => sorted.includes(v)) || (allowEmpty ? "" : sorted[0] || "");
    const options = sorted.map((v) => new Option(v, v, false, v === keep));
    if (allowEmpty) {
      select.replaceChildren(new Option(emptyLabel, "", true, !keep), ...options);
    } else {
      select.replaceChildren(...options);
    }
    select.value = keep || "";
  };

  const formatDollars = (n) => `$${Number(n).toLocaleString("en-NZ")}`;

  const addTyreNote = (line) => {
    if (!notesField) return;
    const kept = notesField.value
      .split("\n")
      .filter((l) => l.trim() && !/^Tyre( size)?:/.test(l.trim()));
    notesField.value = [...kept, line].join("\n");
  };

  const tyreSizeComplete = () => Boolean(tyreWidth?.value && tyreProfile?.value && tyreRim?.value);

  const currentTyreSize = () => `${tyreWidth.value}/${tyreProfile.value}R${tyreRim.value}`;

  const clearTyreQuotes = () => {
    tyreQuotes?.replaceChildren();
    if (tyreBrandField) tyreBrandField.hidden = true;
    if (tyreBrand) tyreBrand.value = "";
  };

  // Full catalogue for this size (every brand/model with a price).
  const tyreCatalogueForSize = (size) => tyrePrices?.brands?.[size] || tyrePrices?.sizes?.[size] || [];

  const fillTyreBrands = () => {
    if (!tyreBrand || !tyreBrandField) return;
    if (!tyreSizeComplete()) {
      tyreBrandField.hidden = true;
      tyreBrand.replaceChildren(new Option("All brands", ""));
      tyreBrand.value = "";
      return;
    }
    const models = tyreCatalogueForSize(currentTyreSize());
    tyreBrandField.hidden = !models.length;
    const keep = tyreBrand.value;
    const groups = ["Budget", "Mid-range", "Premium"]
      .map((tier) => {
        const names = [...new Set(models.filter((m) => m.tier === tier).map((m) => m.brand))].sort();
        if (!names.length) return null;
        const group = document.createElement("optgroup");
        group.label = tier;
        group.append(...names.map((b) => new Option(b, b, false, b === keep)));
        return group;
      })
      .filter(Boolean);
    tyreBrand.replaceChildren(new Option("All brands", ""), ...groups);
    tyreBrand.value = models.some((m) => m.brand === keep) ? keep : "";
  };

  const renderTyreQuotes = () => {
    if (!tyreQuotes || !tyrePrices) return;
    if (!tyreSizeComplete()) {
      clearTyreQuotes();
      return;
    }
    const size = currentTyreSize();
    const brand = tyreBrand?.value || "";
    const catalogue = tyreCatalogueForSize(size);
    // Size search lists every priced model; Brand narrows the same list.
    const options = (brand ? catalogue.filter((o) => o.brand === brand) : [...catalogue]).sort(
      (a, b) => a.price - b.price || a.brand.localeCompare(b.brand) || a.pattern.localeCompare(b.pattern)
    );
    if (!options.length) {
      const empty = document.createElement("p");
      empty.className = "tyre-quotes-empty";
      empty.textContent = "No online price for this size yet — book and we’ll quote it for you.";
      tyreQuotes.replaceChildren(empty);
      return;
    }
    tyreQuotes.replaceChildren(
      ...options.map((opt) => {
        const card = document.createElement("article");
        card.className = `tyre-quote tyre-quote-${opt.tier.toLowerCase().replace(/[^a-z]+/g, "-")}`;
        if (opt.special) card.classList.add("tyre-quote-special");

        const picture = document.createElement("div");
        picture.className = `tyre-quote-picture${opt.img ? "" : " is-placeholder"}`;
        const img = document.createElement("img");
        img.src = opt.img || "/assets/tyre-placeholder.svg";
        img.alt = opt.img ? `${opt.brand} ${opt.pattern} tyre` : "";
        img.loading = "lazy";
        img.decoding = "async";
        img.width = 180;
        img.height = 180;
        img.addEventListener("error", () => {
          picture.classList.add("is-placeholder");
          img.alt = "";
          img.src = "/assets/tyre-placeholder.svg";
        }, { once: true });
        picture.append(img);

        const labels = document.createElement("div");
        labels.className = "tyre-quote-labels";

        const tier = document.createElement("p");
        tier.className = "tyre-quote-tier";
        tier.textContent = opt.tier;
        labels.append(tier);

        if (opt.special) {
          const special = document.createElement("p");
          special.className = "tyre-quote-special-tag";
          special.textContent = "Special";
          labels.append(special);
        }

        const name = document.createElement("h4");
        name.textContent = `${opt.brand} ${opt.pattern}`.trim();

        const spec = document.createElement("p");
        spec.className = "tyre-quote-spec";
        spec.textContent = [size, opt.load, opt.runFlat ? "Run-flat" : ""].filter(Boolean).join(" · ");

        const price = document.createElement("p");
        price.className = "tyre-quote-price";
        price.innerHTML = "<strong></strong><span>per tyre, fitted</span>";
        price.querySelector("strong").textContent = formatDollars(opt.price);

        const stock = document.createElement("p");
        stock.className = "tyre-quote-stock is-available";
        stock.textContent = "In stock";
        stock.hidden = opt.availability !== "workshop";

        const book = document.createElement("a");
        book.className = "service-cta tyres-book-cta";
        book.href = "#book";
        book.innerHTML = 'Book this tyre <span aria-hidden="true">→</span>';
        book.addEventListener("click", () => {
          if (helpSelect) helpSelect.value = "Tyres";
          const specialNote = opt.special ? " SPECIAL" : "";
          addTyreNote(
            `Tyre: ${size} ${opt.load} — ${opt.tier} ${opt.brand} ${opt.pattern}${specialNote} — ${formatDollars(opt.price)}/tyre fitted (website price ${tyrePrices.updated})`
          );
        });

        card.append(picture, labels, name, spec, price, stock, book);
        return card;
      })
    );
  };

  const onTyreWidth = () => {
    if (!tyreWidth.value) {
      fillTyreSelect(tyreProfile, [], "", { allowEmpty: true, emptyLabel: "Profile" });
      fillTyreSelect(tyreRim, [], "", { allowEmpty: true, emptyLabel: "Rim" });
      clearTyreQuotes();
      return;
    }
    const sizes = tyreSizes().filter((s) => s.w === tyreWidth.value);
    fillTyreSelect(tyreProfile, sizes.map((s) => s.p), "", { allowEmpty: true, emptyLabel: "Profile" });
    fillTyreSelect(tyreRim, [], "", { allowEmpty: true, emptyLabel: "Rim" });
    clearTyreQuotes();
  };
  const onTyreProfile = () => {
    if (!tyreWidth.value || !tyreProfile.value) {
      fillTyreSelect(tyreRim, [], "", { allowEmpty: true, emptyLabel: "Rim" });
      clearTyreQuotes();
      return;
    }
    const sizes = tyreSizes().filter((s) => s.w === tyreWidth.value && s.p === tyreProfile.value);
    fillTyreSelect(tyreRim, sizes.map((s) => s.r), "", { allowEmpty: true, emptyLabel: "Rim" });
    clearTyreQuotes();
  };
  const onTyreRim = () => {
    fillTyreBrands();
    renderTyreQuotes();
  };

  const loadTyrePrices = () => {
    if (tyrePricesLoading || !tyreQuotes || !tyreWidth || !tyreProfile || !tyreRim) {
      return tyrePricesLoading;
    }
    const getJson = (url) =>
      fetch(url, { cache: "no-cache" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error(res.statusText))
      );
    tyrePricesLoading = getJson("/api/public/tyre-prices")
      .catch(() => getJson("/assets/tyre-prices.json"))
      .then((data) => {
        tyrePrices = data;
        fillTyreSelect(tyreWidth, tyreSizes().map((s) => s.w), "", { allowEmpty: true, emptyLabel: "Width" });
        fillTyreSelect(tyreProfile, [], "", { allowEmpty: true, emptyLabel: "Profile" });
        fillTyreSelect(tyreRim, [], "", { allowEmpty: true, emptyLabel: "Rim" });
        clearTyreQuotes();
        tyreWidth.addEventListener("change", onTyreWidth);
        tyreProfile.addEventListener("change", onTyreProfile);
        tyreRim.addEventListener("change", onTyreRim);
        tyreBrand?.addEventListener("change", renderTyreQuotes);
        if (tyreQuotesNote) {
          const updated = new Date(`${data.updated}T00:00:00`).toLocaleDateString("en-NZ", {
            day: "numeric",
            month: "short",
            year: "numeric",
          });
          tyreQuotesNote.textContent =
            `Prices are per tyre, fitted and balanced, incl. GST and Tyrewise fee. Updated ${updated}. ` +
            "Subject to stock — we’ll confirm before ordering. Please match your car’s load/speed rating (e.g. 91H).";
          tyreQuotesNote.hidden = false;
        }
      })
      .catch(() => {
        tyrePricesLoading = null;
      });
    return tyrePricesLoading;
  };

  const openTyreSize = () => {
    loadTyrePrices();
    (document.querySelector("#tyre-prices") || tyrePanel)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const pickTyreSize = async (size) => {
    const m = /^(\d{3})\/(\d{2})R(\d{2})$/.exec(size || "");
    if (!m) return;
    await loadTyrePrices();
    if (!tyrePrices) return;
    tyreWidth.value = m[1];
    onTyreWidth();
    tyreProfile.value = m[2];
    onTyreProfile();
    tyreRim.value = m[3];
    onTyreRim();
  };
  document.querySelectorAll("[data-pick-tyre-size]").forEach((link) => {
    link.addEventListener("click", () => {
      pickTyreSize(link.dataset.pickTyreSize);
    });
  });
  if (tyrePanel) {
    if ("IntersectionObserver" in window) {
      const watcher = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          watcher.disconnect();
          loadTyrePrices();
        },
        { rootMargin: "600px" }
      );
      watcher.observe(tyrePanel);
    } else {
      loadTyrePrices();
    }
  }

  if (location.hash === "#prices") {
    location.replace("#services");
  }
  if (location.hash === "#full-checklist") {
    openChecklist();
  }
  if (location.hash === "#tyres") {
    openTyreSize();
  }
  window.addEventListener("hashchange", () => {
    if (location.hash === "#full-checklist") openChecklist();
    if (location.hash === "#tyres") openTyreSize();
  });

  document.querySelectorAll("[data-tyre-size-book]").forEach((link) => {
    link.addEventListener("click", () => {
      const width = document.querySelector("#tyre-width")?.value || "";
      const profile = document.querySelector("#tyre-profile")?.value || "";
      const rim = document.querySelector("#tyre-rim")?.value || "";
      if (!notesField || !width || !profile || !rim) return;
      const line = `Tyre size: ${width}/${profile}R${rim}`;
      const current = notesField.value.trim();
      notesField.value = current.includes(line)
        ? current
        : current
          ? `${current}\n${line}`
          : line;
    });
  });

  const setStatus = (message, type, allowHtml = false) => {
    if (!status) return;
    status.hidden = false;
    status.classList.remove("is-success", "is-error");
    if (type) status.classList.add(type);
    if (allowHtml) status.innerHTML = message;
    else status.textContent = message;
  };

  const setLoading = (loading) => {
    if (!submitBtn) return;
    submitBtn.disabled = loading;
    submitBtn.innerHTML = loading ? TEXT.sending : submitLabel;
  };

  if (form && status) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();

      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }

      const data = new FormData(form);
      const payload = {
        name: data.get("name") || "",
        email: data.get("email") || "",
        phone: data.get("phone") || "",
        vehicle: data.get("vehicle") || "",
        registration: data.get("rego") || "—",
        preferred_date: data.get("date") || "—",
        preferred_time: data.get("time") || "—",
        help_with: data.get("help") || "",
        notes: data.get("notes") || "—",
        _subject: `Booking enquiry: ${data.get("help") || "Service"} — ${data.get("name") || ""}`,
      };

      setLoading(true);
      setStatus(TEXT.sendingStatus, null);

      try {
        const response = await fetch(FORM_ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(payload),
        });

        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(result.error || result.message || "Something went wrong sending the form.");
        }

        form.reset();
        setStatus(TEXT.success, "is-success");
      } catch (error) {
        setStatus(TEXT.error, "is-error", true);
        console.error(error);
      } finally {
        setLoading(false);
      }
    });
  }
})();

/* Dental Treatment Quote — plain JS, no build step. Data lives in localStorage. */
(() => {
  "use strict";

  const LS_SETTINGS = "dq.settings";
  const LS_QUOTE = "dq.current";
  const LS_SAVED = "dq.saved";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function load(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  function store(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* storage unavailable */ }
  }

  function defaultSettings() {
    const s = clone(window.DEFAULT_SETTINGS);
    s.items.forEach((it) => (it.id = uid()));
    return s;
  }

  // Bring settings saved by an older version up to date.
  function migrate(s) {
    const d = window.DEFAULT_SETTINGS;
    if (!s.clinic || s.clinic.name === "Your Clinic") s.clinic = Object.assign({}, d.clinic, s.clinic, s.clinic && s.clinic.name === "Your Clinic" ? { name: d.clinic.name, address: s.clinic.address || d.clinic.address } : {});
    for (const k of ["visit1Label", "visit2Label", "validDays", "currency"]) if (s[k] == null) s[k] = d[k];
    if (!s.version) s.terms = d.terms;
    s.items.forEach((it) => {
      it.id = it.id || uid();
      if (!it.vis) it.vis = window.inferVis(it.name);
      if (!it.visit) it.visit = /on implant/i.test(it.name) ? 2 : 1;
    });
    delete s.depositPct;
    s.version = d.version;
    return s;
  }

  const pad = (n) => String(n).padStart(2, "0");
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  function newQuote() {
    const iso = today();
    return {
      id: uid(),
      number: `Q-${iso.replace(/-/g, "")}-${String(Math.floor(Math.random() * 900) + 100)}`,
      date: iso,
      patient: { name: "", country: "", contact: "" },
      lines: [],
      twoVisits: false,
      discount: 0,
      discountType: "pct",
      notes: "",
    };
  }

  let settings = migrate(load(LS_SETTINGS) || defaultSettings());
  let quote = load(LS_QUOTE) || newQuote();
  let saved = load(LS_SAVED) || [];
  const selected = new Set();

  const saveSettings = () => store(LS_SETTINGS, settings);
  const saveQuote = () => store(LS_QUOTE, quote);
  saveSettings();

  // ---------- money ----------
  function money(n) {
    try {
      return new Intl.NumberFormat("en-GB", {
        style: "currency",
        currency: settings.currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
      }).format(n);
    } catch {
      return `${settings.currency} ${n.toFixed(2)}`;
    }
  }
  const round2 = (n) => Math.round(n * 100) / 100;
  const lineVisit = (q, l) => (q.twoVisits && +l.visit === 2 ? 2 : 1);

  // Payment is either all at once (1 visit) or each visit paid at that visit.
  function calc(q = quote) {
    const by = { 1: 0, 2: 0 };
    q.lines.forEach((l) => (by[lineVisit(q, l)] += (+l.price || 0) * (+l.qty || 0)));
    const subtotal = by[1] + by[2];
    let disc = +q.discount || 0;
    disc = q.discountType === "pct" ? (subtotal * Math.min(disc, 100)) / 100 : Math.min(disc, subtotal);
    const f = subtotal ? disc / subtotal : 0;
    const v1 = round2(by[1] * (1 - f));
    const v2 = round2(by[2] * (1 - f));
    return { subtotal: round2(subtotal), disc: round2(disc), total: round2(v1 + v2), v1, v2, two: !!q.twoVisits };
  }

  // ---------- tooth chart (FDI numbering) ----------
  const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
  const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

  function toothKind(n) {
    const p = n % 10;
    return p >= 6 ? "molar" : p >= 4 ? "premolar" : p === 3 ? "canine" : "incisor";
  }

  function renderChart() {
    const treated = new Set();
    quote.lines.forEach((l) => (l.teeth || []).forEach((t) => treated.add(t)));
    const row = (arr, cls) =>
      `<div class="arch ${cls}">` +
      arr
        .map((n) => {
          const c = ["tooth", toothKind(n), selected.has(n) ? "sel" : "", treated.has(n) ? "has" : ""].join(" ");
          return `<button class="${c}" data-tooth="${n}" title="Tooth ${n}"><span>${n}</span></button>`;
        })
        .join("") +
      `</div>`;
    $("#chart").innerHTML = row(UPPER, "upper") + `<div class="midline"></div>` + row(LOWER, "lower");
    const s = [...selected].sort((a, b) => a - b);
    $("#selInfo").textContent = s.length ? `${s.length} selected: ${s.join(", ")}` : "";
  }

  $("#chart").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tooth]");
    if (!b) return;
    const n = +b.dataset.tooth;
    selected.has(n) ? selected.delete(n) : selected.add(n);
    renderChart();
  });

  $$("[data-select]").forEach((b) =>
    b.addEventListener("click", () => {
      const m = b.dataset.select;
      if (m === "none") selected.clear();
      else (m === "upper" ? UPPER : m === "lower" ? LOWER : [...UPPER, ...LOWER]).forEach((n) => selected.add(n));
      renderChart();
    })
  );

  // ---------- treatment buttons ----------
  function categories() {
    const cats = [];
    settings.items.forEach((i) => cats.includes(i.cat) || cats.push(i.cat));
    return cats;
  }

  function renderTreatments() {
    $("#treatments").innerHTML = categories()
      .map(
        (cat) =>
          `<div class="cat"><h3>${esc(cat)}</h3><div class="tgrid">` +
          settings.items
            .filter((i) => i.cat === cat)
            .map(
              (i) =>
                `<button class="treat" data-item="${i.id}">
                  <span class="tname">${esc(i.name)}</span>
                  <span class="tprice">${i.price ? money(+i.price) : "Included"}${i.perTooth ? " <em>/ tooth</em>" : ""}</span>
                </button>`
            )
            .join("") +
          `</div></div>`
      )
      .join("");
  }

  $("#treatments").addEventListener("click", (e) => {
    const b = e.target.closest("[data-item]");
    if (!b) return;
    const item = settings.items.find((i) => i.id === b.dataset.item);
    if (item) addItem(item);
  });

  function addItem(item) {
    const teeth = [...selected].sort((a, b) => a - b);
    const base = { id: uid(), itemId: item.id, name: item.name, price: +item.price, visit: +item.visit || 1, vis: item.vis || window.inferVis(item.name) };
    if (teeth.length) {
      // per-tooth: one per tooth. Otherwise 1 unit, teeth only mark where it is (for 3D).
      quote.lines.push({ ...base, qty: item.perTooth ? teeth.length : 1, teeth });
      selected.clear();
    } else {
      const ex = quote.lines.find((l) => l.itemId === item.id && !(l.teeth && l.teeth.length));
      if (ex) ex.qty += 1;
      else quote.lines.push({ ...base, qty: 1, teeth: [] });
    }
    if (base.visit === 2 && !quote.twoVisits) {
      quote.twoVisits = true;
      toast(`Added: ${item.name} — switched to 2 visits`);
    } else toast(`Added: ${item.name}`);
    saveQuote();
    renderQuote();
    renderChart();
  }

  // ---------- quote lines & summary ----------
  function renderLines() {
    if (!quote.lines.length) {
      $("#lines").innerHTML = `<p class="empty">No treatments yet. Click a treatment to add it.</p>`;
      return;
    }
    const order = quote.twoVisits ? [...quote.lines].sort((a, b) => lineVisit(quote, a) - lineVisit(quote, b)) : quote.lines;
    $("#lines").innerHTML = order
      .map((l) => {
        const v = lineVisit(quote, l);
        return `
      <div class="line" data-line="${l.id}">
        <div class="lmain">
          <div class="lname">${esc(l.name)}</div>
          ${l.teeth && l.teeth.length ? `<div class="lteeth">Teeth: ${l.teeth.join(", ")}</div>` : ""}
          <div class="lctrl">
            <button class="qbtn" data-act="dec" aria-label="Less">−</button>
            <input class="qty" type="number" min="0" value="${l.qty}" data-field="qty" />
            <span class="x">×</span>
            <input class="price" type="number" min="0" step="any" value="${l.price}" data-field="price" />
            ${quote.twoVisits ? `<span class="vpick"><button data-act="v1" class="${v === 1 ? "on" : ""}">V1</button><button data-act="v2" class="${v === 2 ? "on" : ""}">V2</button></span>` : ""}
          </div>
        </div>
        <div class="lright">
          <strong>${l.price ? money(round2(l.qty * l.price)) : "Included"}</strong>
          <button class="del" data-act="del" aria-label="Remove">✕</button>
        </div>
      </div>`;
      })
      .join("");
  }

  function renderSummary() {
    const c = calc();
    $("#subtotal").textContent = money(c.subtotal);
    $("#discountLine").hidden = !c.disc;
    $("#discountAmt").textContent = "− " + money(c.disc);
    $("#total").textContent = money(c.total);
    $("#quoteNo").textContent = quote.number;
    $$("#visitMode button").forEach((b) => b.classList.toggle("on", (+b.dataset.visits === 2) === !!quote.twoVisits));
    $("#visitTotals").innerHTML = c.two
      ? `<div class="row visit"><span>${esc(settings.visit1Label)}<small>Paid at visit 1</small></span><strong>${money(c.v1)}</strong></div>
         <div class="row visit"><span>${esc(settings.visit2Label)}<small>Paid at visit 2</small></span><strong>${money(c.v2)}</strong></div>`
      : `<div class="row visit"><span>Single visit<small>Paid in full at the clinic</small></span><strong>${money(c.total)}</strong></div>`;
  }

  function renderQuote() {
    renderLines();
    renderSummary();
    if (window.Viz3D) window.Viz3D.update(quote.lines);
    renderLegend();
  }

  function legendTypes(lines) {
    const out = [];
    lines.forEach((l) => {
      const v = l.vis || window.inferVis(l.name);
      if (v && v !== "none" && !out.includes(v)) out.push(v);
    });
    return out;
  }
  function legendHTML(lines) {
    return legendTypes(lines)
      .map((v) => `<span class="lg"><i style="background:${window.VIS_TYPES[v].color}"></i>${esc(window.VIS_TYPES[v].label)}</span>`)
      .join("");
  }
  function renderLegend() {
    $("#vizLegend").innerHTML = legendHTML(quote.lines);
  }

  $("#visitMode").addEventListener("click", (e) => {
    const b = e.target.closest("[data-visits]");
    if (!b) return;
    quote.twoVisits = b.dataset.visits === "2";
    saveQuote();
    renderQuote();
  });

  $("#lines").addEventListener("click", (e) => {
    const lineEl = e.target.closest("[data-line]");
    const act = e.target.dataset.act;
    if (!lineEl || !act) return;
    const l = quote.lines.find((x) => x.id === lineEl.dataset.line);
    if (act === "del") quote.lines = quote.lines.filter((x) => x !== l);
    if (act === "v1" || act === "v2") l.visit = act === "v2" ? 2 : 1;
    if (act === "dec") {
      l.qty = Math.max(0, l.qty - 1);
      if (l.teeth && l.teeth.length > l.qty && l.qty > 0) l.teeth = l.teeth.slice(0, l.qty);
      if (l.qty === 0) quote.lines = quote.lines.filter((x) => x !== l);
    }
    saveQuote();
    renderQuote();
    renderChart();
  });

  $("#lines").addEventListener("change", (e) => {
    const f = e.target.dataset.field;
    const lineEl = e.target.closest("[data-line]");
    if (!f || !lineEl) return;
    const l = quote.lines.find((x) => x.id === lineEl.dataset.line);
    l[f] = Math.max(0, parseFloat(e.target.value) || 0);
    saveQuote();
    renderQuote();
  });

  function bindQuoteFields() {
    const map = [
      ["#pName", () => quote.patient.name, (v) => (quote.patient.name = v)],
      ["#pCountry", () => quote.patient.country, (v) => (quote.patient.country = v)],
      ["#pContact", () => quote.patient.contact, (v) => (quote.patient.contact = v)],
      ["#notes", () => quote.notes, (v) => (quote.notes = v)],
      ["#discount", () => quote.discount, (v) => (quote.discount = Math.max(0, parseFloat(v) || 0))],
      ["#discountType", () => quote.discountType, (v) => (quote.discountType = v)],
    ];
    map.forEach(([sel, get]) => ($(sel).value = get()));
    return map;
  }
  bindQuoteFields().forEach(([sel, , set]) =>
    $(sel).addEventListener("input", (e) => {
      set(e.target.value);
      saveQuote();
      renderSummary();
    })
  );

  $("#btnNew").addEventListener("click", () => {
    if (quote.lines.length && !confirm("Start a new quote? Unsaved changes to this one will be lost.")) return;
    quote = newQuote();
    selected.clear();
    saveQuote();
    bindQuoteFields();
    renderAll();
  });

  $("#btnSave").addEventListener("click", () => {
    quote.savedAt = new Date().toISOString();
    const i = saved.findIndex((q) => q.id === quote.id);
    if (i >= 0) saved[i] = clone(quote);
    else saved.unshift(clone(quote));
    store(LS_SAVED, saved);
    renderSaved();
    toast("Quote saved");
  });

  // ---------- PDF / print document ----------
  function addDays(iso, n) {
    const d = new Date(iso + "T00:00:00");
    d.setDate(d.getDate() + n);
    return d;
  }
  const fmtDate = (d) =>
    (d instanceof Date ? d : new Date(d + "T00:00:00")).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  let lastImgs = null;

  function tableHTML(lines) {
    const rows = lines
      .map(
        (l) => `<tr>
          <td>${esc(l.name)}</td>
          <td>${l.teeth && l.teeth.length ? l.teeth.join(", ") : "—"}</td>
          <td class="r">${l.qty}</td>
          <td class="r">${l.price ? money(+l.price) : "Included"}</td>
          <td class="r">${l.price ? money(round2(l.qty * l.price)) : "Included"}</td>
        </tr>`
      )
      .join("");
    return `<table class="d-table">
      <thead><tr><th>Treatment</th><th>Teeth</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Amount</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="5">—</td></tr>`}</tbody></table>`;
  }

  function docHTML(imgs) {
    const c = calc();
    const cl = settings.clinic;
    const contact = [cl.phone, cl.email, cl.web].filter(Boolean).map(esc).join("  ·  ");
    const legend = legendHTML(quote.lines);
    const discLabel = quote.discountType === "pct" ? ` (${quote.discount}%)` : "";

    const visits = c.two
      ? [1, 2]
          .map((v) => {
            const ls = quote.lines.filter((l) => lineVisit(quote, l) === v);
            return `<div class="d-visit">
              <div class="d-vhead"><span>${esc(v === 1 ? settings.visit1Label : settings.visit2Label)}</span></div>
              ${tableHTML(ls)}
              <div class="d-vpay"><span>Paid at visit ${v}${c.disc ? " (after discount)" : ""}</span><strong>${money(v === 1 ? c.v1 : c.v2)}</strong></div>
            </div>`;
          })
          .join("")
      : `<div class="d-visit">${tableHTML(quote.lines)}</div>`;

    const images = imgs
      ? `<div class="d-hero"><img src="${imgs.front}" /></div>
         <div class="d-sides">
           <figure><img src="${imgs.right}" /><figcaption>Right side</figcaption></figure>
           <figure><img src="${imgs.left}" /><figcaption>Left side</figcaption></figure>
         </div>`
      : `<p class="d-noimg">3D view not available.</p>`;

    return `
    <div class="doc">
      <div class="d-page">
        <div class="d-head">
          <img class="d-logo" src="img/logo_gold.png" />
          <div class="d-meta">
            <div class="d-title">Treatment Plan &amp; Quote</div>
            <div>${esc(quote.number)}</div>
            <div>${fmtDate(quote.date)} · valid until ${fmtDate(addDays(quote.date, +settings.validDays || 30))}</div>
          </div>
        </div>
        <div class="d-body">
          <div class="d-patient">
            <div><span>Patient</span><strong>${esc(quote.patient.name) || "—"}</strong></div>
            ${quote.patient.country ? `<div><span>Country</span><strong>${esc(quote.patient.country)}</strong></div>` : ""}
            <div><span>Treatment</span><strong>${c.two ? "2 visits" : "1 visit"}</strong></div>
            <div class="d-ptotal"><span>Total</span><strong>${money(c.total)}</strong></div>
          </div>
          <h3 class="d-h">Your treatment in 3D</h3>
          ${images}
          ${legend ? `<div class="d-legend">${legend}</div>` : ""}
          <p class="d-illus">Illustration of the planned treatment — not a scan of your teeth. Tooth numbers use the international (FDI) system.</p>
        </div>
      </div>

      <div class="d-page d-break">
        <div class="d-body">
          <h3 class="d-h">Treatment &amp; price</h3>
          ${visits}
          <div class="d-totals">
            <div><span>Subtotal</span><span>${money(c.subtotal)}</span></div>
            ${c.disc ? `<div><span>Discount${discLabel}</span><span>− ${money(c.disc)}</span></div>` : ""}
            <div class="d-grand"><span>Total</span><span>${money(c.total)}</span></div>
            ${
              c.two
                ? `<div><span>Paid at visit 1</span><span>${money(c.v1)}</span></div><div><span>Paid at visit 2</span><span>${money(c.v2)}</span></div>`
                : `<div><span>Paid in full at the clinic</span><span>${money(c.total)}</span></div>`
            }
          </div>
          ${quote.notes ? `<div class="d-notes"><h4>Notes</h4><p>${esc(quote.notes).replace(/\n/g, "<br>")}</p></div>` : ""}
          ${settings.terms ? `<div class="d-terms">${esc(settings.terms)}</div>` : ""}
          <div class="d-foot">
            <strong>${esc(cl.name)}</strong>${cl.address ? `  ·  ${esc(cl.address)}` : ""}${contact ? `<br>${contact}` : ""}
          </div>
        </div>
      </div>
    </div>`;
  }

  async function getImages() {
    if (!window.Viz3D) return null;
    try {
      lastImgs = await window.Viz3D.snapshots(quote.lines);
    } catch (err) {
      console.error(err);
      lastImgs = null;
    }
    return lastImgs;
  }

  const fileName = () =>
    `${quote.number}${quote.patient.name ? " - " + quote.patient.name.replace(/[\\/:*?"<>|]/g, "") : ""}`;

  $("#btnPdf").addEventListener("click", async () => {
    if (!window.html2pdf) return alert("The PDF library could not load (no internet?). Use Print → Save as PDF instead.");
    $("#busy").hidden = false;
    try {
      const imgs = await getImages();
      const host = document.createElement("div");
      host.className = "pdf-host";
      host.innerHTML = docHTML(imgs);
      document.body.appendChild(host);
      await Promise.all([...host.querySelectorAll("img")].map((im) => (im.complete ? 0 : new Promise((r) => (im.onload = im.onerror = r)))));
      const sx = window.scrollX, sy = window.scrollY;
      window.scrollTo(0, 0); // html2canvas offsets the capture by the page scroll
      await window
        .html2pdf()
        .set({
          margin: 0,
          filename: fileName() + ".pdf",
          image: { type: "jpeg", quality: 0.95 },
          html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff", scrollX: 0, scrollY: 0 },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
          pagebreak: { mode: ["css"], before: ".d-break", avoid: ["tr", ".d-totals", ".d-notes", ".d-vpay"] },
        })
        .from(host.firstElementChild)
        .save();
      host.remove();
      window.scrollTo(sx, sy);
      toast("PDF downloaded");
    } catch (err) {
      console.error(err);
      alert("Could not create the PDF: " + err.message);
    } finally {
      $("#busy").hidden = true;
    }
  });

  $("#btnPrint").addEventListener("click", async () => {
    $("#printDoc").innerHTML = docHTML(await getImages());
    const prev = document.title;
    document.title = fileName();
    setTimeout(() => {
      window.print();
      document.title = prev;
    }, 150);
  });
  window.addEventListener("beforeprint", () => {
    if (!$("#printDoc").innerHTML) $("#printDoc").innerHTML = docHTML(lastImgs);
  });
  window.addEventListener("afterprint", () => ($("#printDoc").innerHTML = ""));

  // ---------- saved quotes ----------
  function renderSaved() {
    if (!saved.length) {
      $("#savedList").innerHTML = `<p class="empty">No saved quotes yet.</p>`;
      return;
    }
    $("#savedList").innerHTML =
      `<table class="saved-table"><thead><tr><th>Quote</th><th>Patient</th><th>Country</th><th>Date</th><th>Visits</th><th class="r">Total</th><th></th></tr></thead><tbody>` +
      saved
        .map(
          (q) => `<tr>
            <td>${esc(q.number)}</td>
            <td>${esc(q.patient.name) || "—"}</td>
            <td>${esc(q.patient.country)}</td>
            <td>${esc(q.date)}</td>
            <td>${q.twoVisits ? 2 : 1}</td>
            <td class="r">${money(calc(q).total)}</td>
            <td class="r nowrap">
              <button class="btn sm" data-open="${q.id}">Open</button>
              <button class="btn sm" data-dup="${q.id}">Duplicate</button>
              <button class="btn ghost sm" data-rm="${q.id}">Delete</button>
            </td></tr>`
        )
        .join("") +
      `</tbody></table>`;
  }

  $("#savedList").addEventListener("click", (e) => {
    const { open, dup, rm } = e.target.dataset;
    if (open || dup) {
      const q = clone(saved.find((x) => x.id === (open || dup)));
      if (dup) {
        const fresh = newQuote();
        Object.assign(q, { id: fresh.id, number: fresh.number, date: fresh.date, savedAt: undefined });
      }
      quote = q;
      selected.clear();
      saveQuote();
      bindQuoteFields();
      renderAll();
      showTab("quote");
    }
    if (rm && confirm("Delete this saved quote?")) {
      saved = saved.filter((x) => x.id !== rm);
      store(LS_SAVED, saved);
      renderSaved();
    }
  });

  // ---------- settings & price list ----------
  const setBrand = () => ($("#brandName").textContent = settings.clinic.name || "Dental Quote");

  function renderSettings() {
    $("#sName").value = settings.clinic.name;
    $("#sPhone").value = settings.clinic.phone;
    $("#sEmail").value = settings.clinic.email;
    $("#sWeb").value = settings.clinic.web;
    $("#sAddr").value = settings.clinic.address;
    $("#sCurrency").value = settings.currency;
    $("#sV1").value = settings.visit1Label;
    $("#sV2").value = settings.visit2Label;
    $("#sValid").value = settings.validDays;
    $("#sTerms").value = settings.terms;
    setBrand();
  }

  [
    ["#sName", (v) => (settings.clinic.name = v)],
    ["#sPhone", (v) => (settings.clinic.phone = v)],
    ["#sEmail", (v) => (settings.clinic.email = v)],
    ["#sWeb", (v) => (settings.clinic.web = v)],
    ["#sAddr", (v) => (settings.clinic.address = v)],
    ["#sCurrency", (v) => (settings.currency = v)],
    ["#sV1", (v) => (settings.visit1Label = v)],
    ["#sV2", (v) => (settings.visit2Label = v)],
    ["#sValid", (v) => (settings.validDays = Math.max(1, +v || 30))],
    ["#sTerms", (v) => (settings.terms = v)],
  ].forEach(([sel, set]) =>
    $(sel).addEventListener("input", (e) => {
      set(e.target.value);
      saveSettings();
      setBrand();
      renderTreatments();
      renderQuote();
      renderSaved();
    })
  );

  function renderPriceList() {
    $("#catList").innerHTML = categories().map((c) => `<option value="${esc(c)}">`).join("");
    const visOpts = (cur) =>
      Object.entries(window.VIS_TYPES)
        .map(([k, v]) => `<option value="${k}" ${k === cur ? "selected" : ""}>${esc(v.label)}</option>`)
        .join("");
    $("#priceRows").innerHTML = settings.items
      .map(
        (i) => `<tr data-pid="${i.id}">
          <td><input list="catList" data-f="cat" value="${esc(i.cat)}" /></td>
          <td><input data-f="name" value="${esc(i.name)}" /></td>
          <td><input type="number" min="0" step="any" data-f="price" value="${i.price}" /></td>
          <td class="c"><input type="checkbox" data-f="perTooth" ${i.perTooth ? "checked" : ""} /></td>
          <td><select data-f="visit"><option value="1" ${+i.visit !== 2 ? "selected" : ""}>1</option><option value="2" ${+i.visit === 2 ? "selected" : ""}>2</option></select></td>
          <td><select data-f="vis">${visOpts(i.vis)}</select></td>
          <td class="r"><button class="del" data-rmitem aria-label="Delete">✕</button></td>
        </tr>`
      )
      .join("");
  }

  $("#priceRows").addEventListener("change", (e) => {
    const tr = e.target.closest("[data-pid]");
    const f = e.target.dataset.f;
    if (!tr || !f) return;
    const it = settings.items.find((i) => i.id === tr.dataset.pid);
    const v = e.target.value;
    it[f] =
      f === "perTooth" ? e.target.checked :
      f === "price" ? Math.max(0, parseFloat(v) || 0) :
      f === "visit" ? +v :
      f === "vis" ? v : v.trim();
    if (f === "name" && it.vis === "none") it.vis = window.inferVis(it.name);
    saveSettings();
    renderTreatments();
    if (f === "cat" || f === "name") renderPriceList();
  });

  $("#priceRows").addEventListener("click", (e) => {
    if (!e.target.hasAttribute("data-rmitem")) return;
    const tr = e.target.closest("[data-pid]");
    settings.items = settings.items.filter((i) => i.id !== tr.dataset.pid);
    saveSettings();
    renderPriceList();
    renderTreatments();
  });

  $("#btnAddItem").addEventListener("click", () => {
    const cats = categories();
    settings.items.push({ id: uid(), cat: cats[cats.length - 1] || "Other", name: "New treatment", price: 0, perTooth: false, visit: 1, vis: "none" });
    saveSettings();
    renderPriceList();
    renderTreatments();
    const last = $("#priceRows tr:last-child [data-f=name]");
    last.focus();
    last.select();
  });

  $("#btnResetPrices").addEventListener("click", () => {
    if (!confirm("Replace your price list and clinic settings with the defaults?")) return;
    settings = defaultSettings();
    saveSettings();
    renderAll();
  });

  // ---------- import / export ----------
  function download(name, data) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function readJSON(input, cb) {
    const f = input.files[0];
    if (!f) return;
    f.text()
      .then((t) => cb(JSON.parse(t)))
      .catch(() => alert("That file is not a valid export."))
      .finally(() => (input.value = ""));
  }

  $("#btnExportPrices").addEventListener("click", () => download("price-list.json", settings));
  $("#importPrices").addEventListener("change", (e) =>
    readJSON(e.target, (data) => {
      if (!data || !Array.isArray(data.items)) throw new Error("bad");
      settings = migrate(Object.assign(defaultSettings(), data));
      saveSettings();
      renderAll();
      toast("Price list imported");
    })
  );

  $("#btnExportQuotes").addEventListener("click", () => download("saved-quotes.json", saved));
  $("#importQuotes").addEventListener("change", (e) =>
    readJSON(e.target, (data) => {
      if (!Array.isArray(data)) throw new Error("bad");
      const ids = new Set(saved.map((q) => q.id));
      data.forEach((q) => ids.has(q.id) || saved.push(q));
      store(LS_SAVED, saved);
      renderSaved();
      toast(`Imported ${data.length} quote(s)`);
    })
  );

  // ---------- tabs, toast ----------
  function showTab(name) {
    $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
    $$("main.page").forEach((p) => (p.hidden = p.id !== `tab-${name}`));
    if (name === "quote" && window.Viz3D) window.Viz3D.resize();
  }
  $$(".tab").forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab)));

  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
  }

  function renderAll() {
    renderSettings();
    renderChart();
    renderTreatments();
    renderQuote();
    renderPriceList();
    renderSaved();
  }

  // The 3D module loads after this script; it calls this when ready.
  window.DQ = { getLines: () => quote.lines, docHTML: async () => docHTML(await getImages()) };
  $$("[data-view]").forEach((b) => b.addEventListener("click", () => window.Viz3D && window.Viz3D.view(b.dataset.view)));

  renderAll();
})();

/* Dental Treatment Quote — plain JS, no build step. Data lives in localStorage.
   Plan logic (requests, visits, stay, totals) is in js/plan.js; this file is the screens and the PDF. */
(() => {
  "use strict";

  const LS_SETTINGS = "dq.settings";
  const LS_QUOTE = "dq.current";
  const LS_SAVED = "dq.saved";
  const LS_LANG = "dq.lang";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const { t, tx, tri, LANGS, VIS_COLORS, CATS, UNITS, VIS_KEYS, Plan: P } = window;

  function load(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  function store(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* storage unavailable */ }
  }

  let lang = load(LS_LANG);
  if (!LANGS.includes(lang)) lang = "en";
  const T = (k, v) => t(k, lang, v);

  // ---------- settings ----------
  function defaultSettings() {
    const s = clone(window.DEFAULT_SETTINGS);
    s.items.forEach((it) => (it.id = uid()));
    return s;
  }

  // Older settings: v<3 get the new price list (clinic kept); v3 keeps its prices and gains the new items.
  function migrate(s) {
    const d = window.DEFAULT_SETTINGS;
    if (!s || !Array.isArray(s.items)) return defaultSettings();
    if (!s.version || s.version < 3) {
      const fresh = defaultSettings();
      fresh.clinic = Object.assign({}, fresh.clinic, s.clinic || {});
      if (!fresh.clinic.name || fresh.clinic.name === "Your Clinic") fresh.clinic.name = d.clinic.name;
      fresh.currency = s.currency || d.currency;
      return fresh;
    }
    if (s.version < 4) {
      for (const it of d.items) if (!s.items.some((x) => x.key === it.key)) s.items.push(Object.assign(clone(it), { id: uid() }));
      const tr = s.items.find((i) => i.key === "transfer");
      if (tr && tr.unit === "once") {
        tr.unit = "trip";
        // the old default text said "one total price"; it is now per trip
        if (!tr.info || !tr.info.en || tr.info.en.startsWith("Airport pick-up when you arrive")) tr.info = tri("exp.transfer");
      }
      s.version = 4;
    }
    s.defaultBrand = s.defaultBrand || d.defaultBrand;
    s.travelDefaults = Object.assign({}, d.travelDefaults, s.travelDefaults || {});
    s.clinic = Object.assign({}, d.clinic, s.clinic);
    s.items.forEach((it) => {
      it.id = it.id || uid();
      if (typeof it.name === "string") it.name = { en: it.name };
      it.name = it.name || { en: "" };
      it.info = it.info || {};
      it.price = P.priceOf(it.price);
      if (!UNITS.includes(it.unit)) it.unit = "once";
      if (!VIS_KEYS.includes(it.vis)) it.vis = "none";
      if (!CATS.includes(it.cat)) it.cat = "other";
      it.visit = +it.visit === 2 ? 2 : 1;
    });
    return s;
  }

  const pad = (n) => String(n).padStart(2, "0");
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const defPricing = () => ({ mode: "itemized", perVisit: [null, null], total: null, split: [null, null] });

  function newQuote() {
    const iso = today();
    return {
      version: 4,
      id: uid(),
      number: `Q-${iso.replace(/-/g, "")}-${String(Math.floor(Math.random() * 900) + 100)}`,
      date: iso,
      patient: { name: "", expected: "" },
      lines: [],
      twoVisits: false,
      discount: 0,
      discountType: "pct",
      notes: "",
      internalNotes: "",
      lang,
      currency: settings.currency,
      trips: [P.newTrip(null, null, settings.travelDefaults)],
      travelPrices: P.travelSnapshot(settings),
      pricing: defPricing(),
      healing: { min: 3, max: 6 },
      request: "",
    };
  }

  // Saved quotes are never repriced: old lines keep their prices, quantities and teeth.
  function migrateQuote(q) {
    if (!q || !Array.isArray(q.lines)) return newQuote();
    q.patient = Object.assign({ name: "", expected: "" }, q.patient);
    if (!LANGS.includes(q.lang)) q.lang = lang;
    q.lines = q.lines.map(P.migrateLine);
    if (!q.version || q.version < 4) {
      q.trips = null; // its hotel / transfer lines stay as they were typed
      q.legacy = true;
      q.version = 4;
    }
    q.currency = q.currency || settings.currency;
    q.pricing = Object.assign(defPricing(), q.pricing || {});
    q.healing = q.healing || { min: 3, max: 6 };
    q.internalNotes = q.internalNotes || "";
    q.notes = q.notes || "";
    if (q.trips) {
      q.travelPrices = q.travelPrices || P.travelSnapshot(settings);
      q.trips.forEach((tr) => P.TRAVEL.forEach((k) => (tr[k] ||= "unset")));
    }
    return q;
  }

  let settings = migrate(load(LS_SETTINGS));
  let quote = migrateQuote(load(LS_QUOTE));
  let saved = (load(LS_SAVED) || []).map(migrateQuote);
  const selected = new Set();
  let mode = null; // {type:"place", item} | {type:"edit", lineId}
  let vizState = "final";
  let review = null; // {req, built, preview}
  const history = [];

  const saveSettings = () => store(LS_SETTINGS, settings);
  const saveQuote = () => store(LS_QUOTE, quote);
  saveSettings();

  function remember() {
    history.push(JSON.stringify(quote));
    if (history.length > 30) history.shift();
    $("#btnUndo").disabled = false;
  }

  // ---------- money & dates ----------
  const LOCALE = { en: "en-GB", fr: "fr-FR", ar: "ar-u-nu-latn" };
  function money(n, lg = lang, cur = quote.currency || settings.currency) {
    try {
      return new Intl.NumberFormat(lg === "fr" ? "fr-FR" : "en-GB", {
        style: "currency",
        currency: cur,
        minimumFractionDigits: 0,
        maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
      }).format(n);
    } catch {
      return `${cur} ${(+n).toFixed(2)}`;
    }
  }
  const m = (n, lg, cur) => `<bdi class="money">${esc(money(n, lg, cur))}</bdi>`;
  const mc = (c, lg, cur) => (c == null ? `<span class="pend">${esc(t("q.pending", lg || lang))}</span>` : m(c / 100, lg, cur));
  const lineVisit = (q, l) => (q.twoVisits && +l.visit === 2 ? 2 : 1);

  function addMonths(iso, n) {
    const d = new Date(iso + "T00:00:00");
    d.setMonth(d.getMonth() + n);
    return d;
  }
  function fmtDate(d, lg = lang) {
    if (!d) return "";
    const dt = d instanceof Date ? d : new Date(d + "T00:00:00");
    if (isNaN(dt)) return String(d);
    return dt.toLocaleDateString(LOCALE[lg] || "en-GB", { day: "numeric", month: "long", year: "numeric" });
  }

  const calc = (q = quote) => P.totals(q, settings);
  const allLines = (q = quote) => q.lines.concat(P.travelLines(q, settings));

  // ---------- teeth ----------
  const { UPPER, LOWER, jawOf, sortT } = P;
  function toothKind(n) {
    const p = n % 10;
    return p >= 6 ? "molar" : p >= 4 ? "premolar" : p === 3 ? "canine" : "incisor";
  }
  const visColor = (l) => (l.allon ? VIS_COLORS.allon : l.bridge ? VIS_COLORS.crown : VIS_COLORS[l.vis] || "#b0b8b5");

  function implantTeeth() {
    const s = new Set();
    quote.lines.forEach((l) => l.vis === "implant" && l.teeth.forEach((n) => s.add(n)));
    return s;
  }
  function allonJaws() {
    const s = new Set();
    quote.lines.forEach((l) => l.allon && (l.jaws.length ? l.jaws : [l.jaw]).forEach((j) => j && s.add(j)));
    return s;
  }
  // crowns going on implants (or on an All-on jaw) are made at the second visit
  function onImplants(teeth) {
    if (!teeth.length) return false;
    const imp = implantTeeth();
    const full = allonJaws();
    return teeth.every((n) => imp.has(n) || full.has(jawOf(n)));
  }

  // ---------- line text ----------
  const lineName = (l, lg = lang) => {
    if (l.allon && l.vis === "implant") return `All-on-${l.allon} · ${tx(l.names, lg)}`;
    return tx(l.names, lg);
  };

  function lineWhere(l, lg = lang) {
    const parts = [];
    if (l.travel) return "";
    if (l.jaw && (l.unit === "jaw" || l.allon || l.bridge || l.pending)) parts.push(t("loc." + l.jaw, lg));
    else if (l.unit === "jaw") l.jaws.forEach((j) => parts.push(t("loc." + j, lg)));
    if (l.unit === "side") l.sides.forEach((s) => parts.push(t("loc." + s, lg)));
    // in Arabic, keep the tooth list left-to-right (otherwise "12, 14, 16" shows reversed)
    if (l.teeth.length && !l.bridge) parts.push(lg === "ar" ? `⁦${sortT(l.teeth).join(", ")}⁩` : sortT(l.teeth).join(", "));
    if (l.bridge) parts.push(t("where.units", lg, { n: l.units || l.teeth.length }));
    if (l.pending && (l.unit === "tooth" || l.unit === "cc")) parts.push(t("where.pending", lg));
    if (l.pending && l.unit === "jaw" && !l.jaw) parts.push(t("where.jawPending", lg));
    if (l.pending && l.unit === "side") parts.push(t("where.sidePending", lg));
    return parts.join(" · ");
  }

  const mismatch = (l) => l.unit === "tooth" && !l.bridge && l.teeth.length > 0 && l.qty != null && l.teeth.length !== +l.qty;

  // ---------- tooth chart (FDI numbering) ----------
  function renderChart() {
    const marks = {};
    quote.lines.forEach((l) => {
      if (l.vis === "none" || l.billing === "excluded") return;
      l.teeth.forEach((n) => {
        const c = visColor(l);
        (marks[n] ||= []).includes(c) || marks[n].push(c);
      });
    });
    const editLine = mode && mode.type === "edit" ? quote.lines.find((l) => l.id === mode.lineId) : null;
    const isSel = (n) => (editLine ? editLine.teeth.includes(n) : selected.has(n));
    const row = (arr, cls) =>
      `<div class="arch ${cls}">` +
      arr
        .map((n) => {
          const c = ["tooth", toothKind(n), isSel(n) ? "sel" : "", marks[n] ? "has" : ""].join(" ");
          const dots = (marks[n] || []).slice(0, 3).map((col) => `<i style="background:${col}"></i>`).join("");
          return `<button class="${c}" data-tooth="${n}" title="${n}"><span class="dots">${dots}</span><span>${n}</span></button>`;
        })
        .join("") +
      `</div>`;
    $("#chart").innerHTML = row(UPPER, "upper") + `<div class="midline"></div>` + row(LOWER, "lower");

    // lines still waiting for positions
    const pend = quote.lines.filter((l) => l.pending && (l.unit === "tooth" || l.unit === "cc") && l.qty);
    $("#chartPending").innerHTML = pend.length
      ? `<strong>${esc(T("chart.pendingTitle"))}</strong> ` +
        pend.map((l) => `<button class="btn ghost xs" data-place="${l.id}">📍 ${esc(lineName(l))} × ${l.qty}${l.jaw ? " · " + esc(T("loc." + l.jaw)) : ""}</button>`).join(" ")
      : "";

    const banner = $("#chartBanner");
    if (mode && mode.type === "place") {
      banner.hidden = false;
      banner.innerHTML = `<span>${esc(T("place.msg", { name: tx(mode.item.name, lang) }))}</span>
        <button class="btn primary sm" data-banner="add">${esc(T("place.add"))}</button>
        <button class="btn ghost sm" data-banner="cancel">${esc(T("place.cancel"))}</button>`;
    } else if (editLine) {
      const want = editLine.qty != null && editLine.unit === "tooth" && !editLine.bridge ? ` (${editLine.teeth.length} / ${editLine.qty})` : "";
      banner.hidden = false;
      banner.innerHTML = `<span>${esc(T("edit.msg", { name: lineName(editLine) }))}${esc(want)}</span>
        <button class="btn primary sm" data-banner="done">${esc(T("edit.done"))}</button>`;
    } else {
      banner.hidden = true;
      banner.innerHTML = "";
    }
    $("#chartCard").classList.toggle("placing", !!mode);
    const s = sortT(selected);
    $("#selInfo").textContent = !editLine && s.length ? T("chart.selected", { n: s.length, list: s.join(", ") }) : "";
  }

  $("#chart").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tooth]");
    if (!b) return;
    const n = +b.dataset.tooth;
    if (mode && mode.type === "edit") {
      const l = quote.lines.find((x) => x.id === mode.lineId);
      if (!l) return;
      const follow = l.unit === "tooth" && !l.bridge && (l.qty == null || l.qty === l.teeth.length) && !l.pending;
      l.teeth = l.teeth.includes(n) ? l.teeth.filter((x) => x !== n) : sortT([...l.teeth, n]);
      if (follow) l.qty = l.units = l.teeth.length;
      if (l.unit === "cc" && l.qty == null) l.qty = l.teeth.length;
      l.pending = !l.teeth.length && (l.unit === "tooth" || l.unit === "cc");
      if (l.teeth.length) l.jaw = l.teeth.every((x) => jawOf(x) === jawOf(l.teeth[0])) ? jawOf(l.teeth[0]) : null;
      l.edited.teeth = true;
      saveQuote();
      renderQuote();
    } else {
      selected.has(n) ? selected.delete(n) : selected.add(n);
    }
    renderChart();
  });

  $("#chartPending").addEventListener("click", (e) => {
    const id = e.target.closest("[data-place]")?.dataset.place;
    if (!id) return;
    selected.clear();
    mode = { type: "edit", lineId: id };
    renderChart();
    renderLines();
  });

  $("#chartBanner").addEventListener("click", (e) => {
    const a = e.target.dataset.banner;
    if (!a) return;
    if (a === "add") {
      if (!selected.size) return toast(T("place.none"));
      const item = mode.item;
      mode = null;
      addItem(item, { teeth: sortT(selected) });
      return;
    }
    if (a === "done") {
      const l = quote.lines.find((x) => x.id === mode.lineId);
      if (l && l.unit === "tooth" && !l.teeth.length && !l.qty) quote.lines = quote.lines.filter((x) => x !== l);
      if (l) normalize();
      saveQuote();
    }
    mode = null;
    selected.clear();
    renderQuote();
    renderChart();
  });

  $$("[data-select]").forEach((b) =>
    b.addEventListener("click", () => {
      if (mode && mode.type === "edit") return;
      const s = b.dataset.select;
      if (s === "none") selected.clear();
      else (s === "upper" ? UPPER : s === "lower" ? LOWER : [...UPPER, ...LOWER]).forEach((n) => selected.add(n));
      renderChart();
    })
  );

  // ---------- modal ----------
  function openModal({ title, body = "", buttons, read, wide }) {
    return new Promise((resolve) => {
      const box = $("#modal");
      $("#mTitle").textContent = title;
      $("#mBody").innerHTML = body;
      box.querySelector(".modal-box").classList.toggle("wide", !!wide);
      $("#mBtns").innerHTML = buttons
        .map((b, i) => `<button class="btn ${b.primary ? "primary" : b.value === null ? "ghost" : ""}" data-mi="${i}">${esc(b.label)}</button>`)
        .join("");
      box.hidden = false;
      const done = (v) => {
        box.hidden = true;
        box.onclick = null;
        resolve(v);
      };
      box.onclick = (e) => {
        if (e.target === box) return done(null);
        const i = e.target.dataset.mi;
        if (i == null) return;
        const v = buttons[+i].value;
        done(v === null ? null : read ? read(v) : v);
      };
    });
  }

  const askJaw = () =>
    openModal({
      title: T("modal.jaw"),
      buttons: [
        { label: T("loc.upper"), value: ["upper"] },
        { label: T("loc.lower"), value: ["lower"] },
        { label: T("modal.both"), value: ["upper", "lower"] },
        { label: T("modal.cancel"), value: null },
      ],
    });
  const askSide = () =>
    openModal({
      title: T("modal.side"),
      buttons: [
        { label: T("loc.right"), value: ["right"] },
        { label: T("loc.left"), value: ["left"] },
        { label: T("modal.both"), value: ["right", "left"] },
        { label: T("modal.cancel"), value: null },
      ],
    });

  // ---------- request box: one sentence → plan (with a review step) ----------
  const TEMPLATES = {
    ao6: "All-on-6 both jaws",
    ao4: "All-on-4 both jaws",
    fullz: "Full zirconium",
    implz: "3 upper implants, 3 zirconium",
    healed: "Healed implants, final 12 zirconium units upper",
  };
  function qText(q, lg = lang) {
    const v = Object.assign({}, q.vars || {});
    if (v.what) v.what = t("what." + v.what, lg);
    return t(q.key, lg, v);
  }

  function readRequest(req) {
    const built = P.build(req, settings);
    const sim = clone(quote);
    sim.lines = sim.lines.map((l) => Object.assign({}, l));
    if (!built.questions.some((q) => q.blocking)) P.apply(sim, req, built, settings);
    const replaced = quote.lines.filter((l) => ["template", "text"].includes(l.source) && built.touched.has(l.group));
    review = { req, built, sim, replaced };
    renderReview();
  }

  function renderReview() {
    const box = $("#reqReview");
    if (!review) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    const { req, built, sim, replaced } = review;
    const blocking = built.questions.filter((q) => q.blocking);
    const asks = built.questions.filter((q) => !q.blocking);
    const row = (l) => `<li><i class="dot" style="background:${visColor(l)}"></i><strong>${esc(lineName(l))}</strong>
      <span class="rv-q">× ${l.qty == null ? "?" : l.qty}</span>
      <span class="rv-w">${esc(lineWhere(l))}</span>
      <span class="rv-v">${esc(T("visit.short", { n: l.visit }))}</span></li>`;
    const byVisit = [1, 2].map((v) => built.lines.filter((l) => l.visit === v)).filter((x) => x.length);
    const o = req.opts;
    const facts = [];
    if (o.patient && o.patient.name) facts.push(T("rv.patient", { name: o.patient.name }));
    if (o.lang) facts.push(T("rv.lang", { lang: T("langname." + o.lang) }));
    if (o.currency) facts.push(T("rv.currency", { cur: o.currency }));
    if (o.pricing) facts.push(T("rv.pricing." + o.pricing.mode, { a: o.pricing.perVisit ? o.pricing.perVisit.filter((x) => x != null).join(" / ") : "", t: o.pricing.total ?? "" }));
    for (const [k, v] of Object.entries(o.prices || {})) facts.push(T("rv.price", { what: T("what." + k), p: v }));
    if (o.discount) facts.push(T("rv.discount", { d: o.discount.value + (o.discount.type === "pct" ? "%" : "") }));
    for (const [k, v] of Object.entries(o.travel || {})) facts.push(`${T("travel." + k)}: ${T("bill." + v)}`);
    let stay = "";
    if (!blocking.length && sim.trips) {
      stay = sim.trips.map((tr, i) => `${T("visit.short", { n: i + 1 })}: ${tr.nights == null ? T("rv.stayUnset") : T("rv.stay", { d: tr.days ?? "?", n: tr.nights })}`).join(" · ");
      if (sim.trips.length === 2) stay += ` · ${T("rv.healing", { a: sim.healing.min, b: sim.healing.max })}`;
    }
    const tot = !blocking.length ? P.totals(sim, settings) : null;
    box.hidden = false;
    box.innerHTML = `
      <h3>${esc(T("rv.title"))}</h3>
      ${blocking.map((q) => `<div class="rv-ask block">⛔ ${esc(qText(q))}</div>`).join("")}
      ${asks.map((q) => `<div class="rv-ask">❓ ${esc(qText(q))}</div>`).join("")}
      ${built.notes.map((q) => `<div class="rv-note">ℹ️ ${esc(qText(q))}</div>`).join("")}
      ${byVisit.map((ls) => `<div class="rv-visit"><div class="rv-vh">${esc(T("visit.short", { n: ls[0].visit }))}</div><ul>${ls.map(row).join("")}</ul></div>`).join("")}
      ${facts.length ? `<div class="rv-facts">${facts.map((f) => `<span>${esc(f)}</span>`).join("")}</div>` : ""}
      ${stay ? `<div class="rv-stay">🏨 ${esc(stay)}</div>` : ""}
      ${replaced.length ? `<div class="rv-note">↺ ${esc(T("rv.replaces", { n: replaced.length }))}</div>` : ""}
      ${tot ? `<div class="rv-total">${esc(T("q.total"))}: ${tot.pendingFixed ? esc(T("q.pending")) : mc(tot.total)}${tot.missing.length ? ` <span class="warn">${esc(T("q.missingN", { n: tot.missing.length }))}</span>` : ""}</div>` : ""}
      <div class="actions">
        <button class="btn primary" id="rvApply" ${blocking.length ? "disabled" : ""}>${esc(T("rv.apply"))}</button>
        <button class="btn ghost" id="rvCancel">${esc(T("modal.cancel"))}</button>
      </div>`;
  }

  $("#reqReview").addEventListener("click", (e) => {
    if (e.target.id === "rvCancel") {
      review = null;
      renderReview();
    }
    if (e.target.id === "rvApply" && review) {
      remember();
      const { req, built } = review;
      P.apply(quote, req, built, settings);
      if (req.text) quote.request = req.text;
      review = null;
      renderReview();
      mode = null;
      selected.clear();
      vizState = "final";
      saveQuote();
      bindQuoteFields();
      renderAll();
      const later = built.questions.filter((q) => !q.blocking);
      toast(later.length ? T("toast.appliedAsk", { n: later.length }) : T("toast.applied"));
    }
  });

  $("#btnRead").addEventListener("click", () => {
    const text = $("#reqText").value.trim();
    if (!text) return toast(T("req.empty"));
    readRequest(P.parse(text, settings));
  });
  $("#reqText").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) $("#btnRead").click();
  });
  $("#reqTemplates").addEventListener("click", (e) => {
    const k = e.target.closest("[data-tpl]")?.dataset.tpl;
    if (!k) return;
    $("#reqText").value = TEMPLATES[k];
    $("#reqText").focus();
    readRequest(P.parse(TEMPLATES[k], settings));
  });

  // ---------- treatment buttons ----------
  function renderTreatments() {
    const html = CATS.map((cat) => {
      // with the stay planner the hotel and transfers are set per visit, not as buttons
      const items = settings.items.filter((i) => i.cat === cat && !(quote.trips && i.cat === "travel"));
      const allon =
        cat === "implants" && settings.items.some((i) => i.vis === "implant")
          ? [6, 4]
              .map(
                (n) => `<button class="treat allon" data-allon="${n}">
                  <span class="tname">All-on-${n}</span>
                  <span class="tprice"><em>${esc(T("treat.allonSub"))}</em></span>
                </button>`
              )
              .join("")
          : "";
      if (!items.length && !allon) return "";
      return (
        `<div class="cat"><h3>${esc(T("cat." + cat))}</h3><div class="tgrid">` +
        allon +
        items
          .map(
            (i) => `<button class="treat" data-item="${i.id}">
              <span class="tname">${i.vis !== "none" ? `<i class="dot" style="background:${VIS_COLORS[i.vis]}"></i>` : ""}${esc(tx(i.name, lang))}</span>
              <span class="tprice">${i.price == null ? `<em class="warn">${esc(T("q.noPrice"))}</em>` : m(+i.price)} <em>${esc(i.unit === "once" ? "" : T("unit." + i.unit))}</em></span>
            </button>`
          )
          .join("") +
        `</div></div>`
      );
    }).join("");
    $("#treatments").innerHTML = html;
  }

  $("#treatments").addEventListener("click", (e) => {
    const a = e.target.closest("[data-allon]");
    if (a) return allOn(+a.dataset.allon);
    const b = e.target.closest("[data-item]");
    if (!b) return;
    const item = settings.items.find((i) => i.id === b.dataset.item);
    if (item) pickItem(item);
  });

  async function pickItem(item) {
    mode = null;
    const teeth = sortT(selected);
    if (item.unit === "tooth" || item.unit === "cc") {
      if (!teeth.length) {
        // ask where: the user taps the teeth, then Add
        mode = { type: "place", item };
        renderChart();
        $("#chartCard").scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      return addItem(item, { teeth });
    }
    if (item.unit === "jaw") {
      let jaws = [...new Set(teeth.map(jawOf))];
      if (!jaws.length) jaws = await askJaw();
      if (jaws) addItem(item, { jaws });
      return;
    }
    if (item.unit === "side") {
      let sides = [...new Set(teeth.filter((n) => n < 30).map((n) => (n < 20 ? "right" : "left")))];
      if (!sides.length) sides = await askSide();
      if (sides) addItem(item, { sides });
      return;
    }
    addItem(item, {});
  }

  // Chart and buttons make the same line shape as the plan builder.
  function makeLine(item, where) {
    const teeth = sortT(where.teeth || []);
    const jaws = where.jaws || [];
    const l = P.migrateLine({
      id: uid(),
      itemId: item.id,
      key: item.key,
      names: clone(item.name),
      info: clone(item.info || {}),
      note: item.note ? clone(item.note) : null,
      price: item.price,
      priceSrc: "list",
      unit: item.unit,
      visit: +item.visit || 1,
      vis: item.vis,
      sub: item.sub || "",
      qty: 1,
      teeth,
      jaws,
      sides: where.sides || [],
      allon: 0,
      group: item.key || "manual",
      role: item.key || "item",
      source: "chart",
      billing: "charge",
      brand: item.vis === "implant" ? item.key : null,
      jaw: jaws.length === 1 ? jaws[0] : teeth.length && teeth.every((n) => jawOf(n) === jawOf(teeth[0])) ? jawOf(teeth[0]) : null,
    });
    if (l.unit === "tooth") l.qty = teeth.length;
    if (l.unit === "jaw") l.qty = jaws.length;
    if (l.unit === "side") l.qty = l.sides.length;
    if (l.unit === "cc") l.qty = Math.max(1, teeth.length);
    l.units = l.qty;
    l.stage = item.vis === "crown" || item.vis === "nightguard" ? 2 : 1;
    return l;
  }

  function normalize() {
    P.normalizeVisits(quote, settings, { keepTwo: true });
  }

  function addItem(item, where, quiet) {
    remember();
    let note = "";
    if (item.unit === "night" || item.unit === "once" || item.unit === "trip") {
      const ex = quote.lines.find((l) => l.itemId === item.id);
      if (ex && item.unit === "night") ex.qty = (+ex.qty || 0) + 1;
      else if (!ex) quote.lines.push(makeLine(item, where));
    } else {
      const l = makeLine(item, where);
      if (l.vis === "crown" && onImplants(l.teeth)) {
        l.visit = 2;
        if (!quote.twoVisits) note = " — " + T("toast.two");
      }
      if (l.vis === "nightguard" && quote.twoVisits) l.visit = 2;
      quote.lines.push(l);
    }
    normalize();
    selected.clear();
    saveQuote();
    renderQuote();
    renderChart();
    if (!quiet) toast(T("toast.added", { name: tx(item.name, lang) }) + note);
  }

  // All-on-4 / All-on-6: a template that goes through the same builder (and the review step).
  async function allOn(n) {
    mode = null;
    renderChart();
    const implants = settings.items.filter((i) => i.vis === "implant");
    const temp = settings.items.find((i) => i.key === "temp");
    const def = (P.brandItem(settings) || implants[0] || {}).id;
    const body = `
      <div class="seg mseg" id="mJaw">
        <button data-j="upper">${esc(T("loc.upper"))}</button>
        <button data-j="lower">${esc(T("loc.lower"))}</button>
        <button data-j="both" class="on">${esc(T("modal.both"))}</button>
      </div>
      <label>${esc(T("modal.brand"))}
        <select id="mBrand">${implants.map((i) => `<option value="${i.id}" ${i.id === def ? "selected" : ""}>${esc(tx(i.name, lang))} — ${i.price == null ? esc(T("q.noPrice")) : esc(money(+i.price))}</option>`).join("")}</select>
      </label>
      ${temp ? `<label class="check"><input type="checkbox" id="mTemp" /> ${esc(T("modal.addTemp", { price: temp.price == null ? "?" : money(+temp.price) }))}</label>` : ""}
      <label class="check"><input type="checkbox" id="mStage" /> ${esc(T("modal.stageOnly"))}</label>
      <p class="hint">${esc(T("modal.aoUnits", { n, u: n === 6 ? 14 : 12 }))}</p>
      <p class="hint">${esc(T("exp.allon" + n))}</p>`;
    const p = openModal({
      title: `All-on-${n}`,
      body,
      buttons: [
        { label: T("modal.review"), value: "add", primary: true },
        { label: T("modal.cancel"), value: null },
      ],
      read: () => ({
        jaw: $("#mJaw .on").dataset.j,
        brand: $("#mBrand").value,
        temp: !!($("#mTemp") && $("#mTemp").checked),
        stage: $("#mStage").checked,
      }),
    });
    $("#mJaw").addEventListener("click", (e) => {
      const b = e.target.closest("[data-j]");
      if (!b) return;
      $$("#mJaw button").forEach((x) => x.classList.toggle("on", x === b));
    });
    const r = await p;
    if (!r) return;
    const req = P.emptyRequest();
    req.source = "template";
    const jaws = r.jaw === "both" ? ["upper", "lower"] : [r.jaw];
    const brand = implants.find((i) => i.id === r.brand);
    req.ao = { n, jaws, brand: brand && brand.key };
    req.brand = brand && brand.key;
    req.temp = r.temp ? { jaws } : null;
    req.tempOff = !r.temp;
    req.stageOnly = r.stage;
    readRequest(req);
    $("#reqCard").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- quote: visit cards ----------
  const BILL = ["charge", "included", "extra", "excluded"];
  const TRIP_BILL = ["unset", "charge", "included", "extra", "excluded"];
  const SRC_BADGE = { template: "src.template", text: "src.text", chart: "src.chart", legacy: "src.legacy", manual: "src.chart" };

  function visitTitle(v, lg = lang, q = quote) {
    if (q.twoVisits) return t("visit." + v, lg);
    const ls = q.lines.filter((l) => !l.travel);
    if (ls.length && ls.every((l) => l.stage === 2) && ls.some((l) => l.vis === "crown" && l.role === "restoration" || l.bridge)) return t("visit.finalOnly", lg);
    return t("q.single", lg);
  }

  function lineRow(l, tv) {
    const v = lineVisit(quote, l);
    const editing = mode && mode.type === "edit" && mode.lineId === l.id;
    const chips = (key, opts, cur) =>
      `<span class="chips">${opts.map((o) => `<button data-act="${key}:${o}" class="${cur.includes(o) ? "on" : ""}">${esc(T("loc." + o))}</button>`).join("")}</span>`;
    let place = "";
    if (l.unit === "tooth" || l.unit === "cc" || l.allon) place = `<button class="btn ghost xs ${editing ? "on" : ""}" data-act="teeth">📍 ${esc(T("q.editTeeth"))}</button>`;
    else if (l.unit === "jaw") place = chips("jaw", ["upper", "lower"], l.jaws);
    else if (l.unit === "side") place = chips("side", ["right", "left"], l.sides);
    const brand =
      l.vis === "implant"
        ? `<select class="mini" data-field="brand">${settings.items
            .filter((i) => i.vis === "implant")
            .map((i) => `<option value="${i.id}" ${i.key === l.key ? "selected" : ""}>${esc(tx(i.name, lang))}</option>`)
            .join("")}</select>`
        : "";
    const qtyStep = l.unit === "cc" ? "0.5" : "1";
    const qty = `<button class="qbtn" data-act="dec" aria-label="−">−</button>
       <input class="qty" type="number" min="0" step="${qtyStep}" value="${l.qty ?? ""}" placeholder="?" data-field="qty" />
       <button class="qbtn" data-act="inc" aria-label="+">+</button>
       ${l.unit === "cc" ? `<span class="x">${esc(T("qty.cc"))}</span>` : l.unit === "night" ? `<span class="x">${esc(T("qty.nights"))}</span>` : ""}`;
    const bill = `<select class="mini bill-${l.billing}" data-field="billing">${BILL.map((b) => `<option value="${b}" ${b === l.billing ? "selected" : ""}>${esc(T("bill." + b))}</option>`).join("")}</select>`;
    const miss = P.missing(l);
    const badges = [
      `<span class="badge src">${esc(T(SRC_BADGE[l.source] || "src.chart"))}</span>`,
      l.pending ? `<span class="badge warn">${esc(T("badge.pending"))}</span>` : "",
      miss ? `<span class="badge warn">${esc(T(l.price == null ? "badge.noPrice" : "badge.noQty"))}</span>` : "",
      mismatch(l) ? `<span class="badge warn">${esc(T("badge.mismatch", { t: l.teeth.length, q: l.qty }))}</span>` : "",
      l.stage === 2 && !quote.twoVisits && quote.lines.some((x) => x.role === "restoration" || x.bridge) ? `<span class="badge">${esc(T("badge.stage2"))}</span>` : "",
    ].join("");
    const where = lineWhere(l);
    const amt = l.billing === "included" ? `<em class="incl">${esc(T("bill.included"))}</em>` : l.billing === "excluded" ? `<em class="excl">${esc(T("bill.excluded"))}</em>` : miss ? `<span class="pend">?</span>` : m(P.lineCents(l) / 100);
    return `
      <div class="line ${editing ? "editing" : ""} ${l.billing === "excluded" ? "off" : ""}" data-line="${l.id}">
        <div class="lmain">
          <div class="lname"><i class="dot" style="background:${visColor(l)}"></i>${esc(lineName(l))}</div>
          <div class="badges">${badges}</div>
          ${where ? `<div class="lteeth">${esc(where)}</div>` : ""}
          <div class="lctrl">${place}${brand}</div>
          <div class="lctrl">
            ${qty}
            <span class="x">×</span>
            <input class="price" type="number" min="0" step="any" value="${l.price ?? ""}" placeholder="?" data-field="price" />
            ${tv ? `<span class="vpick"><button data-act="v1" class="${v === 1 ? "on" : ""}">V1</button><button data-act="v2" class="${v === 2 ? "on" : ""}">V2</button></span>` : ""}
          </div>
          <div class="lctrl">${bill}</div>
        </div>
        <div class="lright">
          <strong>${amt}</strong>
          <button class="del" data-act="del" aria-label="✕">✕</button>
        </div>
      </div>`;
  }

  function tripHTML(v) {
    if (!quote.trips) {
      return v === 1 ? `<div class="trip legacy"><span>${esc(T("trip.legacy"))}</span> <button class="btn ghost xs" data-act-trip="enable">${esc(T("trip.enable"))}</button></div>` : "";
    }
    const tr = quote.trips[v - 1];
    if (!tr) return "";
    const tl = P.travelLines(quote, settings).filter((l) => l.visit === v);
    const sel = (k) =>
      `<label class="tsel"><span>${esc(T("travel." + k))}</span><select class="mini bill-${tr[k]}" data-trip="${v}" data-tf="${k}">${TRIP_BILL.map((b) => `<option value="${b}" ${b === tr[k] ? "selected" : ""}>${esc(T("bill." + b))}</option>`).join("")}</select></label>`;
    const rows = tl
      .map((l) => {
        const amt = l.billing === "included" ? `<em class="incl">${esc(T("bill.included"))}</em>` : P.missing(l) ? `<span class="pend">?</span>` : m(P.lineCents(l) / 100);
        const qtyTxt = l.role === "hotel" ? (l.qty == null ? T("trip.nightsUnset") : `${l.qty} ${T("qty.nights")}`) : "";
        return `<div class="trow"><span>${esc(lineName(l))}${qtyTxt ? ` · ${esc(qtyTxt)}` : ""}${l.price == null ? ` <span class="badge warn">${esc(T("badge.noPrice"))}</span>` : ` <span class="x">${esc(money(l.price))}</span>`}</span><strong>${amt}</strong></div>`;
      })
      .join("");
    return `<div class="trip">
        <div class="trip-stay">
          <span class="trip-h">🏨 ${esc(T("trip.stay"))}</span>
          <label><span>${esc(T("trip.days"))}</span><input type="number" min="0" value="${tr.days ?? ""}" placeholder="?" data-trip="${v}" data-tf="days" /></label>
          <label><span>${esc(T("trip.nights"))}</span><input type="number" min="0" value="${tr.nights ?? ""}" placeholder="?" data-trip="${v}" data-tf="nights" /></label>
        </div>
        <div class="trip-incl">${P.TRAVEL.map(sel).join("")}</div>
        ${rows ? `<div class="trows">${rows}</div>` : ""}
      </div>`;
  }

  function renderLines() {
    const c = calc();
    const tv = quote.twoVisits;
    const nV = tv ? 2 : 1;
    let html = "";
    for (let v = 1; v <= nV; v++) {
      const vt = c.visits[v - 1];
      const ls = quote.lines.filter((l) => lineVisit(quote, l) === v);
      const total = c.mode === "fixedTotal" && c.pendingSplit ? null : vt.total;
      html += `<div class="vcard" data-visit="${v}">
        <div class="vc-head"><strong>${esc(visitTitle(v))}</strong><span>${mc(total)}</span></div>
        ${ls.length ? ls.map((l) => lineRow(l, tv)).join("") : `<p class="empty">${esc(T(quote.lines.length ? "q.visitEmpty" : "q.empty"))}</p>`}
        ${tripHTML(v)}
      </div>`;
      if (v === 1 && nV === 2)
        html += `<div class="healing">⏳ ${esc(T("trip.healing"))}
          <input type="number" min="1" max="12" value="${quote.healing.min}" data-heal="min" /> –
          <input type="number" min="1" max="12" value="${quote.healing.max}" data-heal="max" /> ${esc(T("trip.months"))}</div>`;
    }
    $("#lines").innerHTML = html;
  }

  function renderSummary() {
    const c = calc();
    const P0 = quote.pricing;
    $("#subtotal").innerHTML = mc(c.mode === "itemized" ? c.subtotal : c.total);
    $("#discountRow").hidden = c.mode !== "itemized";
    $("#discountLine").hidden = !c.discount;
    $("#discountAmt").innerHTML = "− " + mc(c.discount);
    $("#total").innerHTML = c.pendingFixed ? `<span class="pend">${esc(T("q.pending"))}</span>` : mc(c.total);
    $("#quoteNo").textContent = quote.number;
    $$("#visitMode button").forEach((b) => b.classList.toggle("on", (+b.dataset.visits === 2) === !!quote.twoVisits));
    $$("#pdfLang button").forEach((b) => b.classList.toggle("on", b.dataset.lang === quote.lang));
    $$("#priceMode button").forEach((b) => b.classList.toggle("on", b.dataset.pm === c.mode));
    $("#fixedVisitBox").hidden = c.mode !== "fixedVisit";
    $("#fixedTotalBox").hidden = c.mode !== "fixedTotal";
    $("#fixedV2").closest("label").hidden = !quote.twoVisits;
    $("#splitBox").hidden = !quote.twoVisits;
    const setv = (id, val) => document.activeElement !== $(id) && ($(id).value = val ?? "");
    setv("#fixedV1", P0.perVisit[0]);
    setv("#fixedV2", P0.perVisit[1]);
    setv("#fixedTotal", P0.total);
    setv("#split1", P0.split[0]);
    setv("#split2", P0.split[1]);
    $("#visitTotals").innerHTML = c.visits
      .map((vt) => {
        const total = c.mode === "fixedTotal" && c.pendingSplit ? null : vt.total;
        return `<div class="row visit"><span>${esc(quote.twoVisits ? T("visit.short", { n: vt.n }) : T("q.single"))}<small>${esc(quote.twoVisits ? T("q.paidVisit", { n: vt.n }) : T("q.paidCash"))}</small></span><strong>${mc(total)}</strong></div>`;
      })
      .join("");
    const warns = [];
    if (c.missing.length) warns.push(T("q.missingList", { list: [...new Set(c.missing.map((l) => lineName(l)))].join(", ") }));
    if (c.pendingSplit) warns.push(T("q.splitPending"));
    if (c.splitMismatch) warns.push(T("q.splitMismatch"));
    if (c.pendingFixed) warns.push(T("q.fixedPending"));
    const pend = quote.lines.filter((l) => l.pending);
    if (pend.length) warns.push(T("q.pendingList", { list: [...new Set(pend.map((l) => lineName(l)))].join(", ") }));
    const mm = quote.lines.filter(mismatch);
    if (mm.length) warns.push(T("q.mismatchList", { list: mm.map((l) => lineName(l)).join(", ") }));
    $("#warnings").innerHTML = warns.map((w) => `<div class="warnrow">⚠ ${esc(w)}</div>`).join("");
    $("#qCurrency").textContent = quote.currency;
    $("#btnUndo").disabled = !history.length;
  }

  // "What will be done": one entry per treatment, with where and a written explanation.
  function explainItems(lines, lg) {
    const groups = new Map();
    for (const l of lines) {
      if (l.billing === "excluded") continue;
      const key = l.bridge ? `bridge${l.bridge}` : l.allon ? `allon${l.allon}|${l.key}` : l.key || l.itemId || l.id;
      let g = groups.get(key);
      if (!g) {
        g = {
          title: l.allon && l.vis === "implant" ? `All-on-${l.allon} — ${tx(l.names, lg)}` : tx(l.names, lg),
          color: l.vis === "none" && !l.allon ? "#b0b8b5" : visColor(l),
          text: l.allon && l.vis === "implant" ? `${t("exp.allon" + l.allon, lg)} ${tx(l.note, lg)}`.trim() : tx(l.info, lg),
          where: [],
        };
        groups.set(key, g);
      }
      const w = lineWhere(l, lg);
      if (w && !g.where.includes(w)) g.where.push(w);
    }
    return [...groups.values()];
  }
  function explainHTML(lines, lg) {
    return explainItems(lines, lg)
      .map(
        (g) => `<div class="ex">
          <i style="background:${g.color}"></i>
          <div>
            <div class="ex-t"><strong>${esc(g.title)}</strong>${g.where.length ? `<span class="ex-w">${esc(g.where.join(" · "))}</span>` : ""}</div>
            ${g.text ? `<p>${esc(g.text)}</p>` : ""}
          </div>
        </div>`
      )
      .join("");
  }

  function legendTypes(lines) {
    const out = [];
    lines.forEach((l) => {
      if (l.billing === "excluded") return;
      const v = l.allon && l.vis === "implant" ? "allon" : l.vis;
      if (v && v !== "none" && !out.includes(v)) out.push(v);
    });
    return out;
  }
  function legendHTML(lines, lg) {
    return legendTypes(lines)
      .map((v) => `<span class="lg"><i style="background:${VIS_COLORS[v]}"></i>${esc(t("vis." + v, lg))}</span>`)
      .join("");
  }

  // ---------- 3D states: surgery (visit 1) and final result ----------
  function vizLines(state, q = quote) {
    const ls = q.lines.filter((l) => l.billing !== "excluded");
    if (!q.twoVisits || state === "all") return { lines: ls, final: false };
    if (state === "surgery") return { lines: ls.filter((l) => +l.visit === 1), final: false };
    const finalJaws = new Set(ls.filter((l) => +l.visit === 2 && (l.bridge || l.vis === "crown")).flatMap((l) => (l.jaw ? [l.jaw] : l.teeth.map(jawOf))));
    // never show temporary and final teeth together
    return { lines: ls.filter((l) => !(l.vis === "temp" && (l.jaw ? finalJaws.has(l.jaw) : l.jaws.every((j) => finalJaws.has(j))))), final: true };
  }
  function updateViz() {
    $("#vizState").hidden = !quote.twoVisits;
    if (!quote.twoVisits) vizState = "final";
    $$("#vizState button").forEach((b) => b.classList.toggle("on", b.dataset.state === vizState));
    const v = vizLines(vizState);
    if (window.Viz3D) window.Viz3D.update(v.lines, lang, { final: v.final, state: quote.twoVisits ? vizState : "all" });
    $("#vizLegend").innerHTML = legendHTML(v.lines, lang);
  }
  $("#vizState").addEventListener("click", (e) => {
    const b = e.target.closest("[data-state]");
    if (!b) return;
    vizState = b.dataset.state;
    updateViz();
  });

  function renderQuote() {
    renderLines();
    renderSummary();
    updateViz();
    const ls = allLines();
    $("#explain").innerHTML = quote.lines.length ? explainHTML(ls, lang) : `<p class="empty">${esc(T("explain.empty"))}</p>`;
  }

  $("#visitMode").addEventListener("click", (e) => {
    const b = e.target.closest("[data-visits]");
    if (!b) return;
    const two = b.dataset.visits === "2";
    if (!two && quote.lines.some((l) => +l.visit === 2)) {
      if (!confirm(T("confirm.oneVisit"))) return;
      remember();
      quote.lines.forEach((l) => (l.visit = 1));
    } else remember();
    quote.twoVisits = two;
    P.normalizeVisits(quote, settings, { keepTwo: true });
    if (two && quote.trips && quote.trips.length < 2) quote.trips.push(P.newTrip(7, 6, settings.travelDefaults));
    saveQuote();
    renderQuote();
  });

  $("#pdfLang").addEventListener("click", (e) => {
    const b = e.target.closest("[data-lang]");
    if (!b) return;
    quote.lang = b.dataset.lang;
    saveQuote();
    renderSummary();
  });

  $("#priceMode").addEventListener("click", (e) => {
    const b = e.target.closest("[data-pm]");
    if (!b) return;
    quote.pricing.mode = b.dataset.pm;
    saveQuote();
    renderQuote();
  });
  [
    ["#fixedV1", (v) => (quote.pricing.perVisit[0] = v)],
    ["#fixedV2", (v) => (quote.pricing.perVisit[1] = v)],
    ["#fixedTotal", (v) => (quote.pricing.total = v)],
    ["#split1", (v) => (quote.pricing.split[0] = v)],
    ["#split2", (v) => (quote.pricing.split[1] = v)],
  ].forEach(([sel, set]) =>
    $(sel).addEventListener("input", (e) => {
      set(e.target.value === "" ? null : Math.max(0, parseFloat(e.target.value) || 0));
      saveQuote();
      renderLines();
      renderSummary();
    })
  );

  $("#lines").addEventListener("click", (e) => {
    const tb = e.target.closest("[data-act-trip]");
    if (tb && tb.dataset.actTrip === "enable") {
      if (quote.lines.some((l) => l.cat === "travel" || ["hotel", "transfer"].includes(l.key)) && !confirm(T("confirm.enableTrips"))) return;
      remember();
      quote.trips = [P.newTrip(null, null, settings.travelDefaults)];
      quote.travelPrices = P.travelSnapshot(settings);
      P.normalizeVisits(quote, settings, { keepTwo: true });
      saveQuote();
      renderAll();
      return;
    }
    const lineEl = e.target.closest("[data-line]");
    const btn = e.target.closest("[data-act]");
    if (!lineEl || !btn) return;
    const act = btn.dataset.act;
    const l = quote.lines.find((x) => x.id === lineEl.dataset.line);
    if (!l) return;
    if (act !== "teeth") remember();
    if (act === "del") {
      quote.lines = quote.lines.filter((x) => x !== l);
      if (mode && mode.lineId === l.id) mode = null;
    }
    if (act === "v1" || act === "v2") l.visit = act === "v2" ? 2 : 1;
    if (act === "inc") { l.qty = Math.round(((+l.qty || 0) + 1) * 100) / 100; l.edited.qty = true; }
    if (act === "dec") {
      l.qty = Math.max(0, Math.round(((+l.qty || 0) - 1) * 100) / 100);
      l.edited.qty = true;
      if (l.qty === 0) quote.lines = quote.lines.filter((x) => x !== l);
    }
    if (act === "teeth") {
      selected.clear();
      mode = mode && mode.lineId === l.id ? null : { type: "edit", lineId: l.id };
      if (mode) $("#chartCard").scrollIntoView({ behavior: "smooth", block: "start" });
    }
    const [k, val] = act.split(":");
    if ((k === "jaw" || k === "side") && val) {
      const arr = k === "jaw" ? l.jaws : l.sides;
      const next = arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val];
      if (next.length) {
        if (k === "jaw") { l.jaws = next; l.jaw = next.length === 1 ? next[0] : null; }
        else l.sides = next;
        l.qty = l.units = next.length;
        l.pending = false;
      }
    }
    normalize();
    saveQuote();
    renderQuote();
    renderChart();
  });

  $("#lines").addEventListener("change", (e) => {
    const trip = e.target.dataset.trip;
    if (trip) {
      remember();
      const tr = quote.trips[+trip - 1];
      const f = e.target.dataset.tf;
      if (f === "days" || f === "nights") tr[f] = e.target.value === "" ? null : Math.max(0, parseInt(e.target.value, 10) || 0);
      else tr[f] = e.target.value;
      tr.auto = false;
      saveQuote();
      renderQuote();
      return;
    }
    const heal = e.target.dataset.heal;
    if (heal) {
      quote.healing[heal] = Math.max(1, parseInt(e.target.value, 10) || 1);
      if (quote.healing.min > quote.healing.max) quote.healing.max = quote.healing.min;
      saveQuote();
      renderLines();
      return;
    }
    const f = e.target.dataset.field;
    const lineEl = e.target.closest("[data-line]");
    if (!f || !lineEl) return;
    const l = quote.lines.find((x) => x.id === lineEl.dataset.line);
    remember();
    if (f === "brand") {
      const it = settings.items.find((i) => i.id === e.target.value);
      if (it) {
        Object.assign(l, { itemId: it.id, key: it.key, names: clone(it.name), info: clone(it.info || {}), note: it.note ? clone(it.note) : null, brand: it.key });
        if (!l.edited.price) { l.price = it.price; l.priceSrc = "list"; }
      }
    } else if (f === "billing") {
      l.billing = e.target.value;
      l.edited.billing = true;
    } else {
      const v = e.target.value === "" ? null : Math.max(0, parseFloat(e.target.value) || 0);
      l[f] = v;
      if (f === "qty") { l.units = l.units == null ? v : l.units; l.edited.qty = true; }
      if (f === "price") { l.edited.price = true; l.priceSrc = "manual"; }
    }
    saveQuote();
    renderQuote();
    renderChart();
  });

  function bindQuoteFields() {
    const map = [
      ["#pName", () => quote.patient.name, (v) => (quote.patient.name = v)],
      ["#pExpected", () => quote.patient.expected, (v) => (quote.patient.expected = v)],
      ["#notes", () => quote.notes, (v) => (quote.notes = v)],
      ["#internalNotes", () => quote.internalNotes, (v) => (quote.internalNotes = v)],
      ["#discount", () => quote.discount, (v) => (quote.discount = Math.max(0, parseFloat(v) || 0))],
      ["#discountType", () => quote.discountType, (v) => (quote.discountType = v)],
    ];
    map.forEach(([sel, get]) => ($(sel).value = get()));
    $("#reqText").value = quote.request || "";
    return map;
  }
  bindQuoteFields().forEach(([sel, , set]) =>
    $(sel).addEventListener("input", (e) => {
      set(e.target.value);
      saveQuote();
      renderLines();
      renderSummary();
    })
  );

  $("#btnUndo").addEventListener("click", () => {
    if (!history.length) return;
    quote = migrateQuote(JSON.parse(history.pop()));
    mode = null;
    selected.clear();
    saveQuote();
    bindQuoteFields();
    renderAll();
    toast(T("toast.undone"));
  });

  $("#btnNew").addEventListener("click", () => {
    if (quote.lines.length && !confirm(T("confirm.new"))) return;
    remember();
    quote = newQuote();
    selected.clear();
    mode = null;
    review = null;
    saveQuote();
    bindQuoteFields();
    renderAll();
  });

  function saveCurrent(silent) {
    quote.savedAt = new Date().toISOString();
    const i = saved.findIndex((q) => q.id === quote.id);
    if (i >= 0) saved[i] = clone(quote);
    else saved.unshift(clone(quote));
    store(LS_SAVED, saved);
    renderSaved();
    if (!silent) toast(T("toast.saved"));
  }
  $("#btnSave").addEventListener("click", () => saveCurrent());

  // keep this option and work on a copy, to compare alternatives side by side
  $("#btnDup").addEventListener("click", () => {
    saveCurrent(true);
    const copy = clone(quote);
    const fresh = newQuote();
    const n = saved.filter((q) => q.patient.name === quote.patient.name && q.optionOf === (quote.optionOf || quote.id)).length;
    Object.assign(copy, { id: fresh.id, number: fresh.number, date: fresh.date, savedAt: undefined, optionOf: quote.optionOf || quote.id, option: String.fromCharCode(66 + n) });
    if (!quote.option) {
      quote.option = "A";
      saveCurrent(true);
    }
    quote = copy;
    saveQuote();
    bindQuoteFields();
    renderAll();
    toast(T("toast.dup", { o: quote.option }));
  });

  // ---------- PDF / print document ----------
  let lastImgs = null;

  function amountCell(l, lg) {
    if (l.billing === "included") return `<em class="d-inc">${esc(t("bill.included", lg))}</em>`;
    if (P.missing(l)) return `<em class="d-tbc">${esc(t("doc.tbc", lg))}</em>`;
    return m(P.lineCents(l) / 100, lg);
  }

  function tableHTML(lines, lg) {
    const L = (k) => esc(t(k, lg));
    const rows = lines
      .map(
        (l) => `<tr>
          <td>${esc(lineName(l, lg))}${l.travel && l.role === "hotel" && l.qty != null ? ` <span class="d-sub">· ${l.qty} ${esc(t("qty.nights", lg))}</span>` : ""}</td>
          <td>${esc(lineWhere(l, lg)) || "—"}</td>
          <td class="r">${l.qty ?? "—"}</td>
          <td class="r">${l.price == null ? "—" : m(+l.price, lg)}</td>
          <td class="r">${amountCell(l, lg)}</td>
        </tr>`
      )
      .join("");
    return `<table class="d-table">
      <thead><tr><th>${L("th.treatment")}</th><th>${L("th.where")}</th><th class="r">${L("th.qty")}</th><th class="r">${L("th.unit")}</th><th class="r">${L("th.amount")}</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="5">—</td></tr>`}</tbody></table>`;
  }

  // A drawn chart of both jaws, used on the PDF (and alone if the 3D view is not available).
  function chartSVG(lines, lg) {
    const marks = {};
    for (const l of lines) {
      if (l.billing === "excluded" || l.vis === "none") continue;
      for (const n of l.teeth) (marks[n] ||= []).push(visColor(l));
    }
    const W = 40, G = 4, X0 = 20;
    const cell = (n, i, y, up) => {
      const x = X0 + i * (W + G);
      const cs = marks[n] || [];
      const fill = cs.length ? cs[0] : "#ffffff";
      const txt = cs.length ? "#ffffff" : "#6b7773";
      const extra = cs.slice(1, 3).map((c, k) => `<circle cx="${x + W / 2 - 6 + k * 12}" cy="${up ? y + 8 : y + 42}" r="4" fill="${c}" stroke="#fff" stroke-width="1"/>`).join("");
      return `<rect x="${x}" y="${y}" width="${W}" height="50" rx="${up ? 10 : 10}" fill="${fill}" stroke="${cs.length ? fill : "#cfd8d4"}" stroke-width="1.5"/>
        <text x="${x + W / 2}" y="${y + (up ? 38 : 22)}" text-anchor="middle" font-size="12" font-weight="700" fill="${txt}" font-family="Montserrat, Arial">${n}</text>${extra}`;
    };
    const w = X0 * 2 + 16 * (W + G);
    return `<svg class="d-chart" viewBox="0 0 ${w} 150" xmlns="http://www.w3.org/2000/svg" direction="ltr">
      <text x="${w / 2}" y="12" text-anchor="middle" font-size="10" fill="#6b7773" font-family="Montserrat, Cairo, Arial">${esc(t("loc.upper", lg))}</text>
      ${UPPER.map((n, i) => cell(n, i, 18, true)).join("")}
      <line x1="${X0}" y1="75" x2="${w - X0}" y2="75" stroke="#e2e8e5"/>
      ${LOWER.map((n, i) => cell(n, i, 80, false)).join("")}
      <text x="${w / 2}" y="146" text-anchor="middle" font-size="10" fill="#6b7773" font-family="Montserrat, Cairo, Arial">${esc(t("loc.lower", lg))}</text>
    </svg>`;
  }

  function summaryChips(q, lg) {
    const out = [];
    const ls = q.lines.filter((l) => l.billing !== "excluded");
    const ao = {};
    ls.filter((l) => l.allon && l.vis === "implant").forEach((l) => ((ao[l.allon] ||= []).push(l.jaw), (ao.brand = l.names)));
    for (const n of [6, 4]) if (ao[n]) out.push(`All-on-${n} · ${ao[n].length === 2 ? t("loc.bothJaws", lg) : t("loc." + ao[n][0], lg)}`);
    const brands = [...new Set(ls.filter((l) => l.vis === "implant").map((l) => tx(l.names, lg)))];
    const nImp = ls.filter((l) => l.vis === "implant").reduce((a, l) => a + (+l.qty || 0), 0);
    if (nImp) out.push(t("sum.implants", lg, { n: nImp, b: brands.join(", ") }));
    const nB = ls.filter((l) => l.bridge).reduce((a, l) => a + (+l.qty || 0), 0);
    if (nB) out.push(t("sum.bridge", lg, { n: nB }));
    const nZ = ls.filter((l) => l.key === "zirc" && !l.bridge).reduce((a, l) => a + (+l.qty || 0), 0);
    if (nZ) out.push(t("sum.zirc", lg, { n: nZ }));
    const other = [...new Set(ls.filter((l) => !["implant", "crown"].includes(l.vis) && !l.bridge && l.vis !== "none").map((l) => tx(l.names, lg)))];
    out.push(...other);
    return out;
  }

  function timelineHTML(q, lg) {
    const L = (k, v) => esc(t(k, lg, v));
    const trip = (i) => {
      const tr = q.trips && q.trips[i];
      if (!tr || tr.nights == null) return "";
      return `<span class="d-tl-stay">${L("rv.stay", { d: tr.days ?? "?", n: tr.nights })}</span>`;
    };
    if (!q.twoVisits)
      return `<div class="d-tl"><div class="d-tl-step"><b>1</b><div><strong>${esc(visitTitle(1, lg, q))}</strong>${trip(0)}</div></div>
        <div class="d-tl-step done"><b>✓</b><div><strong>${L("tl.done")}</strong></div></div></div>`;
    return `<div class="d-tl">
      <div class="d-tl-step"><b>1</b><div><strong>${L("visit.1")}</strong>${trip(0)}</div></div>
      <div class="d-tl-gap"><span>${L("rv.healing", { a: q.healing.min, b: q.healing.max })}</span></div>
      <div class="d-tl-step"><b>2</b><div><strong>${L("visit.2")}</strong>${trip(1)}</div></div>
      <div class="d-tl-step done"><b>✓</b><div><strong>${L("tl.done")}</strong></div></div>
    </div>`;
  }

  function docHTML(imgs, lg = quote.lang, embed = null, q = quote) {
    const L = (k, v) => esc(t(k, lg, v));
    const c = P.totals(q, settings);
    const cl = settings.clinic;
    const cur = q.currency;
    const M = (cents) => mc(cents, lg, cur);
    const contact = [cl.phone, cl.email, cl.web].filter(Boolean).map((x) => `<bdi>${esc(x)}</bdi>`).join("  ·  ");
    const vl = vizLines("final", q).lines;
    const legend = legendHTML(q.twoVisits ? q.lines : vl, lg);
    const discLabel = q.discountType === "pct" ? ` (${q.discount}%)` : "";
    const excl = P.exclusions(q);
    const exLines = q.lines.filter((l) => l.billing === "excluded");
    const lines = allLines(q);

    const visits = c.visits
      .map((vt) => {
        const ls = lines.filter((l) => lineVisit(q, l) === vt.n && l.billing !== "excluded");
        const treat = ls.filter((l) => !l.travel);
        const travel = ls.filter((l) => l.travel);
        const tr = q.trips && q.trips[vt.n - 1];
        const total = c.mode === "fixedTotal" && c.pendingSplit ? null : vt.total;
        const fixedNote = c.mode === "fixedVisit" ? `<div class="d-fixed">${L("doc.fixedVisit", { a: money((vt.fixed || 0) / 100, lg, cur) })}</div>` : c.mode === "fixedTotal" ? `<div class="d-fixed">${L("doc.fixedTotal")}</div>` : "";
        return `<div class="d-visit">
          <div class="d-vhead"><span>${esc(visitTitle(vt.n, lg, q))}</span>${tr && tr.nights != null ? `<span class="d-vstay">${L("rv.stay", { d: tr.days ?? "?", n: tr.nights })}</span>` : ""}</div>
          ${tableHTML(treat, lg)}
          ${travel.length ? `<div class="d-subh">${L("doc.stayIncl")}</div>${tableHTML(travel, lg)}` : ""}
          ${fixedNote}
          <div class="d-vpay"><span>${q.twoVisits ? L("q.paidVisit", { n: vt.n }) : L("q.paidCash")}</span><strong>${M(total)}</strong></div>
        </div>`;
      })
      .join("");

    const exclHTML =
      excl.length || exLines.length
        ? `<div class="d-excl"><h4>${L("doc.excluded")}</h4><ul>${[
            ...excl.map((x) => `<li>${esc(t("travel." + x.role, lg))}${q.twoVisits ? ` (${esc(t("visit.short", lg, { n: x.visit }))})` : ""}</li>`),
            ...exLines.map((l) => `<li>${esc(lineName(l, lg))}</li>`),
          ].join("")}</ul></div>`
        : "";

    let images;
    if (imgs && imgs.surgery) {
      images = `<div class="d-two">
          <figure><img src="${imgs.surgery}" /><figcaption>${L("viz.afterV1")}</figcaption></figure>
          <figure><img src="${imgs.front}" /><figcaption>${L("viz.afterV2")}</figcaption></figure>
        </div>
        <div class="d-sides">
          <figure><img src="${imgs.right}" /><figcaption>${L("viz.right")}</figcaption></figure>
          <figure><img src="${imgs.left}" /><figcaption>${L("viz.left")}</figcaption></figure>
        </div>`;
    } else if (imgs) {
      images = `<div class="d-hero"><img src="${imgs.front}" /></div>
         <div class="d-sides">
           <figure><img src="${imgs.right}" /><figcaption>${L("viz.right")}</figcaption></figure>
           <figure><img src="${imgs.left}" /><figcaption>${L("viz.left")}</figcaption></figure>
         </div>`;
    } else images = `<div class="d-chartbox">${chartSVG(q.lines, lg)}</div><p class="d-noimg">${L("doc.noimg")}</p>`;

    const chips = summaryChips(q, lg);
    const pendingPos = q.lines.some((l) => l.pending);
    const totalTxt = c.pendingFixed ? `<span class="pend">${L("q.pending")}</span>` : M(c.total);

    return `
    <div class="doc" dir="${lg === "ar" ? "rtl" : "ltr"}" lang="${lg}">
      <div class="d-page">
        <div class="d-head">
          <img class="d-logo" src="${embed ? embed.logo : "img/logo_gold.png"}" />
          <div class="d-meta">
            <div class="d-title">${L("doc.title")}</div>
            <div><bdi>${esc(q.number)}</bdi>${q.option ? ` · ${L("doc.option", { o: q.option })}` : ""}</div>
            <div>${esc(fmtDate(q.date, lg))}</div>
            <div>${L("doc.validUntil", { date: fmtDate(addMonths(q.date, 2), lg) })}</div>
          </div>
        </div>
        <div class="d-body">
          <div class="d-hello">
            <div class="d-for">${L("doc.preparedFor")}</div>
            <div class="d-name">${esc(q.patient.name) || "—"}</div>
            ${q.patient.expected ? `<div class="d-exp">${L("doc.expected")}: <strong>${esc(fmtDate(q.patient.expected, lg))}</strong></div>` : ""}
          </div>
          <div class="d-summary">
            <div class="d-chips">${chips.map((x) => `<span>${esc(x)}</span>`).join("")}</div>
            <div class="d-ptotal"><span>${L("doc.total")}</span><strong>${totalTxt}</strong><em>${L(q.twoVisits ? "doc.inTwo" : "doc.inOne")}</em></div>
          </div>
          ${timelineHTML(q, lg)}
          <h3 class="d-h">${L("doc.in3d")}</h3>
          ${images}
          ${legend ? `<div class="d-legend">${legend}</div>` : ""}
          <p class="d-illus">${L("doc.illus")}${pendingPos ? " " + L("doc.pendingPos") : ""}</p>
        </div>
      </div>

      <div class="d-page d-break">
        <div class="d-body">
          <h3 class="d-h">${L("doc.price")}</h3>
          ${visits}
          ${exclHTML}
          <div class="d-totals">
            ${c.mode === "itemized" ? `<div><span>${L("doc.subtotal")}</span><span>${M(c.subtotal)}</span></div>` : ""}
            ${c.discount ? `<div><span>${L("doc.discount")}${discLabel}</span><span>− ${M(c.discount)}</span></div>` : ""}
            <div class="d-grand"><span>${L("doc.total")}</span><span>${totalTxt}</span></div>
            ${q.twoVisits ? c.visits.map((vt) => `<div><span>${L("q.paidVisit", { n: vt.n })}</span><span>${M(c.mode === "fixedTotal" && c.pendingSplit ? null : vt.total)}</span></div>`).join("") : `<div><span>${L("q.paidCash")}</span><span>${totalTxt}</span></div>`}
          </div>
          <div class="d-pay">
            <h4>${L("doc.payment")}</h4>
            <p>${L("pay.cash")} ${L(q.twoVisits ? "pay.perVisit" : "pay.once")}</p>
          </div>

          <h3 class="d-h">${L("doc.what")}</h3>
          <div class="d-explain">${explainHTML(lines, lg)}</div>

          <div class="d-next">
            <h4>${L("doc.next")}</h4>
            <ol><li>${L("next.1")}</li><li>${L("next.2")}</li><li>${L("next.3")}</li></ol>
          </div>
          ${q.notes ? `<div class="d-notes"><h4>${L("doc.notes")}</h4><p>${esc(q.notes).replace(/\n/g, "<br>")}</p></div>` : ""}
          <div class="d-confirm">${L("doc.confirm")}</div>
          <div class="d-terms">${L("doc.estimate")}</div>
          <div class="d-valid">${L("doc.valid")}</div>
          <div class="d-foot">
            <strong>${esc(cl.name)}</strong>${cl.address ? `  ·  ${esc(cl.address)}` : ""}${contact ? `<br>${contact}` : ""}
          </div>
        </div>
      </div>
    </div>`;
  }

  // Arabic PDFs are drawn by the browser itself (html2canvas "foreignObject" mode), because the
  // default html2canvas text drawing scrambles right-to-left text. In that mode outside files don't
  // load, so the logo and the fonts are embedded as data URLs.
  const blobToDataURL = (b) =>
    new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(b);
    });
  let embedCache = null;
  async function embedAssets() {
    if (embedCache) return embedCache;
    const out = { css: "", logo: "img/logo_gold.png" };
    try {
      out.logo = await blobToDataURL(await (await fetch("img/logo_gold.png")).blob());
    } catch { /* keep the URL */ }
    try {
      const link = $$('link[rel="stylesheet"]').find((l) => l.href.includes("fonts.googleapis"));
      const css = await (await fetch(link.href)).text();
      const re = /\/\*\s*([\w-]+)\s*\*\/\s*(@font-face\s*\{[^}]*\})/g;
      const blocks = [];
      let mm;
      while ((mm = re.exec(css))) if (["arabic", "latin", "latin-ext"].includes(mm[1])) blocks.push(mm[2]);
      const urls = {};
      for (const b of blocks)
        for (const [, u] of b.matchAll(/url\((https:[^)]+)\)/g))
          if (!urls[u]) urls[u] = await blobToDataURL(await (await fetch(u)).blob());
      out.css = blocks.map((b) => b.replace(/url\((https:[^)]+)\)/g, (_, u) => `url(${urls[u]})`)).join("\n");
    } catch { /* fonts fall back to the system's */ }
    return (embedCache = out);
  }

  // Safari refuses to export a canvas that had HTML drawn into it; test before relying on it.
  let foOK = null;
  async function foreignObjectOK() {
    if (foOK !== null) return foOK;
    try {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:4px;height:4px;background:#f00"></div></foreignObject></svg>`;
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      await img.decode();
      const c = document.createElement("canvas");
      c.width = c.height = 4;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      c.toDataURL();
      foOK = ctx.getImageData(1, 1, 1, 1).data[0] > 200;
    } catch {
      foOK = false;
    }
    return foOK;
  }

  async function printDoc(lg) {
    $("#printDoc").innerHTML = docHTML(await getImages(lg), lg);
    updateViz();
    await fontsReady(lg);
    const prev = document.title;
    document.title = fileName();
    setTimeout(() => {
      window.print();
      document.title = prev;
    }, 150);
  }

  async function fontsReady(lg) {
    try {
      if (lg === "ar") await document.fonts.load('600 16px "Cairo"', "عربي");
      await document.fonts.ready;
    } catch { /* ignore */ }
  }

  async function getImages(lg) {
    if (!window.Viz3D || !window.Viz3D.ready) return null;
    try {
      await fontsReady(lg);
      if (quote.twoVisits) {
        const s = vizLines("surgery");
        const f = vizLines("final");
        const a = await window.Viz3D.snapshots(s.lines, lg, { final: false, state: "surgery", views: ["front"] });
        const b = await window.Viz3D.snapshots(f.lines, lg, { final: true, state: "final" });
        lastImgs = { surgery: a.front, front: b.front, right: b.right, left: b.left };
      } else lastImgs = await window.Viz3D.snapshots(vizLines("all").lines, lg, { final: false, state: "all" });
    } catch (err) {
      console.error(err);
      lastImgs = null;
    }
    return lastImgs;
  }

  const fileName = () =>
    `${quote.number}${quote.option ? "-" + quote.option : ""}${quote.patient.name ? " - " + quote.patient.name.replace(/[\\/:*?"<>|]/g, "") : ""}`;

  // Builds the A4 PDF. asBlob = true returns it instead of downloading (used for testing).
  async function makePdf(lg, asBlob = false) {
    const native = lg === "ar"; // right-to-left text must be drawn by the browser
    const imgs = await getImages(lg);
    const embed = native ? await embedAssets() : null;
    const host = document.createElement("div");
    host.className = "pdf-host";
    host.innerHTML = docHTML(imgs, lg, embed);
    document.body.appendChild(host);
    const sx = window.scrollX, sy = window.scrollY;
    try {
      await Promise.all([...host.querySelectorAll("img")].map((im) => (im.complete ? 0 : new Promise((r) => (im.onload = im.onerror = r)))));
      await fontsReady(lg);
      window.scrollTo(0, 0); // html2canvas offsets the capture by the page scroll
      const worker = window
        .html2pdf()
        .set({
          margin: 0,
          filename: fileName() + ".pdf",
          image: { type: "jpeg", quality: 0.95 },
          html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff", scrollX: 0, scrollY: 0, foreignObjectRendering: native,
            // html2canvas drops <style> tags when it copies the page and draws only .doc,
            // so the fonts go inside every copied .doc
            onclone: (d) => {
              if (!embed || !embed.css) return;
              d.querySelectorAll(".doc").forEach((docEl) => {
                const st = d.createElement("style");
                st.textContent = embed.css;
                docEl.prepend(st);
              });
            },
          },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
          pagebreak: { mode: ["css"], before: ".d-break", avoid: ["tr", ".ex", ".d-totals", ".d-notes", ".d-vpay", ".d-pay", ".d-valid", ".d-vhead", ".d-next", ".d-confirm", ".d-excl", ".d-subh", ".d-fixed"] },
        })
        .from(host.firstElementChild);
      return asBlob ? await worker.outputPdf("blob") : await worker.save();
    } finally {
      host.remove();
      window.scrollTo(sx, sy);
      updateViz();
    }
  }

  // Before a patient document: warn about anything not ready.
  function readyCheck() {
    const c = calc();
    const issues = [];
    if (!quote.patient.name) issues.push(T("chk.name"));
    if (c.missing.length) issues.push(T("q.missingList", { list: [...new Set(c.missing.map((l) => lineName(l)))].join(", ") }));
    if (c.pendingFixed) issues.push(T("q.fixedPending"));
    if (c.pendingSplit) issues.push(T("q.splitPending"));
    if (quote.lines.some(mismatch)) issues.push(T("q.mismatchList", { list: quote.lines.filter(mismatch).map((l) => lineName(l)).join(", ") }));
    return !issues.length || confirm(T("chk.ask") + "\n\n• " + issues.join("\n• "));
  }

  $("#btnPdf").addEventListener("click", async () => {
    if (!window.html2pdf) return alert("The PDF library could not load (no internet?). Use Print → Save as PDF instead.");
    if (!readyCheck()) return;
    const lg = quote.lang;
    if (lg === "ar" && !(await foreignObjectOK())) {
      // this browser cannot make the Arabic PDF itself: use its print window (Save as PDF)
      alert(T("pdf.printFallback"));
      return printDoc(lg);
    }
    $("#busy").hidden = false;
    try {
      await makePdf(lg);
      toast(T("toast.pdf"));
    } catch (err) {
      console.error(err);
      alert("Could not create the PDF: " + err.message);
    } finally {
      $("#busy").hidden = true;
    }
  });

  $("#btnPrint").addEventListener("click", () => readyCheck() && printDoc(quote.lang));

  // patient preview, in the PDF language
  $("#btnPreview").addEventListener("click", async () => {
    $("#busy").hidden = false;
    try {
      const lg = quote.lang;
      const imgs = await getImages(lg);
      $("#previewDoc").innerHTML = docHTML(imgs, lg);
      $("#preview").hidden = false;
      $("#preview .pv-scroll").scrollTop = 0;
    } finally {
      $("#busy").hidden = true;
      updateViz();
    }
  });
  $("#preview").addEventListener("click", (e) => {
    if (e.target.id === "preview" || e.target.dataset.close != null) $("#preview").hidden = true;
  });
  window.addEventListener("beforeprint", () => {
    if (!$("#printDoc").innerHTML) $("#printDoc").innerHTML = docHTML(lastImgs, quote.lang);
  });
  window.addEventListener("afterprint", () => ($("#printDoc").innerHTML = ""));

  // ---------- saved quotes ----------
  const cmp = new Set();
  function renderSaved() {
    if (!saved.length) {
      $("#savedList").innerHTML = `<p class="empty">${esc(T("saved.empty"))}</p>`;
      return;
    }
    const H = (k) => esc(T(k));
    $("#savedList").innerHTML =
      `<div class="table-wrap"><table class="saved-table"><thead><tr><th></th><th>${H("saved.colQuote")}</th><th>${H("saved.colPatient")}</th><th>${H("saved.colExpected")}</th><th>${H("saved.colDate")}</th><th>${H("saved.colVisits")}</th><th class="r">${H("saved.colTotal")}</th><th></th></tr></thead><tbody>` +
      saved
        .map((q) => {
          const c = calc(q);
          return `<tr>
            <td><input type="checkbox" data-cmp="${q.id}" ${cmp.has(q.id) ? "checked" : ""} aria-label="compare" /></td>
            <td><bdi>${esc(q.number)}</bdi>${q.option ? ` <span class="badge">${esc(T("doc.option", { o: q.option }))}</span>` : ""}</td>
            <td>${esc(q.patient.name) || "—"}</td>
            <td>${esc(fmtDate(q.patient.expected))}</td>
            <td>${esc(fmtDate(q.date))}</td>
            <td>${q.twoVisits ? 2 : 1}</td>
            <td class="r">${c.pendingFixed ? esc(T("q.pending")) : mc(c.total, lang, q.currency)}</td>
            <td class="r nowrap">
              <button class="btn sm" data-open="${q.id}">${H("saved.open")}</button>
              <button class="btn sm" data-dup="${q.id}">${H("saved.dup")}</button>
              <button class="btn ghost sm" data-rm="${q.id}">${H("saved.del")}</button>
            </td></tr>`;
        })
        .join("") +
      `</tbody></table></div>`;
    $("#btnCompare").disabled = cmp.size < 2;
  }

  $("#savedList").addEventListener("change", (e) => {
    const id = e.target.dataset.cmp;
    if (!id) return;
    e.target.checked ? cmp.add(id) : cmp.delete(id);
    $("#btnCompare").disabled = cmp.size < 2;
  });

  $("#savedList").addEventListener("click", (e) => {
    const { open, dup, rm } = e.target.dataset;
    if (open || dup) {
      if (quote.lines.length && !saved.some((s) => s.id === quote.id) && !confirm(T("confirm.new"))) return;
      remember();
      const q = migrateQuote(clone(saved.find((x) => x.id === (open || dup))));
      if (dup) {
        const fresh = newQuote();
        Object.assign(q, { id: fresh.id, number: fresh.number, date: fresh.date, savedAt: undefined, option: undefined, optionOf: undefined });
      }
      quote = q;
      selected.clear();
      mode = null;
      review = null;
      saveQuote();
      bindQuoteFields();
      renderAll();
      showTab("quote");
    }
    if (rm && confirm(T("confirm.del"))) {
      saved = saved.filter((x) => x.id !== rm);
      cmp.delete(rm);
      store(LS_SAVED, saved);
      renderSaved();
    }
  });

  // side by side: each option keeps its own total; options are never added together
  $("#btnCompare").addEventListener("click", () => {
    const qs = saved.filter((q) => cmp.has(q.id));
    const col = (q) => {
      const c = calc(q);
      const items = summaryChips(q, lang);
      const vt = c.visits.map((v) => `<div class="cmp-row"><span>${esc(T("visit.short", { n: v.n }))}</span><strong>${mc(c.mode === "fixedTotal" && c.pendingSplit ? null : v.total, lang, q.currency)}</strong></div>`).join("");
      return `<div class="cmp-col">
        <div class="cmp-h"><bdi>${esc(q.number)}</bdi>${q.option ? ` · ${esc(T("doc.option", { o: q.option }))}` : ""}</div>
        <div class="cmp-p">${esc(q.patient.name) || "—"}</div>
        <ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        ${vt}
        <div class="cmp-row total"><span>${esc(T("q.total"))}</span><strong>${c.pendingFixed ? esc(T("q.pending")) : mc(c.total, lang, q.currency)}</strong></div>
      </div>`;
    };
    openModal({
      title: T("cmp.title"),
      wide: true,
      body: `<div class="cmp">${qs.map(col).join("")}</div><p class="hint">${esc(T("cmp.note"))}</p>`,
      buttons: [{ label: T("modal.close"), value: null }],
    });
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
    $("#sBrand").innerHTML = settings.items
      .filter((i) => i.vis === "implant")
      .map((i) => `<option value="${i.key}" ${i.key === settings.defaultBrand ? "selected" : ""}>${esc(tx(i.name, lang))}</option>`)
      .join("");
    $("#sTravel").innerHTML = P.TRAVEL.map(
      (k) => `<label><span>${esc(T("travel." + k))}</span><select data-td="${k}">${TRIP_BILL.map((b) => `<option value="${b}" ${settings.travelDefaults[k] === b ? "selected" : ""}>${esc(T("bill." + b))}</option>`).join("")}</select></label>`
    ).join("");
    setBrand();
  }

  [
    ["#sName", (v) => (settings.clinic.name = v)],
    ["#sPhone", (v) => (settings.clinic.phone = v)],
    ["#sEmail", (v) => (settings.clinic.email = v)],
    ["#sWeb", (v) => (settings.clinic.web = v)],
    ["#sAddr", (v) => (settings.clinic.address = v)],
  ].forEach(([sel, set]) =>
    $(sel).addEventListener("input", (e) => {
      set(e.target.value);
      saveSettings();
      setBrand();
    })
  );
  // the price list is in one currency: changing the symbol does not convert the prices
  $("#sCurrency").addEventListener("change", (e) => {
    if (!confirm(T("set.currencyConfirm", { cur: e.target.value }))) {
      e.target.value = settings.currency;
      return;
    }
    settings.currency = e.target.value;
    saveSettings();
    renderTreatments();
  });
  $("#sBrand").addEventListener("change", (e) => {
    settings.defaultBrand = e.target.value;
    saveSettings();
  });
  $("#sTravel").addEventListener("change", (e) => {
    const k = e.target.dataset.td;
    if (!k) return;
    settings.travelDefaults[k] = e.target.value;
    saveSettings();
  });

  const openText = new Set();
  function renderPriceList() {
    const opts = (list, cur, label) => list.map((k) => `<option value="${k}" ${k === cur ? "selected" : ""}>${esc(label(k))}</option>`).join("");
    $("#priceRows").innerHTML = settings.items
      .map(
        (i) => `<tr data-pid="${i.id}">
          <td><select data-f="cat">${opts(CATS, i.cat, (k) => T("cat." + k))}</select></td>
          <td><input data-f="name.en" value="${esc(i.name.en)}" /></td>
          <td><input data-f="name.fr" value="${esc(i.name.fr)}" /></td>
          <td><input data-f="name.ar" dir="rtl" value="${esc(i.name.ar)}" /></td>
          <td><input type="number" min="0" step="any" data-f="price" value="${i.price ?? ""}" placeholder="${esc(T("q.noPrice"))}" class="${i.price == null ? "missing" : ""}" /></td>
          <td><select data-f="unit">${opts(UNITS, i.unit, (k) => T("unitname." + k))}</select></td>
          <td><select data-f="visit">${opts(["1", "2"], String(i.visit), (k) => k)}</select></td>
          <td><select data-f="vis">${opts(VIS_KEYS, i.vis, (k) => T("vis." + k))}</select></td>
          <td><button class="btn ghost xs ${openText.has(i.id) ? "on" : ""}" data-text>${esc(T("set.text"))}</button></td>
          <td class="r"><button class="del" data-rmitem aria-label="✕">✕</button></td>
        </tr>
        <tr class="exp-row" data-pid="${i.id}" ${openText.has(i.id) ? "" : "hidden"}><td colspan="10">
          <div class="grid-3">
            <label>${esc(T("set.explain"))} — English<textarea rows="3" data-f="info.en">${esc(i.info.en)}</textarea></label>
            <label>${esc(T("set.explain"))} — Français<textarea rows="3" data-f="info.fr">${esc(i.info.fr)}</textarea></label>
            <label>${esc(T("set.explain"))} — العربية<textarea rows="3" dir="rtl" data-f="info.ar">${esc(i.info.ar)}</textarea></label>
          </div>
        </td></tr>`
      )
      .join("");
  }

  $("#priceRows").addEventListener("change", (e) => {
    const tr = e.target.closest("[data-pid]");
    const f = e.target.dataset.f;
    if (!tr || !f) return;
    const it = settings.items.find((i) => i.id === tr.dataset.pid);
    const v = e.target.value;
    const [a, b] = f.split(".");
    if (b) (it[a] ||= {})[b] = v.trim();
    else it[f] = f === "price" ? (v === "" ? null : Math.max(0, parseFloat(v) || 0)) : f === "visit" ? +v : v;
    if (f === "price") e.target.classList.toggle("missing", it.price == null);
    saveSettings();
    renderTreatments();
  });

  $("#priceRows").addEventListener("click", (e) => {
    const tr = e.target.closest("[data-pid]");
    if (!tr) return;
    if (e.target.hasAttribute("data-text")) {
      const id = tr.dataset.pid;
      openText.has(id) ? openText.delete(id) : openText.add(id);
      renderPriceList();
    }
    if (e.target.hasAttribute("data-rmitem")) {
      settings.items = settings.items.filter((i) => i.id !== tr.dataset.pid);
      saveSettings();
      renderPriceList();
      renderTreatments();
    }
  });

  $("#btnAddItem").addEventListener("click", () => {
    const id = uid();
    settings.items.push({ id, key: "custom_" + id, cat: "other", name: { en: T("set.newItem"), fr: "", ar: "" }, info: {}, price: null, unit: "tooth", visit: 1, vis: "none" });
    openText.add(id);
    saveSettings();
    renderPriceList();
    renderTreatments();
    const last = $(`#priceRows tr[data-pid="${id}"] [data-f="name.en"]`);
    last.focus();
    last.select();
  });

  $("#btnResetPrices").addEventListener("click", () => {
    if (!confirm(T("set.resetConfirm"))) return;
    const clinic = settings.clinic;
    settings = defaultSettings();
    settings.clinic = clinic;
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
      .then((txt) => cb(JSON.parse(txt)))
      .catch(() => alert("That file is not a valid export."))
      .finally(() => (input.value = ""));
  }

  $("#btnExportPrices").addEventListener("click", () => download("price-list.json", settings));
  $("#importPrices").addEventListener("change", (e) =>
    readJSON(e.target, (data) => {
      if (!data || !Array.isArray(data.items)) throw new Error("bad");
      settings = migrate(data);
      saveSettings();
      renderAll();
      toast(T("set.imported"));
    })
  );

  $("#btnExportQuotes").addEventListener("click", () => download("saved-quotes.json", saved));
  $("#importQuotes").addEventListener("change", (e) =>
    readJSON(e.target, (data) => {
      if (!Array.isArray(data)) throw new Error("bad");
      const ids = new Set(saved.map((q) => q.id));
      data.forEach((q) => ids.has(q.id) || saved.push(migrateQuote(q)));
      store(LS_SAVED, saved);
      renderSaved();
      toast(`+${data.length}`);
    })
  );

  // ---------- language ----------
  function applyI18n() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    $$("[data-i18n]").forEach((el) => (el.textContent = T(el.dataset.i18n)));
    $$("[data-i18n-ph]").forEach((el) => (el.placeholder = T(el.dataset.i18nPh)));
    $$("#uiLang button").forEach((b) => b.classList.toggle("on", b.dataset.lang === lang));
    const msg = $("#viz .viz-msg");
    if (msg) msg.textContent = T("viz.loading");
  }

  $("#uiLang").addEventListener("click", (e) => {
    const b = e.target.closest("[data-lang]");
    if (!b) return;
    lang = b.dataset.lang;
    store(LS_LANG, lang);
    applyI18n();
    renderAll();
    renderReview();
  });

  // ---------- tabs, toast ----------
  function showTab(name) {
    $$(".tab").forEach((x) => x.classList.toggle("active", x.dataset.tab === name));
    $$("main.page").forEach((p) => (p.hidden = p.id !== `tab-${name}`));
    if (name === "quote" && window.Viz3D) window.Viz3D.resize();
  }
  $$(".tab").forEach((x) => x.addEventListener("click", () => showTab(x.dataset.tab)));

  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function renderAll() {
    renderSettings();
    renderChart();
    renderTreatments();
    renderQuote();
    renderPriceList();
    renderSaved();
  }

  // The 3D module loads after this script; it reads the lines when ready.
  window.DQ = {
    getLines: () => vizLines(vizState).lines,
    getVizOpts: () => ({ final: vizLines(vizState).final, state: quote.twoVisits ? vizState : "all" }),
    getLang: () => lang,
    pdfBlob: (lg = quote.lang) => makePdf(lg, true),
    docHTML: async (lg = quote.lang) => docHTML(await getImages(lg), lg),
    quote: () => quote,
    totals: () => calc(),
    read: (text) => readRequest(P.parse(text, settings)),
  };
  $$("[data-view]").forEach((b) => b.addEventListener("click", () => window.Viz3D && window.Viz3D.view(b.dataset.view)));

  applyI18n();
  renderAll();
})();

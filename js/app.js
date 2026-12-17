/* Dental Treatment Quote — plain JS, no build step. Data lives in localStorage. */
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
  const { t, tx, LANGS, VIS_COLORS, CATS, UNITS, VIS_KEYS } = window;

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

  // Settings from an older version get the new price list; clinic contact details are kept.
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
    s.clinic = Object.assign({}, d.clinic, s.clinic);
    s.items.forEach((it) => {
      it.id = it.id || uid();
      if (typeof it.name === "string") it.name = { en: it.name };
      it.name = it.name || { en: "" };
      it.info = it.info || {};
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

  function newQuote() {
    const iso = today();
    return {
      id: uid(),
      number: `Q-${iso.replace(/-/g, "")}-${String(Math.floor(Math.random() * 900) + 100)}`,
      date: iso,
      patient: { name: "", expected: "" },
      lines: [],
      twoVisits: false,
      discount: 0,
      discountType: "pct",
      notes: "",
      lang,
    };
  }

  function migrateQuote(q) {
    if (!q || !Array.isArray(q.lines)) return newQuote();
    q.patient = Object.assign({ name: "", expected: "" }, q.patient);
    if (!LANGS.includes(q.lang)) q.lang = lang;
    q.lines = q.lines.map((l) =>
      Object.assign({ teeth: [], jaws: [], sides: [], info: {}, allon: 0 }, l, {
        names: l.names || { en: l.name || "" },
        unit: UNITS.includes(l.unit) ? l.unit : l.teeth && l.teeth.length ? "tooth" : "once",
      })
    );
    return q;
  }

  let settings = migrate(load(LS_SETTINGS));
  let quote = migrateQuote(load(LS_QUOTE));
  let saved = (load(LS_SAVED) || []).map(migrateQuote);
  const selected = new Set();
  let mode = null; // {type:"place", item} | {type:"edit", lineId}

  const saveSettings = () => store(LS_SETTINGS, settings);
  const saveQuote = () => store(LS_QUOTE, quote);
  saveSettings();

  // ---------- money & dates ----------
  const LOCALE = { en: "en-GB", fr: "fr-FR", ar: "ar-u-nu-latn" };
  function money(n, lg = lang) {
    try {
      return new Intl.NumberFormat(lg === "fr" ? "fr-FR" : "en-GB", {
        style: "currency",
        currency: settings.currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
      }).format(n);
    } catch {
      return `${settings.currency} ${n.toFixed(2)}`;
    }
  }
  const m = (n, lg) => `<bdi class="money">${esc(money(n, lg))}</bdi>`;
  const round2 = (n) => Math.round(n * 100) / 100;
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

  // Payment: all at once (1 visit), or each visit paid in cash at that visit. Never in advance.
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

  // ---------- teeth, jaws, sides ----------
  const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
  const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
  const jawOf = (n) => (n < 30 ? "upper" : "lower");
  const ALLON = {
    4: { upper: [12, 22, 15, 25], lower: [32, 42, 35, 45] },
    6: { upper: [12, 14, 16, 22, 24, 26], lower: [32, 34, 36, 42, 44, 46] },
  };
  const FULL12 = { upper: [16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26], lower: [46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36] };
  const sortT = (a) => [...a].sort((x, y) => x - y);

  function toothKind(n) {
    const p = n % 10;
    return p >= 6 ? "molar" : p >= 4 ? "premolar" : p === 3 ? "canine" : "incisor";
  }

  const visColor = (l) => (l.allon ? VIS_COLORS.allon : VIS_COLORS[l.vis] || "#b0b8b5");

  function syncQty(l) {
    if (l.unit === "tooth") l.qty = l.teeth.length;
    if (l.unit === "jaw") l.qty = l.jaws.length;
    if (l.unit === "side") l.qty = l.sides.length;
  }

  function implantTeeth() {
    const s = new Set();
    quote.lines.forEach((l) => l.vis === "implant" && l.teeth.forEach((n) => s.add(n)));
    return s;
  }
  function allonJaws() {
    const s = new Set();
    quote.lines.forEach((l) => l.allon && l.jaws.forEach((j) => s.add(j)));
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
  const lineName = (l, lg = lang) => (l.allon ? `All-on-${l.allon} · ${tx(l.names, lg)}` : tx(l.names, lg));

  function lineWhere(l, lg = lang) {
    const parts = [];
    if (l.unit === "jaw" || l.allon) l.jaws.forEach((j) => parts.push(t("loc." + j, lg)));
    if (l.unit === "side") l.sides.forEach((s) => parts.push(t("loc." + s, lg)));
    if (l.teeth.length) parts.push(sortT(l.teeth).join(", "));
    return parts.join(" · ");
  }

  // ---------- tooth chart (FDI numbering) ----------
  function renderChart() {
    const marks = {};
    quote.lines.forEach((l) => {
      if (l.vis === "none") return;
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

    const banner = $("#chartBanner");
    if (mode && mode.type === "place") {
      banner.hidden = false;
      banner.innerHTML = `<span>${esc(T("place.msg", { name: tx(mode.item.name, lang) }))}</span>
        <button class="btn primary sm" data-banner="add">${esc(T("place.add"))}</button>
        <button class="btn ghost sm" data-banner="cancel">${esc(T("place.cancel"))}</button>`;
    } else if (editLine) {
      banner.hidden = false;
      banner.innerHTML = `<span>${esc(T("edit.msg", { name: lineName(editLine) }))}</span>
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
      l.teeth = l.teeth.includes(n) ? l.teeth.filter((x) => x !== n) : sortT([...l.teeth, n]);
      syncQty(l);
      saveQuote();
      renderQuote();
    } else {
      selected.has(n) ? selected.delete(n) : selected.add(n);
    }
    renderChart();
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
      if (l && (l.unit === "tooth" || l.allon) && !l.teeth.length) quote.lines = quote.lines.filter((x) => x !== l);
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
  function openModal({ title, body = "", buttons, read }) {
    return new Promise((resolve) => {
      const box = $("#modal");
      $("#mTitle").textContent = title;
      $("#mBody").innerHTML = body;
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

  // ---------- treatment buttons ----------
  function renderTreatments() {
    const html = CATS.map((cat) => {
      const items = settings.items.filter((i) => i.cat === cat);
      const allon =
        cat === "implants" && settings.items.some((i) => i.vis === "implant")
          ? [4, 6]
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
        items
          .map(
            (i) => `<button class="treat" data-item="${i.id}">
              <span class="tname">${i.vis !== "none" ? `<i class="dot" style="background:${VIS_COLORS[i.vis]}"></i>` : ""}${esc(tx(i.name, lang))}</span>
              <span class="tprice">${m(+i.price)} <em>${esc(i.unit === "once" ? "" : T("unit." + i.unit))}</em></span>
            </button>`
          )
          .join("") +
        allon +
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

  function makeLine(item, where) {
    const l = {
      id: uid(),
      itemId: item.id,
      key: item.key,
      names: clone(item.name),
      info: clone(item.info || {}),
      note: item.note ? clone(item.note) : null,
      price: +item.price || 0,
      unit: item.unit,
      visit: +item.visit || 1,
      vis: item.vis,
      sub: item.sub || "",
      qty: 1,
      teeth: sortT(where.teeth || []),
      jaws: where.jaws || [],
      sides: where.sides || [],
      allon: where.allon || 0,
    };
    syncQty(l);
    if (l.unit === "cc") l.qty = Math.max(1, l.teeth.length);
    return l;
  }

  function addItem(item, where, quiet) {
    let note = "";
    if (item.unit === "night" || item.unit === "once") {
      const ex = quote.lines.find((l) => l.itemId === item.id);
      if (ex && item.unit === "night") ex.qty += 1;
      else if (!ex) quote.lines.push(makeLine(item, where));
    } else {
      const l = makeLine(item, where);
      if (l.vis === "crown" && onImplants(l.teeth)) {
        l.visit = 2;
        if (!quote.twoVisits) {
          quote.twoVisits = true;
          note = " — " + T("toast.two");
        }
      }
      quote.lines.push(l);
    }
    selected.clear();
    saveQuote();
    renderQuote();
    renderChart();
    if (!quiet) toast(T("toast.added", { name: tx(item.name, lang) }) + note);
  }

  // All-on-4 / All-on-6: choose jaw and implant; optional temporary + zirconium teeth.
  async function allOn(n) {
    mode = null;
    renderChart();
    const implants = settings.items.filter((i) => i.vis === "implant");
    const temp = settings.items.find((i) => i.key === "temp") || settings.items.find((i) => i.vis === "temp" && i.unit === "jaw");
    const zirc = settings.items.find((i) => i.key === "zirc") || settings.items.find((i) => i.vis === "crown" && i.unit === "tooth");
    const body = `
      <div class="seg mseg" id="mJaw">
        <button data-j="upper" class="on">${esc(T("loc.upper"))}</button>
        <button data-j="lower">${esc(T("loc.lower"))}</button>
        <button data-j="both">${esc(T("modal.both"))}</button>
      </div>
      <label>${esc(T("modal.brand"))}
        <select id="mBrand">${implants.map((i) => `<option value="${i.id}">${esc(tx(i.name, lang))} — ${esc(money(+i.price))}</option>`).join("")}</select>
      </label>
      ${temp ? `<label class="check"><input type="checkbox" id="mTemp" checked /> ${esc(T("modal.addTemp", { price: money(+temp.price) }))}</label>` : ""}
      ${zirc ? `<label class="check"><input type="checkbox" id="mZirc" checked /> ${esc(T("modal.addZirc", { price: money(+zirc.price) }))}</label>` : ""}
      <p class="hint">${esc(T("exp.allon" + n))}</p>`;
    const p = openModal({
      title: `All-on-${n}`,
      body,
      buttons: [
        { label: T("modal.add"), value: "add", primary: true },
        { label: T("modal.cancel"), value: null },
      ],
      read: () => ({
        jaw: $("#mJaw .on").dataset.j,
        brand: $("#mBrand").value,
        temp: !!($("#mTemp") && $("#mTemp").checked),
        zirc: !!($("#mZirc") && $("#mZirc").checked),
      }),
    });
    $("#mJaw").addEventListener("click", (e) => {
      const b = e.target.closest("[data-j]");
      if (!b) return;
      $$("#mJaw button").forEach((x) => x.classList.toggle("on", x === b));
    });
    const r = await p;
    if (!r) return;
    const impl = implants.find((i) => i.id === r.brand);
    const jaws = r.jaw === "both" ? ["upper", "lower"] : [r.jaw];
    for (const j of jaws) {
      quote.lines.push(makeLine(impl, { teeth: ALLON[n][j], jaws: [j], allon: n }));
      if (r.temp) quote.lines.push(makeLine(temp, { jaws: [j] }));
      if (r.zirc) {
        const z = makeLine(zirc, { teeth: FULL12[j] });
        z.visit = 2;
        quote.lines.push(z);
      }
    }
    if (r.zirc) quote.twoVisits = true;
    saveQuote();
    renderQuote();
    renderChart();
    toast(T("toast.added", { name: `All-on-${n}` }));
  }

  // ---------- quote lines & summary ----------
  function renderLines() {
    if (!quote.lines.length) {
      $("#lines").innerHTML = `<p class="empty">${esc(T("q.empty"))}</p>`;
      return;
    }
    const order = quote.twoVisits ? [...quote.lines].sort((a, b) => lineVisit(quote, a) - lineVisit(quote, b)) : quote.lines;
    $("#lines").innerHTML = order
      .map((l) => {
        const v = lineVisit(quote, l);
        const editing = mode && mode.type === "edit" && mode.lineId === l.id;
        const chips = (key, opts, cur) =>
          `<span class="chips">${opts
            .map((o) => `<button data-act="${key}:${o}" class="${cur.includes(o) ? "on" : ""}">${esc(T("loc." + o))}</button>`)
            .join("")}</span>`;
        let place = "";
        if (l.unit === "tooth" || l.unit === "cc" || l.allon)
          place = `<button class="btn ghost xs ${editing ? "on" : ""}" data-act="teeth">📍 ${esc(T("q.editTeeth"))}</button>`;
        else if (l.unit === "jaw") place = chips("jaw", ["upper", "lower"], l.jaws);
        else if (l.unit === "side") place = chips("side", ["right", "left"], l.sides);
        const editableQty = l.unit === "cc" || l.unit === "night" || l.unit === "once";
        const qty = editableQty
          ? `<button class="qbtn" data-act="dec" aria-label="−">−</button>
             <input class="qty" type="number" min="0" step="${l.unit === "cc" ? "0.5" : "1"}" value="${l.qty}" data-field="qty" />
             <button class="qbtn" data-act="inc" aria-label="+">+</button>
             ${l.unit === "cc" ? `<span class="x">${esc(T("qty.cc"))}</span>` : l.unit === "night" ? `<span class="x">${esc(T("qty.nights"))}</span>` : ""}`
          : `<span class="qfix">${l.qty}</span>`;
        const where = lineWhere(l);
        return `
      <div class="line ${editing ? "editing" : ""}" data-line="${l.id}">
        <div class="lmain">
          <div class="lname"><i class="dot" style="background:${visColor(l)}"></i>${esc(lineName(l))}</div>
          ${where && l.unit !== "jaw" && l.unit !== "side" ? `<div class="lteeth">${esc(where)}</div>` : ""}
          <div class="lctrl">${place}</div>
          <div class="lctrl">
            ${qty}
            <span class="x">×</span>
            <input class="price" type="number" min="0" step="any" value="${l.price}" data-field="price" />
            ${quote.twoVisits ? `<span class="vpick"><button data-act="v1" class="${v === 1 ? "on" : ""}">V1</button><button data-act="v2" class="${v === 2 ? "on" : ""}">V2</button></span>` : ""}
          </div>
        </div>
        <div class="lright">
          <strong>${m(round2(l.qty * l.price))}</strong>
          <button class="del" data-act="del" aria-label="✕">✕</button>
        </div>
      </div>`;
      })
      .join("");
  }

  function renderSummary() {
    const c = calc();
    $("#subtotal").innerHTML = m(c.subtotal);
    $("#discountLine").hidden = !c.disc;
    $("#discountAmt").innerHTML = "− " + m(c.disc);
    $("#total").innerHTML = m(c.total);
    $("#quoteNo").textContent = quote.number;
    $$("#visitMode button").forEach((b) => b.classList.toggle("on", (+b.dataset.visits === 2) === !!quote.twoVisits));
    $$("#pdfLang button").forEach((b) => b.classList.toggle("on", b.dataset.lang === quote.lang));
    $("#visitTotals").innerHTML = c.two
      ? [1, 2]
          .map(
            (v) => `<div class="row visit"><span>${esc(T("visit." + v))}<small>${esc(T("q.paidVisit", { n: v }))}</small></span><strong>${m(v === 1 ? c.v1 : c.v2)}</strong></div>`
          )
          .join("")
      : `<div class="row visit"><span>${esc(T("q.single"))}<small>${esc(T("q.paidCash"))}</small></span><strong>${m(c.total)}</strong></div>`;
  }

  // "What will be done": one entry per treatment, with where and a written explanation.
  function explainItems(lines, lg) {
    const groups = new Map();
    for (const l of lines) {
      const key = l.allon ? `allon${l.allon}|${l.itemId}` : l.itemId || l.id;
      let g = groups.get(key);
      if (!g) {
        g = {
          title: l.allon ? `All-on-${l.allon} — ${tx(l.names, lg)}` : tx(l.names, lg),
          color: l.vis === "none" && !l.allon ? "#b0b8b5" : visColor(l),
          text: l.allon ? `${t("exp.allon" + l.allon, lg)} ${tx(l.note, lg)}`.trim() : tx(l.info, lg),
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
      const v = l.allon ? "allon" : l.vis;
      if (v && v !== "none" && !out.includes(v)) out.push(v);
    });
    return out;
  }
  function legendHTML(lines, lg) {
    return legendTypes(lines)
      .map((v) => `<span class="lg"><i style="background:${VIS_COLORS[v]}"></i>${esc(t("vis." + v, lg))}</span>`)
      .join("");
  }

  function renderQuote() {
    renderLines();
    renderSummary();
    if (window.Viz3D) window.Viz3D.update(quote.lines, lang);
    $("#vizLegend").innerHTML = legendHTML(quote.lines, lang);
    $("#explain").innerHTML = quote.lines.length ? explainHTML(quote.lines, lang) : `<p class="empty">${esc(T("explain.empty"))}</p>`;
  }

  $("#visitMode").addEventListener("click", (e) => {
    const b = e.target.closest("[data-visits]");
    if (!b) return;
    quote.twoVisits = b.dataset.visits === "2";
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

  $("#lines").addEventListener("click", (e) => {
    const lineEl = e.target.closest("[data-line]");
    const btn = e.target.closest("[data-act]");
    if (!lineEl || !btn) return;
    const act = btn.dataset.act;
    const l = quote.lines.find((x) => x.id === lineEl.dataset.line);
    if (!l) return;
    if (act === "del") {
      quote.lines = quote.lines.filter((x) => x !== l);
      if (mode && mode.lineId === l.id) mode = null;
    }
    if (act === "v1" || act === "v2") l.visit = act === "v2" ? 2 : 1;
    if (act === "inc") l.qty = round2((+l.qty || 0) + 1);
    if (act === "dec") {
      l.qty = Math.max(0, round2((+l.qty || 0) - 1));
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
        if (k === "jaw") l.jaws = next;
        else l.sides = next;
        syncQty(l);
      }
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
      ["#pExpected", () => quote.patient.expected, (v) => (quote.patient.expected = v)],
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
    if (quote.lines.length && !confirm(T("confirm.new"))) return;
    quote = newQuote();
    selected.clear();
    mode = null;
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
    toast(T("toast.saved"));
  });

  // ---------- PDF / print document ----------
  let lastImgs = null;

  function tableHTML(lines, lg) {
    const L = (k) => esc(t(k, lg));
    const rows = lines
      .map(
        (l) => `<tr>
          <td>${esc(lineName(l, lg))}</td>
          <td>${esc(lineWhere(l, lg)) || "—"}</td>
          <td class="r">${l.qty}</td>
          <td class="r">${m(+l.price, lg)}</td>
          <td class="r">${m(round2(l.qty * l.price), lg)}</td>
        </tr>`
      )
      .join("");
    return `<table class="d-table">
      <thead><tr><th>${L("th.treatment")}</th><th>${L("th.where")}</th><th class="r">${L("th.qty")}</th><th class="r">${L("th.unit")}</th><th class="r">${L("th.amount")}</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="5">—</td></tr>`}</tbody></table>`;
  }

  function docHTML(imgs, lg = quote.lang, embed = null) {
    const L = (k, v) => esc(t(k, lg, v));
    const c = calc();
    const cl = settings.clinic;
    const contact = [cl.phone, cl.email, cl.web].filter(Boolean).map((x) => `<bdi>${esc(x)}</bdi>`).join("  ·  ");
    const legend = legendHTML(quote.lines, lg);
    const discLabel = quote.discountType === "pct" ? ` (${quote.discount}%)` : "";

    const visits = c.two
      ? [1, 2]
          .map((v) => {
            const ls = quote.lines.filter((l) => lineVisit(quote, l) === v);
            return `<div class="d-visit">
              <div class="d-vhead">${L("visit." + v)}</div>
              ${tableHTML(ls, lg)}
              <div class="d-vpay"><span>${L("q.paidVisit", { n: v })}</span><strong>${m(v === 1 ? c.v1 : c.v2, lg)}</strong></div>
            </div>`;
          })
          .join("")
      : `<div class="d-visit">${tableHTML(quote.lines, lg)}</div>`;

    const images = imgs
      ? `<div class="d-hero"><img src="${imgs.front}" /></div>
         <div class="d-sides">
           <figure><img src="${imgs.right}" /><figcaption>${L("viz.right")}</figcaption></figure>
           <figure><img src="${imgs.left}" /><figcaption>${L("viz.left")}</figcaption></figure>
         </div>`
      : `<p class="d-noimg">${L("doc.noimg")}</p>`;

    return `
    <div class="doc" dir="${lg === "ar" ? "rtl" : "ltr"}" lang="${lg}">
      <div class="d-page">
        <div class="d-head">
          <img class="d-logo" src="${embed ? embed.logo : "img/logo_gold.png"}" />
          <div class="d-meta">
            <div class="d-title">${L("doc.title")}</div>
            <div><bdi>${esc(quote.number)}</bdi></div>
            <div>${esc(fmtDate(quote.date, lg))}</div>
            <div>${L("doc.validUntil", { date: fmtDate(addMonths(quote.date, 2), lg) })}</div>
          </div>
        </div>
        <div class="d-body">
          <div class="d-patient">
            <div><span>${L("doc.patient")}</span><strong>${esc(quote.patient.name) || "—"}</strong></div>
            ${quote.patient.expected ? `<div><span>${L("doc.expected")}</span><strong>${esc(fmtDate(quote.patient.expected, lg))}</strong></div>` : ""}
            <div><span>${L("doc.treatment")}</span><strong>${L(c.two ? "q.v2" : "q.v1")}</strong></div>
            <div class="d-ptotal"><span>${L("doc.total")}</span><strong>${m(c.total, lg)}</strong></div>
          </div>
          <h3 class="d-h">${L("doc.in3d")}</h3>
          ${images}
          ${legend ? `<div class="d-legend">${legend}</div>` : ""}
          <p class="d-illus">${L("doc.illus")}</p>
        </div>
      </div>

      <div class="d-page d-break">
        <div class="d-body">
          <h3 class="d-h">${L("doc.what")}</h3>
          <div class="d-explain">${explainHTML(quote.lines, lg)}</div>

          <h3 class="d-h">${L("doc.price")}</h3>
          ${visits}
          <div class="d-totals">
            <div><span>${L("doc.subtotal")}</span><span>${m(c.subtotal, lg)}</span></div>
            ${c.disc ? `<div><span>${L("doc.discount")}${discLabel}</span><span>− ${m(c.disc, lg)}</span></div>` : ""}
            <div class="d-grand"><span>${L("doc.total")}</span><span>${m(c.total, lg)}</span></div>
            ${
              c.two
                ? `<div><span>${L("q.paidVisit", { n: 1 })}</span><span>${m(c.v1, lg)}</span></div><div><span>${L("q.paidVisit", { n: 2 })}</span><span>${m(c.v2, lg)}</span></div>`
                : `<div><span>${L("q.paidCash")}</span><span>${m(c.total, lg)}</span></div>`
            }
          </div>
          <div class="d-pay">
            <h4>${L("doc.payment")}</h4>
            <p>${L("pay.cash")} ${L(c.two ? "pay.perVisit" : "pay.once")}</p>
          </div>
          ${quote.notes ? `<div class="d-notes"><h4>${L("doc.notes")}</h4><p>${esc(quote.notes).replace(/\n/g, "<br>")}</p></div>` : ""}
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
    if (window.Viz3D) window.Viz3D.update(quote.lines, lang);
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
    if (!window.Viz3D) return null;
    try {
      await fontsReady(lg);
      lastImgs = await window.Viz3D.snapshots(quote.lines, lg);
    } catch (err) {
      console.error(err);
      lastImgs = null;
    }
    return lastImgs;
  }

  const fileName = () =>
    `${quote.number}${quote.patient.name ? " - " + quote.patient.name.replace(/[\\/:*?"<>|]/g, "") : ""}`;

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
            // fonts must sit in the copy html2canvas draws from
            onclone: (d) => {
              if (!embed || !embed.css) return;
              // html2canvas drops <style> tags when it copies the page, and draws only the .doc
              // element, so the fonts go inside the copied .doc
              // (html2pdf draws its own copy of .doc, so add them to every copy)
              d.querySelectorAll(".doc").forEach((docEl) => {
                const st = d.createElement("style");
                st.textContent = embed.css;
                docEl.prepend(st);
              });
            },
          },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
          pagebreak: { mode: ["css"], before: ".d-break", avoid: ["tr", ".ex", ".d-totals", ".d-notes", ".d-vpay", ".d-pay", ".d-valid", ".d-vhead"] },
        })
        .from(host.firstElementChild);
      return asBlob ? await worker.outputPdf("blob") : await worker.save();
    } finally {
      host.remove();
      window.scrollTo(sx, sy);
      if (window.Viz3D) window.Viz3D.update(quote.lines, lang);
    }
  }

  $("#btnPdf").addEventListener("click", async () => {
    if (!window.html2pdf) return alert("The PDF library could not load (no internet?). Use Print → Save as PDF instead.");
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

  $("#btnPrint").addEventListener("click", () => printDoc(quote.lang));
  window.addEventListener("beforeprint", () => {
    if (!$("#printDoc").innerHTML) $("#printDoc").innerHTML = docHTML(lastImgs, quote.lang);
  });
  window.addEventListener("afterprint", () => ($("#printDoc").innerHTML = ""));

  // ---------- saved quotes ----------
  function renderSaved() {
    if (!saved.length) {
      $("#savedList").innerHTML = `<p class="empty">${esc(T("saved.empty"))}</p>`;
      return;
    }
    const H = (k) => esc(T(k));
    $("#savedList").innerHTML =
      `<div class="table-wrap"><table class="saved-table"><thead><tr><th>${H("saved.colQuote")}</th><th>${H("saved.colPatient")}</th><th>${H("saved.colExpected")}</th><th>${H("saved.colDate")}</th><th>${H("saved.colVisits")}</th><th class="r">${H("saved.colTotal")}</th><th></th></tr></thead><tbody>` +
      saved
        .map(
          (q) => `<tr>
            <td><bdi>${esc(q.number)}</bdi></td>
            <td>${esc(q.patient.name) || "—"}</td>
            <td>${esc(fmtDate(q.patient.expected))}</td>
            <td>${esc(fmtDate(q.date))}</td>
            <td>${q.twoVisits ? 2 : 1}</td>
            <td class="r">${m(calc(q).total)}</td>
            <td class="r nowrap">
              <button class="btn sm" data-open="${q.id}">${H("saved.open")}</button>
              <button class="btn sm" data-dup="${q.id}">${H("saved.dup")}</button>
              <button class="btn ghost sm" data-rm="${q.id}">${H("saved.del")}</button>
            </td></tr>`
        )
        .join("") +
      `</tbody></table></div>`;
  }

  $("#savedList").addEventListener("click", (e) => {
    const { open, dup, rm } = e.target.dataset;
    if (open || dup) {
      const q = migrateQuote(clone(saved.find((x) => x.id === (open || dup))));
      if (dup) {
        const fresh = newQuote();
        Object.assign(q, { id: fresh.id, number: fresh.number, date: fresh.date, savedAt: undefined });
      }
      quote = q;
      selected.clear();
      mode = null;
      saveQuote();
      bindQuoteFields();
      renderAll();
      showTab("quote");
    }
    if (rm && confirm(T("confirm.del"))) {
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
    setBrand();
  }

  [
    ["#sName", (v) => (settings.clinic.name = v)],
    ["#sPhone", (v) => (settings.clinic.phone = v)],
    ["#sEmail", (v) => (settings.clinic.email = v)],
    ["#sWeb", (v) => (settings.clinic.web = v)],
    ["#sAddr", (v) => (settings.clinic.address = v)],
    ["#sCurrency", (v) => (settings.currency = v)],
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
          <td><input type="number" min="0" step="any" data-f="price" value="${i.price}" /></td>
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
    else it[f] = f === "price" ? Math.max(0, parseFloat(v) || 0) : f === "visit" ? +v : v;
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
    settings.items.push({ id, cat: "other", name: { en: T("set.newItem"), fr: "", ar: "" }, info: {}, price: 0, unit: "tooth", visit: 1, vis: "none" });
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
    toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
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
    getLines: () => quote.lines,
    getLang: () => lang,
    pdfBlob: (lg = quote.lang) => makePdf(lg, true),
    docHTML: async (lg = quote.lang) => docHTML(await getImages(lg), lg),
  };
  $$("[data-view]").forEach((b) => b.addEventListener("click", () => window.Viz3D && window.Viz3D.view(b.dataset.view)));

  applyI18n();
  renderAll();
})();

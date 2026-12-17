/* Plan engine: one builder for templates, typed requests and the tooth chart.
   Reads a request, makes quote lines (with visit, stage, jaw, teeth, units, price snapshot,
   billing status and source), the trips (stay and inclusions) and the totals.
   Plain browser JS; also loads in Node for tests (module.exports). */
(function (root) {
  "use strict";

  // ---------- teeth ----------
  const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
  const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
  // 14-unit schematic arch, wisdom teeth excluded
  const ARCH14 = { upper: UPPER.slice(1, -1), lower: LOWER.slice(1, -1) };
  // All-on-4 bridge, 12 units per arch (kept until the clinic confirms otherwise)
  const FULL12 = { upper: [16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26], lower: [46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36] };
  // implant sites drawn in the illustration (provisional, the dentist decides the real positions)
  const ALLON = {
    4: { upper: [12, 22, 15, 25], lower: [32, 42, 35, 45] },
    6: { upper: [12, 14, 16, 22, 24, 26], lower: [32, 34, 36, 42, 44, 46] },
  };
  const JAWS = ["upper", "lower"];
  const jawOf = (n) => (n < 30 ? "upper" : "lower");
  const isFDI = (n) => n >= 11 && n <= 48 && n % 10 >= 1 && n % 10 <= 8;
  const sortT = (a) => [...a].sort((x, y) => x - y);

  const uid = () => Math.random().toString(36).slice(2, 10);
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const tri = (k, v) => (root.tri ? root.tri(k, v) : { en: k, fr: k, ar: k });

  // ---------- trips ----------
  const TRAVEL = ["hotel", "transfer", "breakfast", "clinicTransfer", "translation"];
  const TRAVEL_ITEM = { hotel: "hotel", transfer: "transfer", breakfast: "breakfast", clinicTransfer: "clinic_transfer", translation: "translation" };
  // status: charge (billed) | included (no added charge) | extra (paid on top, also with a fixed price) | excluded | unset
  function newTrip(days = null, nights = null, defaults = {}) {
    const t = { days, nights, auto: true };
    for (const k of TRAVEL) t[k] = defaults[k] || "unset";
    return t;
  }

  // ---------- price lookups ----------
  const itemBy = (settings, key) => settings.items.find((i) => i.key === key);
  const priceOf = (v) => (v === null || v === undefined || v === "" || isNaN(+v) ? null : +v);
  const implantItems = (settings) => settings.items.filter((i) => i.vis === "implant");
  function brandItem(settings, key) {
    const list = implantItems(settings);
    return list.find((i) => i.key === key) || list.find((i) => i.key === settings.defaultBrand) || list[0] || null;
  }

  // =====================================================================================
  //  PARSER: one sentence → request
  // =====================================================================================
  const AR = "\\u0600-\\u06FF";
  const arw = (s) => new RegExp(`(?<![${AR}])(?:${s})(?![${AR}])`, "g");
  const WORDNUM = [
    [/\btwenty[\s-]?eight\b|\bvingt[\s-]?huit\b/g, "28"],
    [/\btwenty[\s-]?four\b|\bvingt[\s-]?quatre\b/g, "24"],
    [/\bfourteen\b|\bquatorze\b/g, "14"],
    [/\btwelve\b|\bdouze\b/g, "12"],
    [/\bten\b|\bdix\b/g, "10"],
    [/\bnine\b/g, "9"],
    [/\beight\b|\bhuit\b/g, "8"],
    [/\bseven\b|\bsept\b/g, "7"],
    [/\bsix\b/g, "6"],
    [/\bfive\b|\bcinq\b/g, "5"],
    [/\bfour\b|\bquatre\b/g, "4"],
    [/\bthree\b|\btrois\b/g, "3"],
    [/\btwo\b|\bdeux\b/g, "2"],
    [/\bone\b|\bune?\b/g, "1"],
    [arw("ثمانية وعشرين|ثمانية وعشرون|ثمان وعشرين"), "28"],
    [arw("أربعة عشر|اربعة عشر|أربع عشرة|اربع عشرة"), "14"],
    [arw("اثنا عشر|اثني عشر|إثنا عشر"), "12"],
    [arw("عشرة|عشر"), "10"],
    [arw("ثمانية|ثماني|ثمان"), "8"],
    [arw("سبعة|سبع"), "7"],
    [arw("ستة|ست"), "6"],
    [arw("خمسة|خمس"), "5"],
    [arw("أربعة|اربعة|أربع|اربع"), "4"],
    [arw("ثلاثة|ثلاث"), "3"],
    [arw("اثنان|اثنين|إثنين|اثنتين"), "2"],
    [arw("واحدة|واحد"), "1"],
  ];

  const W = {
    upper: "upper|top|maxilla\\w*|maxillaire|haut|sup[ée]rieure?s?|العلوي|علوي|فوق",
    lower: "lower|bottom|mandib\\w*|bas|inf[ée]rieure?s?|السفلي|سفلي|تحت",
    both: "both(?: jaws| arches)?|2 jaws|2 arches|full[- ]mouth|upper and lower|top and bottom|2 m[aâ]choires|les 2|haut et bas|bimaxillaire|الفكين|كلا الفكين|الاثنين",
  };
  const rx = (s, f = "") => new RegExp(s, f);
  const has = (s, re) => rx(re, "i").test(s);

  const KEY = {
    ao: "(?:all[\\s-]*on[\\s-]*|\\bao[\\s-]?)([46])(?!\\d)|(?:الكل على|أول أون|اول اون)\\s*([46])",
    zirc: "zircon\\w*|zircone|زيركون\\w*|\\bcrowns?\\b|couronnes?|تيجان|تاج|\\bunits?\\b|unit[ée]s?|bridges?|جسر",
    implants: "implant\\w*|زرع\\w*|زراع\\w*",
    extract: "extract\\w*|avulsion\\w*|خلع",
    rootcanal: "root[\\s-]*canal\\w*|\\bcanal\\b|\\bcanaux\\b|endodont\\w*|d[ée]vitalis\\w*|علاج (?:ال)?عصب|سحب (?:ال)?عصب|عصب",
    graft: "graft\\w*|greffe\\w*|تطعيم|طعم عظمي",
    sinus: "sinus|رفع (?:ال)?جيب|الجيب الفكي|جيب",
    guard: "night[\\s-]*guard|\\bguards?\\b|goutti[eè]re\\w*|bruxis\\w*|واقي",
    temp: "temporar\\w*|provisoire\\w*|\\btemps?\\b|مؤقت\\w*",
  };
  const NEG = "\\b(?:no|without|not|sans|pas de|aucune?)\\b|بدون|لا يوجد|بلا";
  const FULL = "\\bfull\\b|complete|complet\\w*|entire|whole|toute?s?|كامل\\w*";
  const TRAVEL_W = {
    hotel: "hotel|h[ôo]tel|accommodation|h[ée]bergement|stay|فندق|إقامة|اقامة",
    transfer: "airport|transfers?|transferts?|pick[- ]?up|vip|مطار|توصيل|نقل",
    breakfast: "breakfast|petit[- ]d[ée]jeuner|فطور|إفطار|افطار",
    clinicTransfer: "clinic transfer|transfer to (?:the )?clinic|clinic shuttle|navette|توصيل (?:إلى|الى) العيادة",
    translation: "translat\\w*|interpret\\w*|traduct\\w*|interpr[eè]te|ترجم\\w*|مترجم",
    travel: "travel|logistics|voyage|السفر|الرحلة",
  };
  const STATUS_W = {
    included: "included|inclus\\w*|free|offert\\w*|gratuit\\w*|complimentary|مشمول\\w*|مجان\\w*|ضمن",
    extra: "extra|on top|en sus|en plus|suppl[ée]ment\\w*|على حساب|إضافي|اضافي",
    charge: "billable|billed|charged|paid|payant\\w*|factur\\w*|مدفوع|محسوب",
    excluded: "excluded|not included|exclu\\w*|non inclus\\w*|without|\\bno\\b|sans|بدون|غير مشمول",
  };

  function normalize(text) {
    let s = " " + String(text || "").toLowerCase() + " ";
    s = s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    s = s.replace(/[’']/g, " ").replace(/[–—]/g, "-").replace(/×/g, "x");
    for (const [re, n] of WORDNUM) s = s.replace(re, n);
    return s;
  }

  // Remove a regex's matches from s, calling fn for each. Returns the new string.
  function take(s, re, fn) {
    return s.replace(re, (...a) => {
      const r = fn(...a);
      return r === false ? a[0] : " ";
    });
  }

  const CUR = [
    ["EUR", "€|\\beur\\b|\\beuros?\\b"],
    ["GBP", "£|\\bgbp\\b|\\bpounds?\\b|\\bsterling\\b"],
    ["USD", "\\$|\\busd\\b|\\bdollars?\\b"],
    ["TRY", "\\btl\\b|\\btry\\b|\\blira\\b|₺"],
  ];
  const CURRE = "(?:€|£|\\$|₺|eur(?:os?)?\\b|gbp\\b|usd\\b|tl\\b|try\\b|euros?\\b|dollars?\\b|pounds?\\b)";
  const NUM = "(\\d+(?:[.,]\\d+)?)";
  const PRICE_NOUN = {
    implant: "implants?|implantes?|زرعة|زرعات",
    zirc: "zircon\\w*|zircone|crowns?|couronnes?|units?|unit[ée]s?|تاج|زيركون",
    hotel: "nights?|nuits?|ليلة|hotel|h[ôo]tel",
    transfer: "transfers?|transferts?|trips?|voyages?",
    extract: "extractions?|خلع",
    rootcanal: "root canals?|canals?",
    graft: "cc|grafts?|greffes?",
    temp: "temporar\\w*|provisoire\\w*",
    guard: "night ?guards?|guards?",
  };
  const numv = (x) => +String(x).replace(",", ".");

  function parse(text, settings) {
    const req = emptyRequest();
    req.text = text;
    if (!String(text || "").trim()) return req;
    let s = normalize(text);

    // patient name (from the original capitalisation)
    const nm = String(text).match(/(?:patient|for|pour|mr\.?|mrs\.?|ms\.?|mme|m\.|للمريض|المريض|المريضة)\s*[:\-]?\s*([A-ZÀ-Ý][\wÀ-ÿ'-]+(?:\s+[A-ZÀ-Ý][\wÀ-ÿ'-]+){0,3})/);
    if (nm && !/^(All|AO|Venus|Medigma|Bego|Straumann)\b/.test(nm[1])) {
      req.opts.patient = { name: nm[1] };
      s = s.split(nm[1].toLowerCase()).join(" ");
    }

    // dates → expected date
    s = take(s, /(\d{4})-(\d{2})-(\d{2})/g, (_, y, mo, d) => ((req.opts.expected = `${y}-${mo}-${d}`), true));
    s = take(s, /\b(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})\b/g, (_, d, mo, y) => ((req.opts.expected = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`), true));

    // currency
    for (const [code, re] of CUR) if (rx(re, "i").test(s)) { req.opts.currency = code; break; }

    // fixed amounts
    s = take(s, rx(`(?:fixed|package|forfait|prix fixe|prix global|سعر ثابت|باقة)\\s*(?:price|prix|total|overall|global|of|de|:)*\\s*${CURRE}?\\s*${NUM}\\s*${CURRE}?\\s*(each|per visit|per trip|per stage|a visit|par visite|chacune|pour chaque visite|لكل زيارة)?`, "g"), (_, n, each) => {
      req.opts.pricing = each ? { mode: "fixedVisit", perVisit: [numv(n), numv(n)] } : { mode: "fixedTotal", total: numv(n) };
    });
    s = take(s, rx(`(?:visit|visite|trip|زيارة)\\s*([12])\\s*[:=]?\\s*${CURRE}?\\s*${NUM}\\s*${CURRE}`, "g"), (_, v, n) => {
      const p = (req.opts.pricing = req.opts.pricing && req.opts.pricing.mode === "fixedVisit" ? req.opts.pricing : { mode: "fixedVisit", perVisit: [null, null] });
      p.perVisit[+v - 1] = numv(n);
    });
    s = take(s, rx(`total\\s*(?:price|prix|of|de|:)?\\s*${CURRE}\\s*${NUM}|total\\s*(?:price|prix|of|de|:)?\\s*${NUM}\\s*${CURRE}`, "g"), (_, a, b) => {
      req.opts.pricing = { mode: "fixedTotal", total: numv(a || b) };
    });

    // unit prices ("250 per implant", "implant at 250€", "100€ zirconium")
    const nouns = Object.entries(PRICE_NOUN);
    for (const [k, noun] of nouns) {
      s = take(s, rx(`${CURRE}?\\s*${NUM}\\s*${CURRE}?\\s*(?:per|each|/|a|an|par|pour|chaque|لكل|للـ?)\\s*(?:1\\s*)?(?:${noun})(?![a-z])`, "g"), (_, n) => {
        req.opts.prices[k] = numv(n);
      });
      s = take(s, rx(`(?:${noun})\\s*(?:at|@|:|=|for|à|a|ب)\\s*${CURRE}?\\s*${NUM}\\s*${CURRE}?(?:\\s*(?:each|per \\w+|chacune?|par \\w+|لكل \\S+))?`, "g"), (_, n) => {
        req.opts.prices[k] = numv(n);
      });
    }
    // numbers with a currency sign left over are prices, never counts
    s = take(s, rx(`${CURRE}\\s*\\d+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?\\s*${CURRE}`, "g"), () => {
      req.questions.push({ key: "ask.price", blocking: false });
    });

    // discount
    s = take(s, rx(`${NUM}\\s*%\\s*(?:discount|off|remise|r[ée]duction|خصم)?|(?:discount|remise|r[ée]duction|خصم)\\s*(?:of|de)?\\s*${NUM}\\s*(%)?`, "g"), (_, a, b, pct) => {
      req.opts.discount = a ? { value: numv(a), type: "pct" } : { value: numv(b), type: pct ? "pct" : "amt" };
    });

    // healing interval, stay, visit count
    s = take(s, /(\d+)\s*(?:-|to|à|a|الى|إلى)\s*(\d+)\s*(?:months?|mois|أشهر|شهور)/g, (_, a, b) => ((req.opts.healing = { min: +a, max: +b }), true));
    const stay = [];
    s = take(s, /(\d+)\s*(?:nights?|nuits?|ليال\S*|ليلة)/g, (_, n) => stay.push({ nights: +n }) && true);
    s = take(s, /(\d+)\s*(?:days?|jours?|أيام|ايام|يوم)/g, (_, n) => {
      const last = stay.find((x) => x.days == null);
      if (last) last.days = +n;
      else stay.push({ days: +n });
    });
    if (stay.length) req.opts.stay = stay;
    s = take(s, /(\d)\s*(?:visits?|trips?|visites?|voyages?|زيارات|زيارة|رحلات)/g, (_, n) => ((req.opts.visits = +n), true));

    // language of the patient document
    const LANG_W = [["ar", "arabic|arabe|عربي|بالعربي\\S*|العربية"], ["fr", "french|fran[cç]ais|فرنسي\\S*|بالفرنسي\\S*"], ["en", "english|anglais|انجليزي\\S*|إنجليزي\\S*|بالإنجليزي\\S*"]];
    for (const [lg, re] of LANG_W) s = take(s, rx(`(?:\\bin\\s+|\\ben\\s+|\\b)(?:${re})`, "g"), () => ((req.opts.lang = lg), true));

    // FDI site lists ("teeth 36, 46", "on 11 and 21", "#36")
    const SITE = [];
    s = s.replace(/(?:teeth|tooth|dents?|sites?|positions?|\bon\b|\bat\b|\ben\b|\bsur\b|الأسنان|السن|سن|على|#)\s*:?\s*(#?[1-4][1-8](?!\d)(?:\s*(?:,|and|et|&|\/|\+|و)\s*#?[1-4][1-8](?!\d))*)(\s*\S*)/g, (all, list, after) => {
      if (/^\s*(teeth|units?|crowns?|implants?|zircon|dents|unit|couronn|نقاط)/.test(after)) return all;
      const ns = (list.match(/[1-4][1-8](?!\d)/g) || []).map(Number).filter(isFDI);
      if (!ns.length) return all;
      SITE.push(ns);
      return ` §${SITE.length - 1}§ ` + after;
    });

    // global flags
    if (has(s, "healed|existing implants|implants? (?:already )?(?:in place|placed|integrated|healed)|on (?:my |his |her |the )?(?:old |existing |healed )?implants|cicatris\\w*|implants? (?:existants?|d[ée]j[aà] pos[ée]s)|زرعات (?:موجودة|ملتئمة|قديمة)|ملتئم\\S*"))
      req.healed = true;
    if (has(s, "(?:surgery|surgical|stage\\s*1|first stage|implants?|chirurgie|implantation)\\s+only|only (?:the )?(?:surgery|surgical stage|implants)|seulement (?:la chirurgie|les implants)|الجراحة فقط|زرعات فقط|الزرعات فقط"))
      req.stageOnly = true;
    if (has(s, "no temporar\\w*|without temporar\\w*|sans provisoire\\w*|بدون (?:أسنان )?مؤقت\\S*")) req.tempOff = true;

    // brand
    const brands = { venus: "impl_venus", medigma: "impl_medigma", bego: "impl_bego", straumann: "impl_straumann", "فينوس": "impl_venus", "ميديجما": "impl_medigma", "بيغو": "impl_bego", "شتراومان": "impl_straumann" };
    for (const [w, key] of Object.entries(brands)) if (s.includes(w)) { req.brand = key; s = s.split(w).join(" "); }
    if (req.brand && settings && !implantItems(settings).some((i) => i.key === req.brand)) req.brand = null;

    // ---- clauses ----
    const hard = s.split(/[,;\n]+|\.(?!\d)/);
    const clauses = [];
    const SOFT = /\s(?:and|et|with|avec|plus|then|puis|also|aussi|\+|&)\s|\sو(?=\S)/g;
    for (const h of hard) {
      let start = 0;
      let m;
      SOFT.lastIndex = 0;
      while ((m = SOFT.exec(h))) {
        const left = h.slice(start, m.index);
        if (anyTreat(left) || anyTravel(left)) {
          clauses.push(left);
          start = m.index + m[0].length;
        }
      }
      clauses.push(h.slice(start));
    }

    // travel statuses
    const travelClauses = [];
    for (const c of clauses) {
      if (anyTreat(c) && !has(c, TRAVEL_W.hotel + "|" + TRAVEL_W.transfer)) continue;
      let hit = false;
      const status = has(c, STATUS_W.excluded) ? "excluded" : has(c, STATUS_W.included) ? "included" : has(c, STATUS_W.extra) ? "extra" : has(c, STATUS_W.charge) ? "charge" : null;
      const allInc = has(c, "all[\\s-]*inclusive|tout compris|tout inclus|شامل كل|شامل");
      if (allInc) {
        req.opts.travel.hotel = req.opts.travel.transfer = "included";
        hit = true;
      }
      for (const k of ["clinicTransfer", "hotel", "transfer", "breakfast", "translation", "travel"]) {
        if (k === "transfer" && has(c, TRAVEL_W.clinicTransfer)) continue;
        if (!has(c, TRAVEL_W[k])) continue;
        hit = true;
        const st = status || "charge";
        if (k === "travel") req.opts.travel.hotel = req.opts.travel.transfer = st;
        else req.opts.travel[k] = st;
      }
      if (hit) travelClauses.push(c);
    }

    // merge clauses without a treatment word into the previous one
    const tc = [];
    for (const c of clauses) {
      if (travelClauses.includes(c)) continue;
      if (anyTreat(c) || !tc.length) tc.push(c);
      else tc[tc.length - 1] += " " + c;
    }
    if (tc.length > 1 && !anyTreat(tc[0])) tc[1] = tc[0] + " " + tc[1], tc.shift();

    for (const c of tc) clause(c, req, SITE);

    if (req.healed && req.implants.length) {
      req.implants = [];
      req.notes.push({ key: "note.healedNoImplants" });
    }
    return req;
  }

  function anyTreat(c) {
    return Object.values(KEY).some((re) => has(c, re));
  }
  function anyTravel(c) {
    return Object.values(TRAVEL_W).some((re) => has(c, re));
  }

  function jawWords(c) {
    if (has(c, W.both)) return ["upper", "lower"];
    const j = [];
    if (has(c, `(?:^|[^a-z])(?:${W.upper})`)) j.push("upper");
    if (has(c, `(?:^|[^a-z])(?:${W.lower})`)) j.push("lower");
    return j;
  }

  // counts in a clause: per jaw ("3 upper + 2 lower") and a total ("28 zirconium")
  function counts(c) {
    const per = { upper: null, lower: null };
    let rest = c;
    for (const j of JAWS) {
      rest = take(rest, rx(`(?<![§\\d])(\\d+)\\s*(?:x\\s*)?(?:in the |on the |en |au |du |de la |في )?(?:jaw |arch )?(?:${W[j]})`, "g"), (_, n) => {
        per[j] = (per[j] || 0) + +n;
      });
      rest = take(rest, rx(`(?:${W[j]})\\s*(?:jaw|arch|m[aâ]choire)?\\s*[:=x]?\\s*(?<![§\\d])(\\d+)(?![\\d§])`, "g"), (_, n) => {
        per[j] = (per[j] || 0) + +n;
      });
    }
    const tm = rest.match(/(?<![§\d.])(\d+)(?![\d§.])/);
    const sites = [];
    for (const m of c.matchAll(/§(\d+)§/g)) sites.push(+m[1]);
    return { per, total: tm ? +tm[1] : null, siteIdx: sites };
  }

  function clause(c, req, SITE) {
    const kinds = Object.keys(KEY).filter((k) => has(c, KEY[k]));
    if (!kinds.length) return;
    const sites = () => sortT([...new Set(counts(c).siteIdx.flatMap((i) => SITE[i] || []))]);
    const jaws = jawWords(c);

    // All-on-4 / All-on-6
    const ao = c.match(rx(KEY.ao, "i"));
    if (ao) {
      const n = +(ao[1] || ao[2]);
      const j = jaws.length ? jaws : ["upper", "lower"]; // no jaw named means both
      if (req.ao && req.ao.n !== n) req.questions.push({ key: "ask.aoMix", blocking: true });
      req.ao = { n, jaws: req.ao ? [...new Set([...req.ao.jaws, ...j])] : j, inferredJaw: !jaws.length };
      if (has(c, KEY.temp) && !has(c, NEG)) req.temp = { jaws: j };
      return;
    }
    const k = ["sinus", "graft", "guard", "temp", "extract", "rootcanal", "zirc", "implants"].find((x) => kinds.includes(x));
    const cnt = counts(c.replace(rx(KEY[k], "g"), " "));
    const perSum = (cnt.per.upper || 0) + (cnt.per.lower || 0);
    const st = sites();

    if (k === "sinus") {
      const sides = has(c, "both|bilat\\w*|2 sides|les 2|الجهتين|الجانبين|2 sinus") || cnt.total === 2 ? ["right", "left"] : [];
      if (!sides.length) {
        if (has(c, "right|droit\\w*|يمين|اليمنى|الأيمن")) sides.push("right");
        if (has(c, "left|gauche|يسار|اليسرى|الأيسر")) sides.push("left");
      }
      const type = has(c, "open|ouvert\\w*|lat[ée]ral\\w*|window|fen[eê]tre|مفتوح") ? "open" : has(c, "closed|ferm[ée]\\w*|crestal|internal|interne|summers|osteotome|مغلق") ? "closed" : null;
      if (!type) req.questions.push({ key: "ask.sinusType", blocking: true });
      if (!sides.length) req.questions.push({ key: "ask.sinusSide", blocking: true });
      req.sinus.push({ type, sides });
      if (has(c, KEY.graft)) req.notes.push({ key: "note.sinusGraft" });
      return;
    }
    if (k === "graft") {
      const cc = c.match(/(\d+(?:[.,]\d+)?)\s*(?:cc|ml|cm3|cm³|سم)/);
      const vol = cc ? numv(cc[1]) : null;
      if (vol == null) req.questions.push({ key: "ask.graftCc", blocking: false });
      req.graft.push({ cc: vol, sites: st });
      return;
    }
    if (k === "guard") {
      let j = jaws;
      if (!j.length && cnt.total === 2) j = ["upper", "lower"];
      if (!j.length) req.questions.push({ key: "ask.guardJaw", blocking: false });
      req.guard = { jaws: j };
      return;
    }
    if (k === "temp") {
      if (has(c, NEG)) { req.tempOff = true; return; }
      req.temp = { jaws };
      return;
    }
    if (k === "extract" || k === "rootcanal") {
      const n = cnt.total != null ? cnt.total : perSum || st.length || null;
      if (n == null) req.questions.push({ key: "ask.count", vars: { what: k }, blocking: true });
      if (st.length && n != null && st.length !== n) req.questions.push({ key: "ask.sitesMismatch", vars: { what: k, n, s: st.length }, blocking: true });
      req[k].push({ count: n, sites: st });
      return;
    }

    // zirconium crowns / implants: per-jaw entries
    if (k === "implants" && req.healed) return;
    const isZ = k === "zirc";
    const full = isZ && has(c, FULL);
    const list = isZ ? req.zirc : req.implants;
    const brand = k === "implants" ? req.brand : null;
    const push = (jaw, count, s, isFull) => list.push({ jaw, count, sites: s || [], full: !!isFull, brand });
    const bySite = (j) => st.filter((n) => jawOf(n) === j);

    if (cnt.per.upper != null || cnt.per.lower != null) {
      if (cnt.total != null && cnt.total !== perSum)
        req.questions.push({ key: "ask.countConflict", vars: { what: k, total: cnt.total, up: cnt.per.upper || 0, lo: cnt.per.lower || 0 }, blocking: true });
      for (const j of JAWS) if (cnt.per[j] != null) push(j, cnt.per[j], bySite(j), isZ && cnt.per[j] === 14 && !bySite(j).length);
    } else if (cnt.total != null) {
      const n = cnt.total;
      if (jaws.length === 1) push(jaws[0], n, bySite(jaws[0]), isZ && n === 14 && !st.length);
      else if (isZ && n === 28 && !st.length) JAWS.forEach((j) => push(j, 14, [], true));
      else if (jaws.length === 2 && n % 2 === 0 && n === 28) JAWS.forEach((j) => push(j, 14, [], isZ));
      else if (st.length) JAWS.forEach((j) => bySite(j).length && push(j, bySite(j).length, bySite(j)));
      else push(null, n, [], false);
      if (st.length && st.length !== n) req.questions.push({ key: "ask.sitesMismatch", vars: { what: k, n, s: st.length }, blocking: true });
    } else if (full) {
      (jaws.length ? jaws : JAWS).forEach((j) => push(j, 14, [], true));
    } else if (st.length) {
      JAWS.forEach((j) => bySite(j).length && push(j, bySite(j).length, bySite(j)));
    } else if (isZ && req.ao) {
      req.notes.push({ key: "note.aoZirc" });
    } else {
      req.zircLater = isZ ? true : req.zircLater;
      req.questions.push({ key: "ask.count", vars: { what: k }, blocking: true, pendingZirc: isZ });
      if (isZ) req.zircPending = true;
    }
    if (k === "implants" && st.length) {
      // sites check per jaw
      for (const e of list) if (e.sites.length && e.count !== e.sites.length) req.questions.push({ key: "ask.sitesMismatch", vars: { what: k, n: e.count, s: e.sites.length }, blocking: true });
    }
  }

  function emptyRequest() {
    return {
      text: "",
      ao: null, // {n, jaws}
      zirc: [], // {jaw, count, sites, full}
      implants: [], // {jaw, count, sites, brand}
      extract: [], rootcanal: [], // {count, sites}
      graft: [], // {cc, sites}
      sinus: [], // {type, sides}
      guard: null, // {jaws}
      temp: null, // {jaws}
      tempOff: false,
      healed: false,
      stageOnly: false,
      brand: null,
      opts: { prices: {}, travel: {} },
      questions: [],
      notes: [],
      source: "text",
    };
  }

  // =====================================================================================
  //  BUILDER: request → lines
  // =====================================================================================
  function build(req, settings) {
    const out = { lines: [], questions: [...req.questions], notes: [...req.notes], touched: new Set(), visits: 1, fullZircOnly: false };
    const P = req.opts.prices || {};
    const src = req.source || "text";
    const priceFor = (item, pk) => {
      if (pk && P[pk] != null) return { price: P[pk], priceSrc: "request" };
      const p = priceOf(item.price);
      if (p == null) out.questions.push({ key: "ask.missingPrice", vars: { name: item.name.en }, blocking: false });
      return { price: p, priceSrc: "list" };
    };
    const mk = (item, o, pk) => {
      const pr = priceFor(item, pk);
      const l = {
        id: uid(),
        itemId: item.id,
        key: item.key,
        names: clone(o.names || item.name),
        info: clone(o.info || item.info || {}),
        note: item.note ? clone(item.note) : null,
        unit: item.unit,
        vis: item.vis,
        sub: item.sub || "",
        group: o.group,
        role: o.role,
        jaw: o.jaw || null,
        visit: o.visit || 1,
        stage: o.stage || 1,
        teeth: sortT(o.teeth || []),
        jaws: o.jaws || (o.jaw ? [o.jaw] : []),
        sides: o.sides || [],
        allon: o.allon || 0,
        bridge: o.bridge || 0,
        units: o.units != null ? o.units : null,
        qty: o.qty != null ? o.qty : null,
        pending: !!o.pending,
        brand: o.brand || null,
        price: pr.price,
        priceSrc: pr.priceSrc,
        billing: "charge",
        source: src,
        edited: {},
      };
      out.lines.push(l);
      return l;
    };
    const item = (key) => {
      const it = itemBy(settings, key);
      if (!it) out.questions.push({ key: "ask.noItem", vars: { name: key }, blocking: true });
      return it;
    };

    const healed = !!req.healed;
    const implantJaws = new Set();
    const hasSurgery = (!!req.ao && !healed) || req.implants.length > 0;
    const finalVisit = healed ? 1 : req.stageOnly ? null : hasSurgery ? 2 : 1;
    const brandIt = (key) => {
      const b = brandItem(settings, key || req.brand);
      if (!b) out.questions.push({ key: "ask.noItem", vars: { name: "implant" }, blocking: true });
      else if (!key && !req.brand) out.notes.push({ key: "note.brandInferred", vars: { name: b.name.en } });
      return b;
    };

    // All-on-N
    if (req.ao) {
      out.touched.add("ao");
      const n = req.ao.n;
      const imp = healed ? null : brandIt(req.ao.brand);
      const z = item("zirc");
      if (req.ao.inferredJaw) out.notes.push({ key: "note.aoBoth" });
      for (const j of req.ao.jaws) {
        if (imp) {
          implantJaws.add(j);
          mk(imp, { group: "ao", role: "implants", jaw: j, visit: 1, stage: 1, teeth: ALLON[n][j], units: n, qty: n, allon: n, brand: imp.key }, "implant");
        }
        if (finalVisit && z) {
          const teeth = n === 6 ? ARCH14[j] : FULL12[j];
          mk(z, { group: "ao", role: "bridge", jaw: j, visit: finalVisit, stage: 2, teeth, units: teeth.length, qty: teeth.length, bridge: n, names: tri("line.bridge", { n }), info: tri("exp.bridge", { n }) }, "zirc");
        }
      }
    }

    // implants
    if (req.implants.length) {
      out.touched.add("implants");
      const byJaw = {};
      for (const e of req.implants) {
        const k = e.jaw || "-";
        if (byJaw[k]) { byJaw[k].count += e.count || 0; byJaw[k].sites.push(...e.sites); }
        else byJaw[k] = { ...e, sites: [...e.sites] };
      }
      for (const e of Object.values(byJaw)) {
        const b = brandIt(e.brand);
        if (!b) continue;
        if (e.jaw) implantJaws.add(e.jaw);
        const pend = !e.sites.length;
        mk(b, { group: "implants", role: "implants", jaw: e.jaw, visit: 1, stage: 1, teeth: e.sites, units: e.count, qty: e.count, pending: pend, brand: b.key }, "implant");
      }
    }

    // zirconium crowns
    if (req.zirc.length) {
      out.touched.add("zirc");
      const z = item("zirc");
      const onImpl = hasSurgery || healed;
      const visit = finalVisit || 1;
      if (req.stageOnly && hasSurgery) out.notes.push({ key: "note.stageOnlyZirc" });
      else if (z) {
        const byJaw = {};
        for (const e of req.zirc) {
          const k = e.jaw || "-";
          if (byJaw[k]) { byJaw[k].count += e.count || 0; byJaw[k].sites.push(...e.sites); byJaw[k].full = false; }
          else byJaw[k] = { ...e, sites: [...e.sites] };
        }
        for (const e of Object.values(byJaw)) {
          if (req.ao && e.jaw && req.ao.jaws.includes(e.jaw)) {
            out.questions.push({ key: "ask.aoPlusZirc", vars: { n: req.ao.n }, blocking: true });
            continue;
          }
          const teeth = e.sites.length ? e.sites : e.full && e.jaw ? ARCH14[e.jaw] : [];
          mk(z, { group: "zirc", role: onImpl ? "restoration" : "crowns", jaw: e.jaw, visit, stage: onImpl ? 2 : 1, teeth, units: e.count, qty: e.count, pending: !teeth.length }, "zirc");
        }
        const tot = req.zirc.reduce((a, e) => a + (e.count || 0), 0);
        out.fullZircOnly = !hasSurgery && !healed && req.zirc.every((e) => e.full) && tot >= 14;
      }
    }

    // other procedures, visit 1
    const simple = (group, key, entries, pk) => {
      if (!entries.length) return;
      out.touched.add(group);
      const it = item(key);
      if (!it) return;
      const all = entries.reduce((a, e) => ({ count: a.count + (e.count || 0), sites: [...a.sites, ...e.sites] }), { count: 0, sites: [] });
      const unknown = entries.some((e) => e.count == null);
      mk(it, { group, role: group, visit: 1, stage: 1, teeth: all.sites, units: unknown ? null : all.count, qty: unknown ? null : all.count, pending: !all.sites.length }, pk);
    };
    simple("extract", "extract", req.extract, "extract");
    simple("rootcanal", "rootcanal", req.rootcanal, "rootcanal");

    if (req.graft.length) {
      out.touched.add("graft");
      const it = item("graft");
      if (it) {
        const cc = req.graft.some((g) => g.cc == null) ? null : req.graft.reduce((a, g) => a + g.cc, 0);
        mk(it, { group: "graft", role: "graft", visit: 1, stage: 1, teeth: req.graft.flatMap((g) => g.sites), units: cc, qty: cc, pending: false }, "graft");
      }
    }
    if (req.sinus.length) {
      out.touched.add("sinus");
      for (const type of ["open", "closed"]) {
        const sides = [...new Set(req.sinus.filter((x) => x.type === type).flatMap((x) => x.sides))];
        if (!req.sinus.some((x) => x.type === type)) continue;
        const it = item("sinus_" + type);
        if (it) mk(it, { group: "sinus", role: "sinus-" + type, visit: 1, stage: 1, sides, units: sides.length || null, qty: sides.length || null, pending: !sides.length });
      }
    }
    if (req.temp && !req.tempOff) {
      out.touched.add("temp");
      const it = item("temp");
      let jaws = req.temp.jaws && req.temp.jaws.length ? req.temp.jaws : req.ao ? req.ao.jaws : [...implantJaws];
      if (!jaws.length) out.questions.push({ key: "ask.tempJaw", blocking: false });
      if (it) for (const j of jaws.length ? jaws : [null]) mk(it, { group: "temp", role: "temp", jaw: j, visit: 1, stage: 1, jaws: j ? [j] : [], units: 1, qty: 1, pending: !j });
    } else if (req.tempOff) out.touched.add("temp");

    const visits = out.lines.some((l) => l.visit === 2) ? 2 : 1;
    if (req.guard) {
      out.touched.add("guard");
      const it = item("guard");
      const jaws = req.guard.jaws;
      if (it) for (const j of jaws.length ? jaws : [null]) mk(it, { group: "guard", role: "guard", jaw: j, jaws: j ? [j] : [], visit: visits, stage: 2, units: 1, qty: 1, pending: !j });
    }

    out.visits = out.lines.some((l) => l.visit === 2) ? 2 : 1;
    if (req.opts.visits && req.opts.visits !== out.visits && out.lines.length)
      out.questions.push({ key: "ask.visitsConflict", vars: { said: req.opts.visits, plan: out.visits }, blocking: false });
    if (!out.lines.length && !req.tempOff && !Object.keys(req.opts.travel).length && !req.opts.pricing && !req.opts.stay)
      out.questions.push({ key: "ask.nothing", blocking: true });
    // de-duplicate questions
    const seen = new Set();
    out.questions = out.questions.filter((q) => {
      const k = q.key + JSON.stringify(q.vars || {});
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return out;
  }

  // =====================================================================================
  //  APPLY: merge the built plan into the quote without duplicating charges
  // =====================================================================================
  const lineKey = (l) => `${l.group}|${l.visit}|${l.jaw || "-"}|${l.role}`;
  const GENERATED = ["template", "text"];

  function apply(q, req, built, settings) {
    const touched = built.touched;
    const old = q.lines.filter((l) => GENERATED.includes(l.source) && touched.has(l.group));
    const oldBy = new Map(old.map((l) => [lineKey(l), l]));
    const fresh = built.lines.map((l) => {
      const o = oldBy.get(lineKey(l));
      if (!o) return l;
      l.id = o.id;
      if (o.edited && o.edited.price && l.priceSrc !== "request") { l.price = o.price; l.edited.price = true; }
      if (o.edited && o.edited.teeth && o.teeth.length === l.teeth.length) { l.teeth = o.teeth; l.edited.teeth = true; }
      if (o.edited && o.edited.billing) { l.billing = o.billing; l.edited.billing = true; }
      return l;
    });
    q.lines = q.lines.filter((l) => !old.includes(l)).concat(fresh);

    const o = req.opts;
    if (o.patient && o.patient.name) q.patient.name = o.patient.name;
    if (o.expected) q.patient.expected = o.expected;
    if (o.lang) q.lang = o.lang;
    if (o.discount) { q.discount = o.discount.value; q.discountType = o.discount.type; }
    if (o.pricing) q.pricing = Object.assign({ mode: "itemized", perVisit: [null, null], total: null, split: [null, null] }, q.pricing || {}, clone(o.pricing));
    // explicit prices also update the travel snapshot
    q.travelPrices = q.travelPrices || travelSnapshot(settings);
    if (o.prices.hotel != null) q.travelPrices.hotel = o.prices.hotel;
    if (o.prices.transfer != null) q.travelPrices.transfer = o.prices.transfer;
    if (o.currency && o.currency !== q.currency) {
      if (o.currency === settings.currency) q.currency = o.currency;
      else built.questions.push({ key: "ask.currency", vars: { cur: o.currency, list: settings.currency }, blocking: false });
    }
    normalizeVisits(q, settings, { fullZircOnly: built.fullZircOnly, stay: o.stay, healing: o.healing, travel: o.travel, generated: true });
    return q;
  }

  function travelSnapshot(settings) {
    const o = {};
    for (const k of TRAVEL) {
      const it = itemBy(settings, TRAVEL_ITEM[k]);
      o[k] = it ? priceOf(it.price) : null;
    }
    return o;
  }

  // Keeps visits, trips and stay in step with the lines. Explicit stay wins over defaults.
  function normalizeVisits(q, settings, ctx = {}) {
    const two = q.lines.some((l) => +l.visit === 2) || (ctx.keepTwo && q.twoVisits);
    q.twoVisits = !!two;
    if (!q.trips) return q; // legacy quote: travel lines managed by hand
    const defs = Object.assign({ hotel: "charge", transfer: "charge" }, settings.travelDefaults || {});
    const n = two ? 2 : 1;
    while (q.trips.length < n) q.trips.push(newTrip(null, null, defs));
    q.trips.length = n;
    if (ctx.generated) {
      if (n === 2) {
        if (q.trips[0].auto) Object.assign(q.trips[0], { days: 4, nights: 3 });
        if (q.trips[1].auto) Object.assign(q.trips[1], { days: 7, nights: 6 });
      } else if (ctx.fullZircOnly && q.trips[0].auto) Object.assign(q.trips[0], { days: 7, nights: 6 });
      if (ctx.stay && ctx.stay.length) {
        ctx.stay.forEach((s, i) => {
          const targets = ctx.stay.length === 1 ? q.trips : [q.trips[i]];
          for (const t of targets) if (t) { if (s.nights != null) t.nights = s.nights; if (s.days != null) t.days = s.days; if (s.nights != null && s.days == null) t.days = s.nights + 1; t.auto = false; }
        });
      }
      if (ctx.travel) for (const [k, v] of Object.entries(ctx.travel)) for (const t of q.trips) t[k] = v;
    }
    if (ctx.healing) q.healing = ctx.healing;
    q.healing = q.healing || { min: 3, max: 6 };
    return q;
  }

  // Lines for the stay of each trip (hotel nights, transfers, ...). Not stored: always follow the trips.
  function travelLines(q, settings) {
    if (!q.trips || !q.lines.length) return []; // no stay costs before there is a treatment
    const snap = q.travelPrices || travelSnapshot(settings);
    const out = [];
    q.trips.forEach((t, i) => {
      for (const k of TRAVEL) {
        const st = t[k];
        if (!st || st === "unset" || st === "excluded") continue;
        const it = itemBy(settings, TRAVEL_ITEM[k]);
        const qty = k === "hotel" ? (t.nights == null ? null : t.nights) : 1;
        out.push({
          id: `trip${i + 1}-${k}`,
          key: TRAVEL_ITEM[k],
          itemId: it ? it.id : null,
          names: it ? clone(it.name) : tri("travel." + k),
          info: it ? clone(it.info || {}) : {},
          unit: k === "hotel" ? "night" : "trip",
          vis: "none",
          group: "travel",
          role: k,
          visit: i + 1,
          stage: 0,
          teeth: [], jaws: [], sides: [], allon: 0, bridge: 0,
          units: qty,
          qty,
          pending: qty == null,
          price: snap[k] != null ? snap[k] : null,
          billing: st,
          source: "trip",
          travel: true,
        });
      }
    });
    return out;
  }

  function exclusions(q) {
    const out = [];
    if (!q.trips) return out;
    q.trips.forEach((t, i) => TRAVEL.forEach((k) => t[k] === "excluded" && out.push({ visit: i + 1, role: k })));
    return out;
  }

  // =====================================================================================
  //  PRICING (integer cents)
  // =====================================================================================
  const cents = (x) => Math.round(+x * 100);
  function lineCents(l) {
    if (l.billing === "included" || l.billing === "excluded") return 0;
    if (l.price == null || l.qty == null) return 0;
    return Math.round(+l.price * 100 * +l.qty);
  }
  const missing = (l) => (l.billing === "charge" || l.billing === "extra") && (l.price == null || l.qty == null);

  function totals(q, settings) {
    const lines = q.lines.concat(travelLines(q, settings));
    const nV = q.twoVisits ? 2 : 1;
    const vOf = (l) => (nV === 2 && +l.visit === 2 ? 2 : 1);
    const P = Object.assign({ mode: "itemized", perVisit: [null, null], total: null, split: [null, null] }, q.pricing || {});
    const V = [];
    for (let v = 1; v <= nV; v++) {
      const ls = lines.filter((l) => vOf(l) === v);
      V.push({
        n: v,
        lines: ls,
        charged: ls.filter((l) => l.billing === "charge").reduce((a, l) => a + lineCents(l), 0),
        extras: ls.filter((l) => l.billing === "extra").reduce((a, l) => a + lineCents(l), 0),
        missing: ls.filter((l) => (P.mode === "itemized" ? missing(l) : l.billing === "extra" && missing(l))),
      });
    }
    const r = { mode: P.mode, visits: V, subtotal: 0, discount: 0, total: 0, pendingSplit: false, pendingFixed: false, missing: V.flatMap((v) => v.missing) };
    if (P.mode === "itemized") {
      const sub = V.reduce((a, v) => a + v.charged + v.extras, 0);
      let d = +q.discount || 0;
      let D = q.discountType === "pct" ? Math.round((sub * Math.min(d, 100)) / 100) : Math.min(cents(d), sub);
      D = Math.max(0, D);
      // share the discount over the visits; the rounding remainder goes to the last visit
      let left = D;
      V.forEach((v, i) => {
        const base = v.charged + v.extras;
        const share = i === V.length - 1 ? left : sub ? Math.floor((D * base) / sub) : 0;
        left -= share;
        v.subtotal = base;
        v.discount = share;
        v.total = base - share;
      });
      r.subtotal = sub;
      r.discount = D;
      r.total = sub - D;
    } else if (P.mode === "fixedVisit") {
      V.forEach((v, i) => {
        const f = P.perVisit[i];
        v.fixed = f == null ? null : cents(f);
        if (f == null) r.pendingFixed = true;
        v.subtotal = (v.fixed || 0) + v.extras;
        v.discount = 0;
        v.total = v.subtotal;
      });
      r.subtotal = r.total = V.reduce((a, v) => a + v.total, 0);
    } else {
      const f = P.total == null ? null : cents(P.total);
      if (f == null) r.pendingFixed = true;
      const ex = V.reduce((a, v) => a + v.extras, 0);
      r.subtotal = r.total = (f || 0) + ex;
      const split = V.length === 1 ? [P.total] : P.split || [null, null];
      const ok = V.every((_, i) => split[i] != null);
      if (V.length === 1) { V[0].total = r.total; V[0].subtotal = r.total; }
      else if (ok) {
        V.forEach((v, i) => { v.total = cents(split[i]) + v.extras; v.subtotal = v.total; });
        if (V.reduce((a, v) => a + v.total, 0) !== r.total) r.splitMismatch = true;
      } else {
        r.pendingSplit = true;
        V.forEach((v) => { v.total = null; v.subtotal = null; });
      }
      V.forEach((v) => (v.discount = 0));
    }
    return r;
  }

  // =====================================================================================
  //  migration of saved quotes (never reprices or converts lines)
  // =====================================================================================
  function migrateLine(l) {
    const out = Object.assign({ teeth: [], jaws: [], sides: [], info: {}, allon: 0, bridge: 0, edited: {} }, l);
    out.names = l.names || { en: l.name || "" };
    if (!out.source) out.source = "legacy";
    if (!out.billing) out.billing = "charge";
    if (!out.group) out.group = out.allon ? "ao" : out.key || "manual";
    if (!out.role) out.role = out.allon ? "implants" : out.key || "item";
    if (out.jaw === undefined) out.jaw = out.jaws && out.jaws.length === 1 ? out.jaws[0] : out.teeth.length && out.teeth.every((n) => jawOf(n) === jawOf(out.teeth[0])) ? jawOf(out.teeth[0]) : null;
    if (!out.stage) out.stage = +out.visit === 2 ? 2 : 1;
    if (out.units === undefined) out.units = out.qty;
    if (out.price === "" || out.price === undefined) out.price = null;
    return out;
  }

  const api = {
    UPPER, LOWER, ARCH14, FULL12, ALLON, JAWS, TRAVEL, TRAVEL_ITEM, jawOf, isFDI, sortT,
    parse, build, apply, emptyRequest, normalizeVisits, travelLines, travelSnapshot, exclusions, totals, lineCents, missing, migrateLine, newTrip, lineKey, brandItem, priceOf,
  };
  root.Plan = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

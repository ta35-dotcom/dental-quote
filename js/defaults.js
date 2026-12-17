// Default settings and price list (Nodens Care, Istanbul). Prices in EUR.
// Edit them in the app ("Price list & settings", saved on the device), or here so every
// new device starts with them.
//
// unit:  tooth = per tooth (quantity = teeth chosen)      cc    = per 1 cc, placed at the chosen teeth
//        jaw   = per jaw (upper / lower)                  side  = per sinus side (right / left)
//        night = per night                                once  = one total price
//        trip  = per trip (visit)
// price: a number, or null when the clinic has not set it yet (the app then flags it, never charges 0).
// visit: which visit it is done and paid in when the plan has 2 visits.
// vis:   what the 3D view shows: implant, crown, temp, nightguard, graft, sinus, extract, rootcanal, none.

(function () {
  const tri = window.tri;
  const join = (a, b) => {
    const o = {};
    for (const l of window.LANGS) o[l] = a[l] + " " + b[l];
    return o;
  };
  const implant = (key, en, fr, ar, made, price) => ({
    key, cat: "implants", unit: "tooth", visit: 1, vis: "implant", price,
    name: { en, fr, ar },
    note: tri(made), // where it is made, used in All-on explanations
    info: join(tri("exp.implant"), tri(made)),
  });

  window.DEFAULT_SETTINGS = {
    version: 4,
    defaultBrand: "impl_medigma", // used when a request names no implant brand (shown as inferred)
    // what each trip includes by default: charge | included | extra | excluded | unset
    travelDefaults: { hotel: "charge", transfer: "charge", breakfast: "unset", clinicTransfer: "unset", translation: "unset" },
    clinic: { name: "Nodens Care Medical Clinic", phone: "", email: "", web: "", address: "Istanbul, Türkiye" },
    currency: "EUR",
    items: [
      implant("impl_venus", "Venus implant (Turkey)", "Implant Venus (Turquie)", "زرعة فينوس (تركيا)", "made.tr", 210),
      implant("impl_medigma", "Medigma implant (Germany)", "Implant Medigma (Allemagne)", "زرعة ميديجما (ألمانيا)", "made.de", 250),
      implant("impl_bego", "Bego implant (Germany)", "Implant Bego (Allemagne)", "زرعة بيغو (ألمانيا)", "made.de", 350),
      implant("impl_straumann", "Straumann implant (Switzerland)", "Implant Straumann (Suisse)", "زرعة شتراومان (سويسرا)", "made.ch", 600),

      { key: "graft", cat: "bone", unit: "cc", visit: 1, vis: "graft", price: 120,
        name: { en: "Bone graft (1 cc)", fr: "Greffe osseuse (1 cc)", ar: "تطعيم عظمي (1 سم³)" }, info: tri("exp.graft") },
      { key: "sinus_closed", cat: "bone", unit: "side", visit: 1, vis: "sinus", sub: "closed", price: 150,
        name: { en: "Sinus lift — closed", fr: "Sinus lift — fermé", ar: "رفع الجيب الفكي — مغلق" }, info: tri("exp.sinusClosed") },
      { key: "sinus_open", cat: "bone", unit: "side", visit: 1, vis: "sinus", sub: "open", price: 200,
        name: { en: "Sinus lift — open", fr: "Sinus lift — ouvert", ar: "رفع الجيب الفكي — مفتوح" }, info: tri("exp.sinusOpen") },

      { key: "zirc", cat: "teeth", unit: "tooth", visit: 1, vis: "crown", price: 100,
        name: { en: "Zirconium crown", fr: "Couronne en zircone", ar: "تاج زيركون" }, info: tri("exp.zirc") },
      { key: "temp", cat: "teeth", unit: "jaw", visit: 1, vis: "temp", price: 150,
        name: { en: "Temporary teeth (per jaw)", fr: "Dents provisoires (par mâchoire)", ar: "أسنان مؤقتة (لكل فك)" }, info: tri("exp.temp") },
      { key: "guard", cat: "teeth", unit: "jaw", visit: 2, vis: "nightguard", price: 50,
        name: { en: "Night guard (per jaw)", fr: "Gouttière de nuit (par mâchoire)", ar: "واقي ليلي (لكل فك)" }, info: tri("exp.guard") },

      { key: "extract", cat: "care", unit: "tooth", visit: 1, vis: "extract", price: 60,
        name: { en: "Complicated tooth extraction", fr: "Extraction compliquée", ar: "خلع سن معقّد (جراحي)" }, info: tri("exp.extract") },
      { key: "rootcanal", cat: "care", unit: "tooth", visit: 1, vis: "rootcanal", price: 50,
        name: { en: "Root canal", fr: "Traitement de canal", ar: "علاج العصب" }, info: tri("exp.rootcanal") },

      { key: "hotel", cat: "travel", unit: "night", visit: 1, vis: "none", price: 70,
        name: { en: "Hotel (per night)", fr: "Hôtel (par nuit)", ar: "فندق (لكل ليلة)" }, info: tri("exp.hotel") },
      { key: "transfer", cat: "travel", unit: "trip", visit: 1, vis: "none", price: 150,
        name: { en: "Airport transfer (pick-up & drop-off)", fr: "Transfert aéroport (arrivée & départ)", ar: "التوصيل من وإلى المطار (استقبال وتوديع)" }, info: tri("exp.transfer") },
      { key: "breakfast", cat: "travel", unit: "trip", visit: 1, vis: "none", price: null,
        name: { en: "Breakfast at the hotel", fr: "Petit-déjeuner à l'hôtel", ar: "الإفطار في الفندق" }, info: tri("exp.breakfast") },
      { key: "clinic_transfer", cat: "travel", unit: "trip", visit: 1, vis: "none", price: null,
        name: { en: "Hotel ↔ clinic transfers", fr: "Navettes hôtel ↔ clinique", ar: "التوصيل بين الفندق والعيادة" }, info: tri("exp.clinicTransfer") },
      { key: "translation", cat: "travel", unit: "trip", visit: 1, vis: "none", price: null,
        name: { en: "Translator at the clinic", fr: "Traducteur à la clinique", ar: "مترجم في العيادة" }, info: tri("exp.translation") },
    ],
  };

  window.CATS = ["implants", "bone", "teeth", "care", "travel", "other"];
  window.UNITS = ["tooth", "cc", "jaw", "side", "night", "trip", "once"];

  // 3D types and their colours (legend, chart dots, 3D tooth labels)
  window.VIS_COLORS = {
    implant: "#6f7f8c",
    allon: "#0f5a47",
    crown: "#d9a92c",
    temp: "#9a8f7a",
    nightguard: "#1fb0c9",
    graft: "#b8733a",
    sinus: "#3b7dd8",
    extract: "#e53935",
    rootcanal: "#9c1c1c",
  };
  window.VIS_KEYS = ["none", "implant", "crown", "temp", "nightguard", "graft", "sinus", "extract", "rootcanal"];
})();

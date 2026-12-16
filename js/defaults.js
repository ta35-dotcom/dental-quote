// Default settings and price list.
// These are SAMPLE prices — edit them in the "Price list & settings" tab
// (saved in the browser), or change them here so every new install starts with your prices.
//
// visit: which visit the treatment is normally done (and paid) in, when a plan has 2 visits.
// vis:   what the 3D view shows for it — implant, crown, veneer, temp, extract, graft, sinus,
//        rootcanal, filling, whitening, allon4, allon6, none.

window.DEFAULT_SETTINGS = {
  version: 2,
  clinic: {
    name: "Nodens Care Medical Clinic",
    phone: "",
    email: "",
    web: "",
    address: "Istanbul, Türkiye",
  },
  currency: "EUR",
  validDays: 30,
  visit1Label: "Visit 1 — Surgery",
  visit2Label: "Visit 2 — Final teeth (3–6 months later)",
  terms:
    "This is an estimate based on the information and images provided. The final treatment plan and price are confirmed after clinical examination and 3D CT scan at our clinic in Istanbul. The 3D images are an illustration of the planned treatment, not a scan of your mouth. When treatment is done in two visits, each visit is paid at that visit.",
  items: [
    // Implants
    { cat: "Implants", name: "Implant — Premium (Swiss/German)", price: 750, perTooth: true, visit: 1, vis: "implant" },
    { cat: "Implants", name: "Implant — Standard (Korean)", price: 450, perTooth: true, visit: 1, vis: "implant" },
    { cat: "Implants", name: "Abutment (titanium)", price: 0, perTooth: true, visit: 2, vis: "none" },
    { cat: "Implants", name: "Multi-unit abutment", price: 150, perTooth: true, visit: 1, vis: "none" },
    { cat: "Implants", name: "All-on-4 (one arch, fixed hybrid)", price: 4500, perTooth: false, visit: 1, vis: "allon4" },
    { cat: "Implants", name: "All-on-6 (one arch, fixed hybrid)", price: 6000, perTooth: false, visit: 1, vis: "allon6" },

    // Bone & sinus
    { cat: "Bone & sinus", name: "Bone graft", price: 250, perTooth: true, visit: 1, vis: "graft" },
    { cat: "Bone & sinus", name: "Membrane", price: 150, perTooth: false, visit: 1, vis: "none" },
    { cat: "Bone & sinus", name: "Sinus lift — closed", price: 350, perTooth: false, visit: 1, vis: "sinus" },
    { cat: "Bone & sinus", name: "Sinus lift — open", price: 600, perTooth: false, visit: 1, vis: "sinus" },
    { cat: "Bone & sinus", name: "PRF / PRP", price: 100, perTooth: false, visit: 1, vis: "none" },

    // Crowns & veneers
    { cat: "Crowns & veneers", name: "Zirconium crown", price: 200, perTooth: true, visit: 1, vis: "crown" },
    { cat: "Crowns & veneers", name: "Zirconium crown on implant", price: 250, perTooth: true, visit: 2, vis: "crown" },
    { cat: "Crowns & veneers", name: "E-max veneer", price: 250, perTooth: true, visit: 1, vis: "veneer" },
    { cat: "Crowns & veneers", name: "Porcelain (PFM) crown", price: 120, perTooth: true, visit: 1, vis: "crown" },
    { cat: "Crowns & veneers", name: "Temporary crown", price: 30, perTooth: true, visit: 1, vis: "temp" },

    // General
    { cat: "General", name: "Extraction", price: 50, perTooth: true, visit: 1, vis: "extract" },
    { cat: "General", name: "Surgical extraction (wisdom)", price: 120, perTooth: true, visit: 1, vis: "extract" },
    { cat: "General", name: "Root canal", price: 150, perTooth: true, visit: 1, vis: "rootcanal" },
    { cat: "General", name: "Composite filling", price: 60, perTooth: true, visit: 1, vis: "filling" },
    { cat: "General", name: "Teeth whitening", price: 200, perTooth: false, visit: 1, vis: "whitening" },
    { cat: "General", name: "Cleaning", price: 50, perTooth: false, visit: 1, vis: "none" },

    // Package
    { cat: "Package", name: "Consultation + 3D CT scan", price: 0, perTooth: false, visit: 1, vis: "none" },
    { cat: "Package", name: "Hotel (per night)", price: 0, perTooth: false, visit: 1, vis: "none" },
    { cat: "Package", name: "VIP airport & clinic transfers", price: 0, perTooth: false, visit: 1, vis: "none" },
  ],
};

// What each 3D type looks like, for the legend and the price-list dropdown.
window.VIS_TYPES = {
  none: { label: "Nothing (price only)" },
  implant: { label: "Implant", color: "#9aa3ab" },
  crown: { label: "Zirconium / porcelain crown", color: "#d9a92c" },
  veneer: { label: "Veneer", color: "#9c6ade" },
  temp: { label: "Temporary crown", color: "#8d8d8d" },
  extract: { label: "Extraction", color: "#e53935" },
  graft: { label: "Bone graft", color: "#d29a5a" },
  sinus: { label: "Sinus lift", color: "#4aa3df" },
  rootcanal: { label: "Root canal", color: "#c62828" },
  filling: { label: "Filling", color: "#42a5f5" },
  whitening: { label: "Whitening (all teeth)", color: "#f3e9c6" },
  allon4: { label: "All-on-4 (full arch)", color: "#0f5a47" },
  allon6: { label: "All-on-6 (full arch)", color: "#0f5a47" },
};

// Guess the 3D type from a treatment name (for price lists made before "vis" existed).
window.inferVis = function (name) {
  const n = String(name || "").toLowerCase();
  if (/all.?on.?4/.test(n)) return "allon4";
  if (/all.?on.?6/.test(n)) return "allon6";
  if (/sinus/.test(n)) return "sinus";
  if (/graft|bone/.test(n)) return "graft";
  if (/abutment/.test(n)) return "none";
  if (/temporar/.test(n)) return "temp";
  if (/veneer|laminate/.test(n)) return "veneer";
  if (/crown|zircon|e-?max|porcelain|bridge/.test(n)) return "crown";
  if (/implant/.test(n)) return "implant";
  if (/extract/.test(n)) return "extract";
  if (/root canal|endo/.test(n)) return "rootcanal";
  if (/filling|composite/.test(n)) return "filling";
  if (/whiten|bleach/.test(n)) return "whitening";
  return "none";
};

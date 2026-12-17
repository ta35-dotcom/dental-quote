// 3D treatment view: a procedural upper + lower dental arch (FDI numbering) that shows
// implants, zirconium crowns, temporary teeth, bone grafts, sinus lifts (open/closed), night guards,
// extractions, root canals and All-on-4/6 on the chosen jaw.
// Illustrative only — it is not built from a scan of the patient.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const UP = "upper";
const LO = "lower";

// Per position 1..8 (central incisor → third molar), in mm.
const DIM = {
  upper: {
    w: [8.6, 6.6, 7.6, 7.0, 6.6, 10.2, 9.2, 8.6], // mesiodistal width
    d: [7.0, 6.2, 8.0, 9.0, 9.0, 10.8, 10.2, 9.6], // buccolingual depth
    h: [10.5, 9.0, 10.0, 8.2, 7.8, 7.0, 6.6, 6.2], // crown height
    r: [13, 13, 17, 14, 14, 12.5, 12, 11], // root length
  },
  lower: {
    w: [5.4, 5.9, 6.9, 7.0, 7.1, 11.0, 10.4, 10.0],
    d: [6.0, 6.2, 7.6, 7.6, 8.0, 10.2, 9.8, 9.5],
    h: [9.0, 9.2, 10.0, 8.2, 7.8, 7.4, 7.0, 6.6],
    r: [12.5, 13, 16, 14, 14.5, 13, 12, 11],
  },
};
const ARCH_Y = { upper: 12.5, lower: -12.5 }; // gum line height of each arch (mouth slightly open)
const ARCH_Z = { upper: 0, lower: -2.2 };

const kindOf = (p) => (p >= 6 ? "molar" : p >= 4 ? "premolar" : p === 3 ? "canine" : "incisor");

// ---------- materials ----------
const M = {
  natural: new THREE.MeshPhysicalMaterial({ color: 0xeee2c6, roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.35 }),
  whitened: new THREE.MeshPhysicalMaterial({ color: 0xfbf8f0, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
  root: new THREE.MeshStandardMaterial({ color: 0xe2cfa6, roughness: 0.75 }),
  rootGlass: new THREE.MeshStandardMaterial({ color: 0xe2cfa6, roughness: 0.6, transparent: true, opacity: 0.4, depthWrite: false }),
  zirc: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x222222 }),
  veneer: new THREE.MeshPhysicalMaterial({ color: 0xfffbf4, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.08, emissive: 0x1a1a1a }),
  temp: new THREE.MeshStandardMaterial({ color: 0xece5d2, roughness: 0.7 }),
  ti: new THREE.MeshStandardMaterial({ color: 0xc9d0d6, metalness: 1, roughness: 0.26, side: THREE.DoubleSide }),
  tiDark: new THREE.MeshStandardMaterial({ color: 0x9aa3ab, metalness: 1, roughness: 0.35 }),
  ghost: new THREE.MeshBasicMaterial({ color: 0xe53935, transparent: true, opacity: 0.22, depthWrite: false }),
  ghostLine: new THREE.LineBasicMaterial({ color: 0xe53935, transparent: true, opacity: 0.7 }),
  gum: new THREE.MeshPhysicalMaterial({ color: 0xe5959b, roughness: 0.45, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, clearcoat: 0.4 }),
  prosGum: new THREE.MeshPhysicalMaterial({ color: 0xdc6f7b, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
  graft: new THREE.MeshStandardMaterial({ color: 0xd8a465, roughness: 0.85 }),
  sinus: new THREE.MeshPhysicalMaterial({ color: 0x4a9be0, roughness: 0.3, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }),
  canal: new THREE.MeshBasicMaterial({ color: 0xd32f2f }),
  filling: new THREE.MeshStandardMaterial({ color: 0x64b5f6, roughness: 0.3 }),
};
const COLLAR = {
  crown: 0xd9a92c,
  veneer: 0x9c6ade,
  temp: 0x8d8d8d,
  filling: 0x42a5f5,
  rootcanal: 0xc62828,
};
const collarMats = {};
const collarMat = (k) => (collarMats[k] ||= new THREE.MeshStandardMaterial({ color: COLLAR[k], roughness: 0.35, metalness: 0.3 }));

// ---------- arch layout ----------
function archCurve(sx, sz) {
  const half = [[0, 0], [10, -3], [18, -10], [23, -20], [26, -32], [28, -46]];
  const pts = [];
  for (let i = half.length - 1; i > 0; i--) pts.push(new THREE.Vector3(-half[i][0] * sx, 0, half[i][1] * sz));
  for (const h of half) pts.push(new THREE.Vector3(h[0] * sx, 0, h[1] * sz));
  return new THREE.CatmullRomCurve3(pts, false, "centripetal");
}

function layout(arch) {
  const curve = arch === UP ? archCurve(1.13, 1.05) : archCurve(1.04, 1.0);
  const L = curve.getLength();
  const D = DIM[arch];
  const sum = D.w.reduce((a, b) => a + b, 0);
  const k = Math.min(1, ((L / 2) * 0.975) / sum);
  const teeth = {};
  const quads = arch === UP ? [1, 2] : [4, 3];
  const up = new THREE.Vector3(0, 1, 0);
  for (const q of quads) {
    const side = q === 1 || q === 4 ? -1 : 1; // patient's right is the viewer's left (−x)
    let acc = 0;
    for (let p = 1; p <= 8; p++) {
      const w = D.w[p - 1] * k;
      const s = acc + w / 2;
      acc += w;
      const u = 0.5 + (side * s) / L;
      const pos = curve.getPointAt(u);
      const t = curve.getTangentAt(u).normalize();
      const n = new THREE.Vector3().crossVectors(t, up).normalize();
      const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(t, up, n));
      teeth[q * 10 + p] = { n: q * 10 + p, p, q, side, u, pos, quat, w, d: D.d[p - 1], h: D.h[p - 1], r: D.r[p - 1], normal: n };
    }
  }
  return { curve, teeth, L, k };
}
const LAYOUT = { upper: layout(UP), lower: layout(LO) };

// ---------- geometry (built once, cached) ----------
const geoCache = new Map();
function cached(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}

// Crown: a super-ellipsoid shaped per tooth type. Built pointing down from the gum line (y=0 → y=−h).
function crownGeo(w, d, h, kind) {
  return cached(`crown:${w.toFixed(2)}:${d}:${h}:${kind}`, () => {
    const g = new THREE.SphereGeometry(1, 40, 30);
    const pos = g.attributes.position;
    const v = new THREE.Vector3();
    const e = kind === "molar" ? 0.5 : kind === "premolar" ? 0.6 : 0.7;
    const sp = (a) => Math.sign(a) * Math.pow(Math.abs(a), e);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const x = sp(v.x), z = sp(v.z);
      const y = Math.sign(v.y) * Math.pow(Math.abs(v.y), kind === "molar" ? 0.45 : 0.6);
      const tY = (1 - y) / 2; // 0 at gum line, 1 at the biting edge
      const cerv = 0.74 + 0.26 * Math.min(1, tY * 2.4);
      let sx = (w / 2) * cerv;
      let sz = (d / 2) * cerv;
      if (kind === "incisor") sz *= 1 - 0.62 * tY * tY;
      if (kind === "canine") { sz *= 1 - 0.3 * tY * tY; sx *= 1 - 0.5 * Math.pow(tY, 3); }
      let yy = -tY * h;
      if ((kind === "molar" || kind === "premolar") && tY > 0.8) {
        const cusp = Math.cos(x * Math.PI * (kind === "molar" ? 2 : 1)) * Math.cos(z * Math.PI);
        yy += (tY - 0.8) * 5 * 0.55 * (1 - cusp) * 0.5;
      }
      pos.setXYZ(i, x * sx, yy, z * sz);
    }
    g.computeVertexNormals();
    return g;
  });
}

function rootGeo(w, d, len, kind) {
  return cached(`root:${w.toFixed(2)}:${d}:${len}:${kind}`, () => {
    len *= 0.82;
    const g = new THREE.CylinderGeometry(0.95, (Math.min(w, d) / 2) * 0.78, len, 20, 4);
    g.translate(0, len / 2 + 0.2, 0);
    g.scale(1, 1, Math.max(0.8, d / w));
    return g;
  });
}

// Threaded implant body, platform at y=0 going up to y=L (into the bone).
function implantGeo(L = 11.5, r = 2.0) {
  return cached(`impl:${L}:${r}`, () => {
    const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(r * 1.05, 0), new THREE.Vector2(r * 1.05, 0.7)];
    let y = 0.7;
    let out = true;
    while (y < L - 1.2) {
      y += 0.42;
      const taper = y > L - 4.5 ? 1 - ((y - (L - 4.5)) / 4.5) * 0.4 : 1;
      pts.push(new THREE.Vector2((out ? r + 0.38 : r - 0.12) * taper, y));
      out = !out;
    }
    pts.push(new THREE.Vector2(r * 0.5, L));
    pts.push(new THREE.Vector2(0, L));
    const g = new THREE.LatheGeometry(pts, 36);
    g.computeVertexNormals();
    return g;
  });
}

const abutmentGeo = () => cached("abut", () => {
  const g = new THREE.CylinderGeometry(1.25, 1.7, 3.8, 24);
  g.translate(0, -1.6, 0);
  return g;
});
const healingGeo = () => cached("heal", () => {
  const g = new THREE.CylinderGeometry(2.0, 2.1, 1.6, 24);
  g.translate(0, -0.6, 0);
  return g;
});
const particleGeo = () => cached("part", () => new THREE.IcosahedronGeometry(0.55, 0));

// Seeded random so the same plan always looks the same.
function rng(seed) {
  let s = seed * 9301 + 49297;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

function particles(count, seed, place) {
  const mesh = new THREE.InstancedMesh(particleGeo(), M.graft, count);
  const r = rng(seed);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const p = place(r);
    e.set(r() * 6, r() * 6, r() * 6);
    q.setFromEuler(e);
    const k = 0.6 + r() * 0.8;
    s.set(k, k, k);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
  }
  mesh.userData.dispose = true;
  return mesh;
}

function collar(w, d, kind) {
  const ring = new THREE.Mesh(cached("collar", () => new THREE.TorusGeometry(1, 0.09, 10, 48)), collarMat(kind));
  ring.rotation.x = Math.PI / 2;
  ring.scale.set(w * 0.42, d * 0.42, 4);
  ring.position.y = -0.35;
  return ring;
}

// ---------- extra materials ----------
M.guard = new THREE.MeshPhysicalMaterial({ color: 0xbfeaf6, roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide });
M.window = new THREE.LineBasicMaterial({ color: 0x1f5fb8 });
M.windowFill = new THREE.MeshBasicMaterial({ color: 0x3b7dd8, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide });

const COLORS = () => window.VIS_COLORS || {};
const tr = (key, lang) => (window.t ? window.t(key, lang) : key);
const tx = (obj, lang) => (window.tx ? window.tx(obj, lang) : (obj && obj.en) || "");

// ---------- read the quote ----------
const jawOfT = (n) => (n < 30 ? UP : LO);
function planFrom(lines, opts = {}) {
  const teeth = {};
  const bridge = { upper: null, lower: null };
  const pending = { upper: [], lower: [] };
  const add = (n, v) => (teeth[n] ||= new Set()).add(v);
  const full = { upper: 0, lower: 0 };
  const tilt = new Set();
  const temp = { upper: false, lower: false };
  const guard = { upper: false, lower: false };
  const sinus = {};
  for (const l of lines || []) {
    const v = l.vis;
    const list = l.teeth || [];
    if (l.pending && l.qty && (l.unit === "tooth" || l.unit === "cc")) {
      pending[l.jaw || UP].push({ qty: l.qty, names: l.names, vis: v });
      if (!list.length) continue;
    }
    if (l.bridge) {
      // All-on bridge units: drawn as one piece over the arch
      const j = l.jaw || (list.length ? jawOfT(list[0]) : UP);
      bridge[j] = { n: l.bridge, teeth: new Set(list) };
      continue;
    }
    if (l.allon && v === "implant") {
      // All-on: only the jaw that was chosen, implants exactly at the line's teeth
      const j = (l.jaws && l.jaws[0]) || (list.length ? jawOfT(list[0]) : UP);
      full[j] = l.allon;
      for (const n of list) {
        add(n, "implant");
        if (l.allon === 4 && n % 10 >= 4) tilt.add(n);
      }
      continue;
    }
    if (!v || v === "none") continue;
    if (v === "sinus") {
      for (const s of l.sides || []) if (!sinus[s] || l.sub === "open") sinus[s] = { sub: l.sub || "closed", names: l.names };
      continue;
    }
    if (v === "nightguard") { (l.jaws || []).forEach((j) => (guard[j] = true)); continue; }
    if (v === "temp" && l.unit === "jaw") { (l.jaws || []).forEach((j) => (temp[j] = true)); continue; }
    for (const n of list) add(n, v);
  }
  // Temporary teeth for a jaw: on the implants that have no final crown yet; with no implants, the whole jaw.
  for (const j of [UP, LO]) {
    if (!temp[j] || full[j]) continue;
    const ns = Object.keys(LAYOUT[j].teeth).map(Number);
    const has = (n, k) => teeth[n] && teeth[n].has(k);
    const imp = ns.filter((n) => has(n, "implant") && !has(n, "crown"));
    const anyCrown = ns.some((n) => has(n, "crown"));
    (imp.length ? imp : anyCrown ? [] : ns.filter((n) => !has(n, "extract"))).forEach((n) => add(n, "temp"));
  }
  return { teeth, full, tilt, temp, guard, sinus, bridge, pending, final: !!opts.final };
}

const PRIORITY = ["implant", "extract", "graft", "rootcanal", "crown", "temp"];
const mainColor = (set, allon) => {
  if (allon && set && set.has("implant")) return COLORS().allon;
  const k = PRIORITY.find((x) => set && set.has(x));
  return (k && COLORS()[k]) || "#0f5a47";
};

function graftAt(info, g) {
  const R = Math.max(info.w, info.d) / 2 + 0.9;
  g.add(
    particles(70, info.n, (r) => {
      const a = (r() - 0.5) * Math.PI * 1.5; // mostly on the cheek side
      const rad = R + (r() - 0.5) * 1.6;
      return new THREE.Vector3(Math.sin(a) * rad * 0.9, 1.5 + r() * 8.5, Math.cos(a) * rad);
    })
  );
}

function implantMesh(info, tilted) {
  const im = new THREE.Group();
  im.add(new THREE.Mesh(implantGeo(info.r > 13 ? 12 : 10.5, info.w > 8 ? 2.2 : 1.9), M.ti));
  im.add(new THREE.Mesh(abutmentGeo(), M.tiDark));
  im.position.y = 0.6;
  // tilted back implants (All-on-4): apex leans toward the front of the mouth
  if (tilted) im.rotation.z = info.side > 0 ? 0.5 : -0.5;
  return im;
}

// ---------- build one tooth (in "upper" orientation; the lower arch is mirrored) ----------
function buildTooth(info, set, labels, final) {
  const g = new THREE.Group();
  if (final && set && set.has("extract") && !set.has("implant") && !set.has("crown")) return g; // removed tooth: a gap
  g.position.copy(info.pos);
  g.quaternion.copy(info.quat);
  const kind = kindOf(info.p);
  const has = (k) => set && set.has(k);
  const crownMat = has("crown") ? M.zirc : has("temp") ? M.temp : M.natural;

  if (has("implant")) {
    g.add(implantMesh(info, false));
    if (has("crown") || has("temp")) g.add(new THREE.Mesh(crownGeo(info.w, info.d, info.h, kind), crownMat));
    else g.add(new THREE.Mesh(healingGeo(), M.tiDark));
  } else if (has("extract")) {
    g.add(new THREE.Mesh(crownGeo(info.w, info.d, info.h, kind), M.ghost));
    g.add(new THREE.LineSegments(new THREE.EdgesGeometry(crownGeo(info.w, info.d, info.h, kind), 35), M.ghostLine));
    g.add(new THREE.Mesh(rootGeo(info.w, info.d, info.r, kind), M.ghost));
  } else {
    g.add(new THREE.Mesh(rootGeo(info.w, info.d, info.r, kind), has("rootcanal") ? M.rootGlass : M.root));
    g.add(new THREE.Mesh(crownGeo(info.w, info.d, info.h, kind), crownMat));
    if (has("rootcanal")) {
      g.add(new THREE.Mesh(cached("canal:" + info.r, () => new THREE.CylinderGeometry(0.28, 0.5, info.r, 10).translate(0, info.r / 2, 0)), M.canal));
    }
  }
  const ck = ["crown", "temp", "rootcanal"].find((k) => has(k));
  if (ck) g.add(collar(info.w, info.d, ck));
  if (has("graft")) graftAt(info, g);

  if (set && set.size) labels.push({ kind: "tooth", n: info.n, obj: g, tip: new THREE.Vector3(0, 20, info.d * 0.55), normal: info.normal, color: mainColor(set) });
  return g;
}

// All-on-4 / All-on-6: implants where the plan puts them + one-piece bridge with pink gum; natural teeth removed.
function buildFullArch(arch, plan, labels) {
  const lay = LAYOUT[arch];
  const g = new THREE.Group();
  const quads = arch === UP ? [1, 2] : [4, 3];
  const inJaw = Object.values(lay.teeth);
  const has = (n, k) => plan.teeth[n] && plan.teeth[n].has(k);
  // final bridge (14 or 12 units), else old-style crowns on the jaw, else temporary teeth, else none (healing)
  const br = plan.bridge[arch];
  const legacyCrowns = inJaw.some((i) => has(i.n, "crown"));
  const bridge = br || legacyCrowns ? M.zirc : plan.temp[arch] ? M.temp : null;
  let last = 6;
  if (bridge) {
    const ps = br && br.teeth.size ? [...br.teeth].map((n) => n % 10) : [1, 2, 3, 4, 5, 6];
    last = Math.max(...ps);
    for (const q of quads) {
      for (let p = 1; p <= last; p++) {
        if (br && br.teeth.size && !br.teeth.has(q * 10 + p)) continue;
        const info = lay.teeth[q * 10 + p];
        const t = new THREE.Group();
        t.position.copy(info.pos);
        t.quaternion.copy(info.quat);
        t.add(new THREE.Mesh(crownGeo(info.w, info.d, info.h, kindOf(p)), bridge));
        g.add(t);
      }
    }
  }
  for (const info of inJaw) {
    const imp = has(info.n, "implant");
    const graft = has(info.n, "graft");
    if (!imp && !graft) continue;
    const t = new THREE.Group();
    t.position.copy(info.pos);
    t.quaternion.copy(info.quat);
    if (imp) {
      const im = implantMesh(info, plan.tilt.has(info.n));
      if (!bridge) im.add(new THREE.Mesh(healingGeo(), M.tiDark)); // healing caps while the gum heals
      t.add(im);
    }
    if (graft) graftAt(info, t);
    g.add(t);
    labels.push({ kind: "tooth", n: info.n, obj: t, tip: new THREE.Vector3(0, 20, info.d * 0.55), normal: info.normal, color: mainColor(plan.teeth[info.n], true) });
  }
  if (!bridge) return g;
  // pink gum flange of the bridge, following the arch along the bridge
  const u0 = lay.teeth[(arch === UP ? 1 : 4) * 10 + last].u - 0.012;
  const u1 = lay.teeth[(arch === UP ? 2 : 3) * 10 + last].u + 0.012;
  const pts = [];
  for (let i = 0; i <= 40; i++) pts.push(lay.curve.getPointAt(u0 + ((u1 - u0) * i) / 40));
  const flange = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 3.4, 18, false), M.prosGum);
  flange.scale.y = 0.9;
  flange.position.y = 0.4;
  flange.userData.dispose = true;
  g.add(flange);
  return g;
}

// Sinus lift on one side of the upper jaw, above the implants there (or above the first molar).
function buildSinus(side, s, plan, labels) {
  const lay = LAYOUT[UP];
  const q = side === "right" ? 1 : 2;
  const back = [4, 5, 6, 7].map((p) => lay.teeth[q * 10 + p]);
  let at = back.filter((i) => plan.teeth[i.n] && plan.teeth[i.n].has("implant"));
  if (!at.length) at = [lay.teeth[q * 10 + 6]];
  const pos = new THREE.Vector3();
  at.forEach((i) => pos.add(i.pos));
  pos.divideScalar(at.length);
  const ref = at[Math.floor(at.length / 2)];
  const g = new THREE.Group();
  g.position.copy(pos);
  g.quaternion.copy(ref.quat);

  const open = s.sub === "open";
  const R = open ? 9.5 : 7;
  const top = 19;
  const dome = new THREE.Mesh(cached("dome", () => new THREE.SphereGeometry(1, 36, 18, 0, Math.PI * 2, 0, Math.PI / 2)), M.sinus);
  dome.scale.set(R, R * 0.62, R * 0.9);
  dome.position.y = top;
  g.add(dome);
  // bone material under the lifted sinus floor
  g.add(
    particles(open ? 150 : 90, q * 31 + (open ? 7 : 0), (r) => {
      const a = r() * Math.PI * 2;
      const rad = Math.sqrt(r()) * (R - 1.4);
      return new THREE.Vector3(Math.cos(a) * rad, top - 3.4 + r() * 4.0, Math.sin(a) * rad * 0.85);
    })
  );
  if (open) {
    // the side window opened in the bone (lateral approach)
    const w = 8, h = 5;
    const win = new THREE.Group();
    const fill = new THREE.Mesh(cached("winplane", () => new THREE.PlaneGeometry(1, 1)), M.windowFill);
    fill.scale.set(w, h, 1);
    win.add(fill);
    const edge = new THREE.LineLoop(
      cached("winedge", () => new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.5, -0.5, 0), new THREE.Vector3(0.5, -0.5, 0), new THREE.Vector3(0.5, 0.5, 0), new THREE.Vector3(-0.5, 0.5, 0)])),
      M.window
    );
    edge.scale.set(w, h, 1);
    win.add(edge);
    win.position.set(0, top - 3, ref.d / 2 + 5.2);
    g.add(win);
  }
  labels.push({ kind: "pill", names: s.names, obj: g, tip: new THREE.Vector3(0, top + 8, 2), normal: ref.normal, color: COLORS().sinus });
  return g;
}

function buildGuard(arch) {
  const lay = LAYOUT[arch];
  const pts = [];
  for (let i = 0; i <= 50; i++) pts.push(lay.curve.getPointAt(0.03 + (0.94 * i) / 50));
  const tube = new THREE.Mesh(cached("guard:" + arch, () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 5.4, 20, false)), M.guard);
  tube.position.y = -7.2;
  tube.scale.y = 0.85;
  return tube;
}

function buildGum(arch) {
  const lay = LAYOUT[arch];
  const g = new THREE.Group();
  const pts = [];
  for (let i = 0; i <= 60; i++) pts.push(lay.curve.getPointAt(0.015 + (0.97 * i) / 60));
  const tube = new THREE.Mesh(
    cached("gumtube:" + arch, () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 6.2, 24, false)),
    M.gum
  );
  g.add(tube);
  for (const u of [0.015, 0.985]) {
    const cap = new THREE.Mesh(cached("gumcap", () => new THREE.SphereGeometry(6.2, 24, 16)), M.gum);
    cap.position.copy(lay.curve.getPointAt(u));
    g.add(cap);
  }
  g.scale.y = 1.45;
  g.position.y = 6.8;
  return g;
}

// ---------- scene ----------
let renderer, scene, camera, controls, content, overlay, host;
let labels = [];
let captions = { upper: [], lower: [] };
let liveLang = "en";

let curOpts = {};
function buildContent(lines, opts = curOpts) {
  curOpts = opts || {};
  if (content) {
    content.traverse((o) => o.userData.dispose && o.geometry && o.geometry.dispose());
    scene.remove(content);
  }
  content = new THREE.Group();
  labels = [];
  const plan = planFrom(lines, curOpts);
  captions = { upper: [], lower: [] };
  for (const arch of [UP, LO]) {
    const ag = new THREE.Group();
    ag.position.set(0, ARCH_Y[arch], ARCH_Z[arch]);
    if (arch === LO) ag.scale.y = -1;
    ag.add(buildGum(arch));
    const br = plan.bridge[arch];
    if (plan.full[arch] || br) {
      ag.add(buildFullArch(arch, plan, labels));
      const n = plan.full[arch] || br.n;
      captions[arch].push({ text: `All-on-${n}`, color: COLORS().allon });
      if (br) captions[arch].push({ key: "vis.bridge", vars: { n: br.teeth.size }, color: COLORS().crown });
      else if (!plan.temp[arch]) captions[arch].push({ key: "vis.healing", color: "#6f7f8c" });
    } else {
      for (const info of Object.values(LAYOUT[arch].teeth)) ag.add(buildTooth(info, plan.teeth[info.n], labels, plan.final));
    }
    for (const p of plan.pending[arch]) captions[arch].push({ text: `${p.qty} × ${tx(p.names, liveLang)} — ${tr("where.pending", liveLang)}`, color: COLORS()[p.vis] || "#6b7773", pending: true });
    if (plan.temp[arch]) captions[arch].push({ key: "vis.temp", color: COLORS().temp });
    if (plan.guard[arch]) {
      ag.add(buildGuard(arch));
      captions[arch].push({ key: "vis.nightguard", color: COLORS().nightguard });
    }
    if (arch === UP) for (const side of ["right", "left"]) if (plan.sinus[side]) ag.add(buildSinus(side, plan.sinus[side], plan, labels));
    content.add(ag);
  }
  scene.add(content);
}

const VIEWS = {
  front: { dir: new THREE.Vector3(0, 0.12, 1), target: new THREE.Vector3(0, 2, -16), dist: 210 },
  right: { dir: new THREE.Vector3(-1, 0.1, 0.18), target: new THREE.Vector3(0, 2, -20), dist: 196 },
  left: { dir: new THREE.Vector3(1, 0.1, 0.18), target: new THREE.Vector3(0, 2, -20), dist: 196 },
};
function placeCamera(cam, name, aspect) {
  const v = VIEWS[name];
  // keep the whole mouth in frame on narrow canvases
  const dist = v.dist * Math.max(1, 1.45 / aspect);
  cam.position.copy(v.target).addScaledVector(v.dir.clone().normalize(), dist);
  cam.lookAt(v.target);
  return v.target;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawLabels(ctx, cam, W, H, scale, lang, withCaptions = true) {
  const font = lang === "ar" ? '"Cairo", "Montserrat", Arial, sans-serif' : '"Montserrat", Arial, sans-serif';
  const p = new THREE.Vector3();
  const camPos = cam.position;
  ctx.save();
  ctx.textBaseline = "middle";
  const placed = [];
  const project = (L) => {
    p.copy(L.tip);
    L.obj.localToWorld(p);
    const facing = L.normal.clone().dot(camPos.clone().sub(p).normalize());
    p.project(cam);
    return { x: (p.x * 0.5 + 0.5) * W, y: (-p.y * 0.5 + 0.5) * H, facing };
  };

  // tooth numbers, ringed in the colour of the treatment
  ctx.font = `600 ${Math.round(11 * scale)}px ${font}`;
  ctx.textAlign = "center";
  ctx.direction = "ltr";
  for (const L of labels) {
    if (L.kind !== "tooth") continue;
    const { x, y, facing } = project(L);
    if (facing < -0.15) continue; // tooth faces away from the camera
    const r = 10.5 * scale;
    if (placed.some(([a, b]) => Math.hypot(a - x, b - y) < r * 1.6)) continue;
    placed.push([x, y]);
    ctx.fillStyle = "rgba(15,90,71,0.94)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.6 * scale;
    ctx.strokeStyle = L.color || "#d9a92c";
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.fillText(String(L.n), x, y + 0.5 * scale);
  }

  // treatment name tags (sinus lift)
  ctx.font = `700 ${Math.round(10.5 * scale)}px ${font}`;
  ctx.direction = lang === "ar" ? "rtl" : "ltr";
  for (const L of labels) {
    if (L.kind !== "pill") continue;
    const { x, y, facing } = project(L);
    if (facing < -0.35) continue;
    const text = tx(L.names, lang);
    const w = ctx.measureText(text).width + 16 * scale;
    const h = 20 * scale;
    ctx.fillStyle = L.color;
    roundRect(ctx, x - w / 2, y - h / 2, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.fillText(text, x, y + 0.5 * scale);
  }

  // jaw captions: upper jaw at the top, lower jaw at the bottom
  const rtl = lang === "ar";
  ctx.font = `700 ${Math.round(10.5 * scale)}px ${font}`;
  for (const arch of withCaptions ? [UP, LO] : []) {
    const items = captions[arch];
    if (!items.length) continue;
    const y = arch === UP ? 18 * scale : H - 18 * scale;
    let x = rtl ? W - 12 * scale : 12 * scale;
    const parts = [{ text: tr("loc." + arch, lang), color: "#17201d", head: true }, ...items.map((c) => ({ text: c.text || (window.t ? window.t(c.key, lang, c.vars) : c.key), color: c.color }))];
    for (const part of parts) {
      const w = ctx.measureText(part.text).width + 16 * scale;
      const h = 20 * scale;
      const x0 = rtl ? x - w : x;
      ctx.fillStyle = part.head ? "rgba(255,255,255,0.92)" : part.color;
      roundRect(ctx, x0, y - h / 2, w, h, h / 2);
      ctx.fill();
      if (part.head) {
        ctx.lineWidth = 1 * scale;
        ctx.strokeStyle = "#cfd8d4";
        ctx.stroke();
      }
      ctx.fillStyle = part.head ? "#17201d" : "#fff";
      ctx.textAlign = "center";
      ctx.fillText(part.text, x0 + w / 2, y + 0.5 * scale);
      x = rtl ? x0 - 6 * scale : x0 + w + 6 * scale;
    }
  }
  ctx.restore();
}

function resize() {
  if (!host) return;
  const w = host.clientWidth;
  const h = host.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  overlay.width = w * dpr;
  overlay.height = h * dpr;
}

function frame() {
  requestAnimationFrame(frame);
  if (!host || !host.offsetParent) return;
  controls.update();
  renderer.render(scene, camera);
  const ctx = overlay.getContext("2d");
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  drawLabels(ctx, camera, overlay.width, overlay.height, overlay.width / host.clientWidth, liveLang);
}

function init() {
  host = document.getElementById("viz");
  host.innerHTML = "";
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = "viz-gl";
  host.appendChild(renderer.domElement);
  overlay = document.createElement("canvas");
  overlay.className = "viz-labels";
  host.appendChild(overlay);

  scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.9;
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(40, 80, 120);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xdfeee9, 0.6);
  rim.position.set(-80, -20, -60);
  scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x7c8a86, 0.5));

  camera = new THREE.PerspectiveCamera(26, 1.6, 1, 2000);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 60;
  controls.maxDistance = 340;

  if (window.DQ) liveLang = window.DQ.getLang();
  buildContent(window.DQ ? window.DQ.getLines() : [], window.DQ && window.DQ.getVizOpts ? window.DQ.getVizOpts() : {});
  resize();
  view("front");
  window.addEventListener("resize", resize);
  new ResizeObserver(resize).observe(host);
  frame();
}

function view(name) {
  controls.target.copy(placeCamera(camera, name, camera.aspect));
  controls.update();
}

// Render the current plan from fixed angles for the PDF (PNG data URLs, transparent background).
async function snapshots(lines, lang = liveLang, opts = {}) {
  const prevLang = liveLang;
  liveLang = lang;
  if (lines) buildContent(lines, opts);
  const all = { front: [1500, 860], right: [1000, 720], left: [1000, 720] };
  const shots = {};
  for (const v of opts.views || Object.keys(all)) shots[v] = all[v];
  const out = {};
  const prevPR = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(1);
  for (const [name, [W, H]] of Object.entries(shots)) {
    const cam = new THREE.PerspectiveCamera(26, W / H, 1, 2000);
    placeCamera(cam, name, W / H);
    cam.updateMatrixWorld();
    renderer.setSize(W, H, false);
    renderer.render(scene, cam);
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    ctx.drawImage(renderer.domElement, 0, 0);
    drawLabels(ctx, cam, W, H, name === "front" ? W / 620 : W / 420, lang, name === "front");
    out[name] = c.toDataURL("image/png");
  }
  renderer.setPixelRatio(prevPR);
  renderer.setSize(prevSize.x, prevSize.y, false);
  resize();
  liveLang = prevLang;
  return out;
}

window.Viz3D = {
  update: (lines, lang, opts) => {
    if (lang) liveLang = lang;
    if (renderer) buildContent(lines, opts || {});
  },
  ready: false,
  view: (name) => renderer && view(name),
  resize: () => renderer && resize(),
  snapshots,
};

try {
  init();
  window.Viz3D.ready = true;
} catch (err) {
  console.error(err);
  document.getElementById("viz").innerHTML = `<div class="viz-msg">${tr("viz.fail", window.DQ ? window.DQ.getLang() : "en")}</div>`;
}

// 3D treatment view: a procedural upper + lower dental arch (FDI numbering) that shows
// implants, crowns, veneers, bone grafts, sinus lifts, extractions, root canals, All-on-4/6.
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
  sinus: new THREE.MeshPhysicalMaterial({ color: 0x5cb0e6, roughness: 0.3, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }),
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

// ---------- read the quote ----------
function planFrom(lines) {
  const teeth = {};
  const arch = { upper: null, lower: null };
  let whitening = false;
  for (const l of lines || []) {
    const v = l.vis || window.inferVis(l.name);
    if (!v || v === "none") continue;
    const list = l.teeth || [];
    if (v === "whitening") { whitening = true; continue; }
    if (v === "allon4" || v === "allon6") {
      const arches = [];
      if (list.some((t) => t < 30)) arches.push(UP);
      if (list.some((t) => t > 30)) arches.push(LO);
      if (!arches.length) arches.push(UP, ...(l.qty >= 2 ? [LO] : []));
      arches.forEach((a) => (arch[a] = v));
      continue;
    }
    let ts = list;
    if (!ts.length && v === "sinus") ts = l.qty >= 2 ? [16, 26] : [16];
    for (const t of ts) (teeth[t] ||= new Set()).add(v);
  }
  return { teeth, arch, whitening };
}

// ---------- build one tooth (in "upper" orientation; the lower arch is mirrored) ----------
function buildTooth(info, set, plan, arch, labels) {
  const g = new THREE.Group();
  g.position.copy(info.pos);
  g.quaternion.copy(info.quat);
  const kind = kindOf(info.p);
  const has = (k) => set && set.has(k);
  const crownMat = has("crown") ? M.zirc : has("veneer") ? M.veneer : has("temp") ? M.temp : plan.whitening ? M.whitened : M.natural;

  if (has("implant")) {
    const imp = new THREE.Mesh(implantGeo(info.r > 13 ? 12 : 10.5, info.w > 8 ? 2.2 : 1.9), M.ti);
    imp.position.y = 0.6;
    g.add(imp);
    const ab = new THREE.Mesh(abutmentGeo(), M.tiDark);
    ab.position.y = 0.6;
    g.add(ab);
    if (has("crown") || has("temp") || has("veneer")) g.add(new THREE.Mesh(crownGeo(info.w, info.d, info.h, kind), crownMat));
    else g.add(new THREE.Mesh(healingGeo(), M.tiDark));
  } else if (has("extract")) {
    g.add(new THREE.Mesh(crownGeo(info.w, info.d, info.h, kind), M.ghost));
    g.add(new THREE.LineSegments(new THREE.EdgesGeometry(crownGeo(info.w, info.d, info.h, kind), 35), M.ghostLine));
    g.add(new THREE.Mesh(rootGeo(info.w, info.d, info.r, kind), M.ghost));
  } else {
    g.add(new THREE.Mesh(rootGeo(info.w, info.d, info.r, kind), has("rootcanal") ? M.rootGlass : M.root));
    g.add(new THREE.Mesh(crownGeo(info.w, info.d, info.h, kind), crownMat));
    if (has("rootcanal")) {
      const c = new THREE.Mesh(cached("canal:" + info.r, () => new THREE.CylinderGeometry(0.28, 0.5, info.r, 10).translate(0, info.r / 2, 0)), M.canal);
      g.add(c);
    }
  }
  if (has("filling")) {
    const f = new THREE.Mesh(cached("fill", () => new THREE.SphereGeometry(1, 20, 12)), M.filling);
    f.scale.set(info.w * 0.22, 0.6, info.d * 0.22);
    f.position.y = -info.h + 0.4;
    g.add(f);
  }
  const ck = ["crown", "veneer", "temp", "filling", "rootcanal"].find((k) => has(k));
  if (ck) g.add(collar(info.w, info.d, ck));

  if (has("graft")) {
    const R = Math.max(info.w, info.d) / 2 + 0.9;
    g.add(
      particles(70, info.n, (r) => {
        const a = (r() - 0.5) * Math.PI * 1.5; // mostly on the cheek side
        const rad = R + (r() - 0.5) * 1.6;
        return new THREE.Vector3(Math.sin(a) * rad * 0.9, 1.5 + r() * 8.5, Math.cos(a) * rad);
      })
    );
  }
  if (has("sinus") && arch === UP) {
    const top = info.r + 4.5;
    const dome = new THREE.Mesh(cached("dome", () => new THREE.SphereGeometry(8, 36, 18, 0, Math.PI * 2, 0, Math.PI / 2)), M.sinus);
    dome.scale.set(1, 0.65, 0.9);
    dome.position.y = top;
    g.add(dome);
    g.add(
      particles(110, info.n + 100, (r) => {
        const a = r() * Math.PI * 2;
        const rad = Math.sqrt(r()) * 6.2;
        return new THREE.Vector3(Math.cos(a) * rad, top - 3.6 + r() * 4.2, Math.sin(a) * rad * 0.85);
      })
    );
  }

  if (set && set.size) labels.push({ n: info.n, obj: g, tip: new THREE.Vector3(0, 20, info.d * 0.55), normal: info.normal });
  return g;
}

// All-on-4 / All-on-6: implants + one-piece bridge with pink gum, natural teeth removed.
function buildFullArch(arch, type, labels) {
  const lay = LAYOUT[arch];
  const g = new THREE.Group();
  const implantAt = type === "allon4" ? { 2: 0, 5: 1 } : { 2: 0, 4: 0, 6: 0 };
  const quads = arch === UP ? [1, 2] : [4, 3];
  for (const q of quads) {
    for (let p = 1; p <= 6; p++) {
      const info = lay.teeth[q * 10 + p];
      const t = new THREE.Group();
      t.position.copy(info.pos);
      t.quaternion.copy(info.quat);
      t.add(new THREE.Mesh(crownGeo(info.w, info.d, info.h, kindOf(p)), M.zirc));
      if (p in implantAt) {
        const im = new THREE.Group();
        im.add(new THREE.Mesh(implantGeo(p >= 5 ? 13 : 11.5, 2.0), M.ti));
        const mu = new THREE.Mesh(abutmentGeo(), M.tiDark);
        im.add(mu);
        im.position.y = 0.6;
        // tilted back implants (All-on-4): apex leans toward the front of the mouth
        if (implantAt[p]) im.rotation.z = info.side > 0 ? 0.5 : -0.5;
        t.add(im);
        labels.push({ n: info.n, obj: t, tip: new THREE.Vector3(0, 20, info.d * 0.55), normal: info.normal });
      }
      g.add(t);
    }
  }
  // pink gum flange of the bridge, following the arch from first molar to first molar
  const u0 = lay.teeth[(arch === UP ? 1 : 4) * 10 + 6].u - 0.012;
  const u1 = lay.teeth[(arch === UP ? 2 : 3) * 10 + 6].u + 0.012;
  const pts = [];
  for (let i = 0; i <= 40; i++) pts.push(lay.curve.getPointAt(u0 + ((u1 - u0) * i) / 40));
  const flange = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 3.4, 18, false), M.prosGum);
  flange.scale.y = 0.9;
  flange.position.y = 0.4;
  flange.userData.dispose = true;
  g.add(flange);
  return g;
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

function buildContent(lines) {
  if (content) {
    content.traverse((o) => o.userData.dispose && o.geometry && o.geometry.dispose());
    scene.remove(content);
  }
  content = new THREE.Group();
  labels = [];
  const plan = planFrom(lines);
  for (const arch of [UP, LO]) {
    const ag = new THREE.Group();
    ag.position.set(0, ARCH_Y[arch], ARCH_Z[arch]);
    if (arch === LO) ag.scale.y = -1;
    ag.add(buildGum(arch));
    if (plan.arch[arch]) ag.add(buildFullArch(arch, plan.arch[arch], labels));
    else for (const info of Object.values(LAYOUT[arch].teeth)) ag.add(buildTooth(info, plan.teeth[info.n], plan, arch, labels));
    content.add(ag);
  }
  scene.add(content);
}

const VIEWS = {
  front: { dir: new THREE.Vector3(0, 0.12, 1), target: new THREE.Vector3(0, 0, -16), dist: 192 },
  right: { dir: new THREE.Vector3(-1, 0.1, 0.18), target: new THREE.Vector3(0, 0, -20), dist: 188 },
  left: { dir: new THREE.Vector3(1, 0.1, 0.18), target: new THREE.Vector3(0, 0, -20), dist: 188 },
};
function placeCamera(cam, name, aspect) {
  const v = VIEWS[name];
  // keep the whole mouth in frame on narrow canvases
  const dist = v.dist * Math.max(1, 1.45 / aspect);
  cam.position.copy(v.target).addScaledVector(v.dir.clone().normalize(), dist);
  cam.lookAt(v.target);
  return v.target;
}

function drawLabels(ctx, cam, W, H, scale) {
  const p = new THREE.Vector3();
  const camPos = cam.position;
  const nrm = new THREE.Vector3();
  ctx.save();
  ctx.font = `600 ${Math.round(11 * scale)}px Montserrat, Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const placed = [];
  for (const L of labels) {
    p.copy(L.tip);
    L.obj.localToWorld(p);
    nrm.copy(L.normal);
    const toCam = camPos.clone().sub(p).normalize();
    if (nrm.dot(toCam) < -0.15) continue; // tooth faces away from the camera
    p.project(cam);
    const x = (p.x * 0.5 + 0.5) * W;
    const y = (-p.y * 0.5 + 0.5) * H;
    const r = 10.5 * scale;
    if (placed.some(([a, b]) => Math.hypot(a - x, b - y) < r * 1.6)) continue;
    placed.push([x, y]);
    ctx.fillStyle = "rgba(15,90,71,0.92)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.5 * scale;
    ctx.strokeStyle = "#d9a92c";
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.fillText(String(L.n), x, y + 0.5 * scale);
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
  drawLabels(ctx, camera, overlay.width, overlay.height, overlay.width / host.clientWidth);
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
  controls.maxDistance = 320;

  buildContent(window.DQ ? window.DQ.getLines() : []);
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
async function snapshots(lines) {
  if (lines) buildContent(lines);
  const shots = { front: [1500, 860], right: [1000, 720], left: [1000, 720] };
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
    drawLabels(ctx, cam, W, H, name === "front" ? W / 620 : W / 420);
    out[name] = c.toDataURL("image/png");
  }
  renderer.setPixelRatio(prevPR);
  renderer.setSize(prevSize.x, prevSize.y, false);
  resize();
  return out;
}

window.Viz3D = {
  update: (lines) => renderer && buildContent(lines),
  view: (name) => renderer && view(name),
  resize: () => renderer && resize(),
  snapshots,
};

try {
  init();
} catch (err) {
  console.error(err);
  document.getElementById("viz").innerHTML = `<div class="viz-msg">3D view needs WebGL and an internet connection.</div>`;
}

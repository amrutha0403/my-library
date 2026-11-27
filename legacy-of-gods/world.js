/* Legacy of Gods — procedural WebGL world.
   One continuous gothic nave along -Z. Each book is a zone of the same building;
   the camera rides a single eased path driven by window.LOG.p (from main.js). */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const root = document.documentElement;
const canvas = document.getElementById('world');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(innerWidth, innerHeight) < 700;
const LOG = window.LOG || { p: 0, pointer: { x: 0, y: 0 } };

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, alpha: true, powerPreference: 'high-performance' });
} catch (e) { root.classList.add('no-webgl'); throw e; }
// adaptive resolution: start modest, then let measured frame times decide (fill-rate is the cost here)
const PR_MAX = Math.min(devicePixelRatio, small ? 1.25 : 1.35), PR_MIN = 0.6;
let pr = Math.min(PR_MAX, 1);
renderer.setPixelRatio(pr);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0d0a0c, 0.03);
scene.background = new THREE.Color(0x0d0a0c);
const camera = new THREE.PerspectiveCamera(small ? 62 : 50, innerWidth / innerHeight, 0.1, 400);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

/* ---------- helpers ---------- */
let seed = 20240607;
const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const R = (a, b) => a + (b - a) * rnd();
const V2 = THREE.Vector2, V3 = THREE.Vector3;
const dummy = new THREE.Object3D();
const maxAniso = renderer.capabilities.getMaxAnisotropy();

function canvasTex(w, h, draw, { repeat, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function instanced(geo, mat, list, { shadow } = {}) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  list.forEach((o, i) => {
    dummy.position.set(o.p[0], o.p[1], o.p[2]);
    dummy.rotation.set(o.r?.[0] || 0, o.r?.[1] || 0, o.r?.[2] || 0);
    const s = o.s ?? 1; Array.isArray(s) ? dummy.scale.set(s[0], s[1], s[2]) : dummy.scale.setScalar(s);
    dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
    if (o.c !== undefined) m.setColorAt(i, new THREE.Color(o.c));
  });
  m.count = list.length;
  scene.add(m); return m;
}
/* pointed (gothic) arch outline, from bottom-left over the apex to bottom-right */
function archPts(cx, w, base, spring, apex, n = 14) {
  const pts = [new V2(cx - w / 2, base)], hw = w / 2, k = (apex - spring) / (0.8660254 * w);
  for (let i = 0; i <= n; i++) { const a = Math.PI - (Math.PI / 3) * (i / n); pts.push(new V2(cx + hw + w * Math.cos(a), spring + w * Math.sin(a) * k)); }
  for (let i = 1; i <= n; i++) { const a = (Math.PI / 3) * (1 - i / n); pts.push(new V2(cx - hw + w * Math.cos(a), spring + w * Math.sin(a) * k)); }
  pts.push(new V2(cx + hw, base));
  return pts;
}
function archRing(w, t, spring, apex, depth) {
  const outer = archPts(0, w, 0, spring, apex), inner = archPts(0, w - 2 * t, 0, spring, apex - t).reverse();
  const shape = new THREE.Shape([...outer, ...inner]);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/* ---------- world layout ---------- */
const HALF = 8, WALL_H = 18, Z_START = 14, Z_END = -224;
const ZONE = { hero: [Z_START, -16], malice: [-16, -52], pain: [-52, -88], wrath: [-88, -122], ruin: [-122, -154], fury: [-154, -184], war: [-184, Z_END] };
const zoneAt = (z) => Object.keys(ZONE).find((k) => z <= ZONE[k][0] && z > ZONE[k][1]) || 'war';

/* ---------- textures ---------- */
const marbleTex = canvasTex(1024, 1024, (g, w, h) => {
  g.fillStyle = '#2a2427'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const x = R(0, w), y = R(0, h), r = R(60, 280), gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${R(50, 80) | 0},${R(38, 56) | 0},${R(42, 60) | 0},.4)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.lineCap = 'round';
  for (let i = 0; i < 30; i++) {
    let x = R(0, w), y = R(0, h); g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 9; k++) { x += R(-50, 130); y += R(-120, 120); g.lineTo(x, y); }
    g.strokeStyle = i % 6 === 0 ? 'rgba(190,160,110,.45)' : 'rgba(220,210,205,.16)'; g.lineWidth = R(.6, 2.4); g.stroke();
  }
  g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 4; g.strokeRect(0, 0, w, h);
  g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
}, { repeat: [2, 30] });

const stoneTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#4a4246'; g.fillRect(0, 0, w, h);
  const rows = 6, rh = h / rows;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * 64; let x = -off;
    while (x < w) {
      const bw = R(110, 170), l = R(52, 78) | 0;
      g.fillStyle = `rgb(${l},${l - 6},${l - 3})`; g.fillRect(x + 2, r * rh + 2, bw - 4, rh - 4);
      x += bw;
    }
  }
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${R(0, .12)})`; g.fillRect(R(0, w), R(0, h), 2, 2); }
}, { repeat: [1 / 8, 1 / 8] });

const softTex = canvasTex(128, 128, (g, w) => {
  const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
});
const beamTex = canvasTex(64, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  const s = g.createLinearGradient(0, 0, w, 0); s.addColorStop(0, 'rgba(0,0,0,1)'); s.addColorStop(.5, 'rgba(0,0,0,0)'); s.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = s; g.fillRect(0, 0, w, h);
});
const dropsTex = canvasTex(256, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) {
    const x = R(0, w), y = R(0, h), r = R(.6, 2.6);
    g.fillStyle = `rgba(220,230,245,${R(.25, .7)})`; g.beginPath(); g.ellipse(x, y, r, r * 1.3, 0, 0, 7); g.fill();
    if (rnd() > .7) { g.fillRect(x - .4, y, .8, R(8, 30)); }
  }
}, { repeat: [1 / 3, 1 / 3] });
const cityTex = canvasTex(256, 512, (g, w, h) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  for (let y = 6; y < h; y += 12) for (let x = 6; x < w; x += 10) {
    if (rnd() > .62) { const warm = rnd() > .35; g.fillStyle = warm ? `rgba(255,${R(170, 210) | 0},120,${R(.3, .95)})` : `rgba(180,200,255,${R(.2, .6)})`; g.fillRect(x, y, 5, 7); }
  }
});
const spinesTex = canvasTex(512, 1024, (g, w, h) => {
  g.fillStyle = '#120c0b'; g.fillRect(0, 0, w, h);
  const cols = ['#3d0f18', '#1c2236', '#2e2016', '#5b4630', '#1a1a1a', '#4a1420', '#25301f', '#6e5a3c'];
  const shelves = 6, sh = h / shelves;
  for (let s = 0; s < shelves; s++) {
    let x = 4;
    while (x < w - 6) {
      const bw = R(10, 26), bh = sh * R(.62, .9);
      g.fillStyle = cols[(rnd() * cols.length) | 0]; g.fillRect(x, s * sh + sh - bh - 8, bw - 1.5, bh);
      g.fillStyle = 'rgba(190,160,100,.55)'; g.fillRect(x + 2, s * sh + sh - bh + 10, bw - 5.5, 2); g.fillRect(x + 2, s * sh + sh - 26, bw - 5.5, 2);
      x += bw;
    }
    g.fillStyle = '#2b1d14'; g.fillRect(0, s * sh + sh - 8, w, 8);
  }
});
const skyTex = canvasTex(16, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#05060a'); gr.addColorStop(.55, '#111826'); gr.addColorStop(.8, '#1c2333'); gr.addColorStop(1, '#0a0b10');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

/* ---------- materials ---------- */
const M = {
  floor: new THREE.MeshStandardMaterial({ map: marbleTex, color: 0x9a9094, roughness: 0.42, metalness: 0.1, envMapIntensity: 0.3 }),
  marble: new THREE.MeshStandardMaterial({ map: marbleTex, color: 0x6a6064, roughness: 0.28, metalness: 0.1, envMapIntensity: 0.4 }),
  stone: new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x8a8088, roughness: 0.9, metalness: 0, envMapIntensity: 0.12, side: THREE.DoubleSide }),
  rib: new THREE.MeshStandardMaterial({ color: 0x3a3236, roughness: 0.75, envMapIntensity: 0.15 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x0b0a0b, roughness: 0.9, envMapIntensity: 0.05, side: THREE.DoubleSide }),
  gold: new THREE.MeshStandardMaterial({ color: 0xad9163, roughness: 0.32, metalness: 1, envMapIntensity: 0.9 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x1a1718, roughness: 0.45, metalness: 0.8, envMapIntensity: 0.4 }),
  velvet: new THREE.MeshStandardMaterial({ color: 0x4a0d19, roughness: 0.95, envMapIntensity: 0.05 }),
  rose: new THREE.MeshStandardMaterial({ color: 0x6a0f1f, roughness: 0.55, envMapIntensity: 0.2 }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x0f1a12, roughness: 0.7 }),
  candle: new THREE.MeshStandardMaterial({ color: 0xe8ddcc, roughness: 0.6, emissive: 0x3a2412, emissiveIntensity: 1 }),
  paper: new THREE.MeshStandardMaterial({ color: 0xd9ccb6, roughness: 0.85, side: THREE.DoubleSide }),
  mirror: new THREE.MeshStandardMaterial({ color: 0x4a4246, roughness: 0.04, metalness: 1, envMapIntensity: 1.2 }),
  silhouette: new THREE.MeshStandardMaterial({ color: 0x030203, roughness: 1 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x1a0f0b, roughness: 0.55, metalness: 0.2, envMapIntensity: 0.3 }),
};

/* ---------- architecture ---------- */
// floors (nave + outside ground)
const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, Z_START - Z_END + 30), M.floor);
floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, (Z_START + Z_END) / 2 + 8); scene.add(floor);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 400), new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.35, metalness: 0.4, envMapIntensity: 0.2 }));
ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.05, -100); scene.add(ground);
// ceiling
const ceil = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, Z_START - Z_END), M.dark);
ceil.rotation.x = Math.PI / 2; ceil.position.set(0, WALL_H, (Z_START + Z_END) / 2); scene.add(ceil);

// windows per side: which z-centres are open
const windowSpec = (side, z) => {
  const zone = zoneAt(z);
  if (zone === 'ruin' || zone === 'war') return null;
  if (zone === 'pain' && side > 0) return null; // bookshelves on the right
  if (zone === 'wrath') return { w: 4.8, base: 0.4, spring: 10, apex: 15.5 };
  return { w: 3.2, base: 1.5, spring: 6.2, apex: 10.8 };
};
const winZ = []; for (let z = Z_START - 5; z > Z_END + 2; z -= 6) winZ.push(z);
const glassShapes = { cold: [], crimson: [] }, mullions = [], beams = [];
[-1, 1].forEach((side) => {
  const shape = new THREE.Shape([new V2(-Z_START - 16, 0), new V2(-Z_END, 0), new V2(-Z_END, WALL_H), new V2(-Z_START - 16, WALL_H)]);
  winZ.forEach((z) => {
    const s = windowSpec(side, z); if (!s) return;
    const u = -z, pts = archPts(u, s.w, s.base, s.spring, s.apex);
    shape.holes.push(new THREE.Path(pts));
    (zoneAt(z) === 'malice' ? glassShapes.crimson : glassShapes.cold).push({ side, shape: new THREE.Shape(pts) });
    mullions.push({ p: [side * (HALF + 0.1), (s.base + s.apex) / 2 - 0.3, z], s: [0.12, s.apex - s.base - 0.6, 0.1] });
    mullions.push({ p: [side * (HALF + 0.1), s.spring, z], s: [0.12, 0.1, s.w] });
    if (side < 0 && (zoneAt(z) === 'pain' || zoneAt(z) === 'fury' || zoneAt(z) === 'hero' || zoneAt(z) === 'malice')) beams.push({ z, zone: zoneAt(z) });
  });
  const wall = new THREE.Mesh(new THREE.ShapeGeometry(shape, 1), M.stone);
  wall.rotation.y = Math.PI / 2; wall.position.x = side * HALF; scene.add(wall);
});
const glassMat = (c) => new THREE.MeshStandardMaterial({ color: c, map: dropsTex, transparent: true, opacity: 0.32, roughness: 0.08, metalness: 0.3, envMapIntensity: 0.6, depthWrite: false, side: THREE.DoubleSide });
for (const [k, list] of Object.entries(glassShapes)) {
  [-1, 1].forEach((side) => {
    const shapes = list.filter((o) => o.side === side).map((o) => o.shape); if (!shapes.length) return;
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shapes, 2), glassMat(k === 'crimson' ? 0x8a2030 : 0x8fa6c8));
    m.rotation.y = Math.PI / 2; m.position.x = side * (HALF + 0.15); scene.add(m);
  });
}
instanced(new THREE.BoxGeometry(1, 1, 1), M.iron, mullions);

// moonlight shafts through left windows
const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, color: 0x8fa6d8, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
const crimsonBeamMat = beamMat.clone(); crimsonBeamMat.color.set(0xb0303c); crimsonBeamMat.opacity = 0.06;
beams.forEach(({ z, zone }) => {
  const b = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 15), zone === 'malice' ? crimsonBeamMat : beamMat);
  b.position.set(-4.2, 4.4, z); b.rotation.set(0, 0.25, 0.64); scene.add(b);
});

// columns & transverse ribs (not in the modern penthouse zone)
const colList = [], ribList = [], plinths = [];
for (let z = Z_START - 2; z > Z_END; z -= 6) {
  if (zoneAt(z) === 'wrath') continue;
  [-1, 1].forEach((s) => { colList.push({ p: [s * (HALF - 0.5), WALL_H / 2, z] }); plinths.push({ p: [s * (HALF - 0.5), 0.35, z] }); });
}
for (let z = Z_START - 2; z > Z_END; z -= 12) if (zoneAt(z) !== 'wrath') ribList.push({ p: [0, 0, z] });
instanced(new THREE.CylinderGeometry(0.42, 0.48, WALL_H, 18), M.rib, colList);
instanced(new THREE.BoxGeometry(1.3, 0.7, 1.3), M.marble, plinths);
instanced(archRing(HALF * 2, 0.75, 9.5, 17.2, 0.8), M.rib, ribList);

// entrance wall with great doorway (hero)
{
  const s = new THREE.Shape([new V2(-HALF - 30, 0), new V2(HALF + 30, 0), new V2(HALF + 30, WALL_H + 10), new V2(-HALF - 30, WALL_H + 10)]);
  s.holes.push(new THREE.Path(archPts(0, 8.6, 0, 7.5, 14)));
  const w = new THREE.Mesh(new THREE.ShapeGeometry(s, 2), M.stone); w.position.z = Z_START; scene.add(w);
  const ring = new THREE.Mesh(archRing(9.6, 0.5, 7.5, 14.4, 0.9), M.gold); ring.position.z = Z_START + 0.3; scene.add(ring);
}
// end wall
{ const w = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, WALL_H), M.stone); w.position.set(0, WALL_H / 2, Z_END - 4); scene.add(w); }

// outside: sky, moon, skyline
[-1, 1].forEach((s) => {
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(420, 140), new THREE.MeshBasicMaterial({ map: skyTex, fog: false }));
  sky.position.set(s * 80, 40, -100); sky.rotation.y = -s * Math.PI / 2; scene.add(sky);
});
const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xdfe6f5, fog: false, transparent: true, depthWrite: false }));
moon.scale.set(26, 26, 1); moon.position.set(-75, 34, -64); scene.add(moon);
const moonCore = new THREE.Mesh(new THREE.CircleGeometry(3.2, 48), new THREE.MeshBasicMaterial({ color: 0xeef2fa, fog: false }));
moonCore.position.set(-74, 34, -64); moonCore.rotation.y = Math.PI / 2; scene.add(moonCore);
{
  const list = [];
  for (let i = 0; i < 110; i++) {
    const side = rnd() > .5 ? 1 : -1, x = side * R(22, 70), z = R(-94, -140), h = R(8, 52), w = R(3, 8);
    list.push({ p: [x, h / 2 - 1, z], s: [w, h, R(3, 8)] });
  }
  instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x050507, emissive: 0xffffff, emissiveMap: cityTex, emissiveIntensity: 0.7, roughness: 0.4, metalness: 0.5, envMapIntensity: 0.3 }), list);
}

/* ---------- props ---------- */
const flames = [];  // [x,y,z,size]
const glows = [];   // bigger soft halos

// candle stands along the nave
for (let z = Z_START - 8; z > Z_END + 6; z -= 12) {
  const zn = zoneAt(z); if (zn === 'wrath') continue;
  [-1, 1].forEach((s) => {
    const x = s * (HALF - 1.6);
    flames.push([x, 2.55, z, 0.5], [x - 0.28, 2.42, z, 0.4], [x + 0.28, 2.42, z, 0.4]);
  });
}
const standList = flames.filter((f, i) => i % 3 === 0).map((f) => ({ p: [f[0], 1.1, f[2]], s: [1, 2.2, 1] }));
instanced(new THREE.CylinderGeometry(0.04, 0.12, 1, 8), M.iron, standList);
instanced(new THREE.CylinderGeometry(0.05, 0.05, 0.28, 8), M.candle, flames.map((f) => ({ p: [f[0], f[1] - 0.2, f[2]] })));

// chandeliers
function chandelier(x, y, z, k) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(k); scene.add(g);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 8, 6), M.gold); rod.position.y = 4; g.add(rod);
  const tiers = [[1.9, 0, 14], [1.25, 0.9, 10], [0.65, 1.7, 6]];
  const crystals = [];
  tiers.forEach(([r, h, n]) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 8, 48), M.gold); ring.rotation.x = Math.PI / 2; ring.position.y = h; g.add(ring);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, cx = Math.cos(a) * r, cz = Math.sin(a) * r;
      flames.push([x + cx * k, y + (h + 0.22) * k, z + cz * k, 0.45 * k]);
      for (let d = 0; d < 3; d++) crystals.push({ p: [cx * 1.02, h - 0.25 - d * 0.22, cz * 1.02], s: 0.07 + d * 0.01 });
    }
  });
  glows.push([x, y + 0.6 * k, z, 9 * k]);
  const cm = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0.2, emissive: 0x806040, emissiveIntensity: .5, envMapIntensity: 1.5 }), crystals.length);
  crystals.forEach((c, i) => { dummy.position.set(...c.p); dummy.rotation.set(0, 0, 0); dummy.scale.set(c.s * .6, c.s * 1.4, c.s * .6); dummy.updateMatrix(); cm.setMatrixAt(i, dummy.matrix); });
  g.add(cm);
  return g;
}
const chandeliers = [chandelier(0, 11.5, -2, 1), chandelier(0, 12, -34, 1.15), chandelier(0, 11, -137, 1.6), chandelier(0, 12.5, -192, 1.3)];

// roses — clusters
const roseGeo = new THREE.IcosahedronGeometry(0.16, 1);
const roseList = [], leafList = [];
function roseBush(x, y, z, n = 26, rad = 0.8) {
  for (let i = 0; i < n; i++) {
    const a = R(0, Math.PI * 2), r = Math.sqrt(rnd()) * rad, h = R(0, rad * 0.7);
    roseList.push({ p: [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r], r: [R(0, 3), R(0, 3), 0], s: R(0.8, 1.4) });
    if (i % 2) leafList.push({ p: [x + Math.cos(a) * r * 1.1, y + h - 0.1, z + Math.sin(a) * r * 1.1], r: [R(0, 3), R(0, 3), R(0, 3)], s: [0.22, 0.03, 0.12] });
  }
}
const urnGeo = new THREE.LatheGeometry([0, .35, .5, .62, .55, .38, .3, .42, .7, .74].map((r, i) => new V2(r, i * 0.14)), 24);
const urns = [];
[[-5.6, Z_START + 2], [5.6, Z_START + 2], [-5.4, -29], [5.4, -29], [-5.4, -186], [5.4, -186], [-3.2, -210], [3.2, -210]].forEach(([x, z]) => {
  const y = z < -205 ? 2.8 : 0;
  urns.push({ p: [x, y + 0.7, z] }); roseBush(x, y + 2.05, z, 30, 0.75);
});
instanced(new THREE.CylinderGeometry(0.5, 0.6, 1.4, 20), M.marble, urns.map((u) => ({ p: [u.p[0], u.p[1] - 0.7 + 0.7, u.p[2]] })));
instanced(urnGeo, M.gold, urns.map((u) => ({ p: [u.p[0], u.p[1] + 0.7, u.p[2]] })));

// MALICE: imperial staircase rising to a bridge, a silhouette waiting at the top
{
  const steps = [], runners = [], N = 14, rise = 0.5;
  [-1, 1].forEach((s) => {
    for (let i = 0; i < N; i++) {
      const h = (i + 1) * rise, z = -30.5 - i;
      steps.push({ p: [s * 5.6, h / 2, z], s: [3.6, h, 1] });
      runners.push({ p: [s * 5.6, h + 0.012, z], s: [2.2, 0.025, 1.001] });
    }
  });
  instanced(new THREE.BoxGeometry(1, 1, 1), M.marble, steps);
  instanced(new THREE.BoxGeometry(1, 1, 1), M.velvet, runners);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2, 0.7, 4), M.marble); bridge.position.set(0, N * rise - 0.35, -45.5); scene.add(bridge);
  const balusters = [];
  for (let x = -3.6; x <= 3.6; x += 0.45) balusters.push({ p: [x, N * rise + 0.5, -43.7] });
  instanced(new THREE.CylinderGeometry(0.06, 0.09, 1, 8), M.marble, balusters);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.12, 0.3), M.gold); rail.position.set(0, N * rise + 1.05, -43.7); scene.add(rail);
  const fig = new THREE.Group(); fig.position.set(0.9, N * rise, -45.8);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 1.25, 6, 12), M.silhouette); body.position.y = 1.0; fig.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), M.silhouette); head.position.y = 2.05; fig.add(head);
  scene.add(fig);
  roseBush(-3.2, N * rise + 0.2, -45, 22, 0.6); roseBush(3.4, N * rise + 0.2, -45, 22, 0.6);
  // crimson corridor beyond
  for (let z = -48; z > -52; z -= 1.5) glows.push([0, 9, z, 3]);
}

// PAIN: library shelves on the right wall, a desk with a single warm lamp
{
  const shelves = [];
  for (let z = -55; z > -86; z -= 6) shelves.push({ p: [HALF - 0.36, 4.6, z], r: [0, -Math.PI / 2, 0], s: [5.4, 9, 1] });
  instanced(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: spinesTex, roughness: 0.85, envMapIntensity: 0.1 }), shelves);
  instanced(new THREE.BoxGeometry(1, 1, 1), M.wood, shelves.map((s) => ({ p: [HALF - 0.2, 4.6, s.p[2]], s: [0.3, 9.3, 5.7] })));
  const desk = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 1.3), M.wood); desk.position.set(2.4, 1.05, -70); scene.add(desk);
  instanced(new THREE.BoxGeometry(0.1, 1, 0.1), M.wood, [[1.2, -69.45], [3.6, -69.45], [1.2, -70.55], [3.6, -70.55]].map(([x, z]) => ({ p: [x, 0.5, z] })));
  const lamp = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.3, 20, 1, true), M.gold); lamp.position.set(2.9, 1.7, -70); scene.add(lamp);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.6), M.gold); pole.position.set(2.9, 1.4, -70); scene.add(pole);
  glows.push([2.9, 1.6, -70, 2.2]);
  const books = [];
  for (let i = 0; i < 5; i++) books.push({ p: [1.8 + R(-.2, .2), 1.16 + i * 0.07, -70 + R(-.15, .15)], r: [0, R(-.4, .4), 0], s: [0.5, 0.07, 0.36] });
  instanced(new THREE.BoxGeometry(1, 1, 1), M.velvet, books);
}

// WRATH: penthouse — black marble, burgundy strip light, a long marble island
{
  const strips = [];
  [-1, 1].forEach((s) => {
    strips.push({ p: [s * (HALF - 0.2), WALL_H - 0.3, -105], s: [0.08, 0.08, 32] });
    strips.push({ p: [s * (HALF - 0.4), 0.05, -105], s: [0.06, 0.06, 32] });
  });
  instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xb02040 }), strips);
  const island = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.0, 7), M.marble); island.position.set(-3.4, 0.5, -106); scene.add(island);
  const sofa = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.55, 1.4), M.velvet); sofa.position.set(3.6, 0.28, -112); scene.add(sofa);
  const back = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.7, 0.3), M.velvet); back.position.set(3.6, 0.7, -112.6); scene.add(back);
}

// RUIN: abandoned ballroom — tilted mirrors, scattered papers
{
  [-1, 1].forEach((s) => {
    for (let z = -127; z > -152; z -= 6) {
      const mirror = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(archPts(0, 3.2, 0, 5.5, 8.5)), 2), M.mirror);
      mirror.position.set(s * (HALF - 0.12), 1.2, z); mirror.rotation.set(0, -s * Math.PI / 2, R(-0.05, 0.05)); scene.add(mirror);
      const frame = new THREE.Mesh(archRing(3.6, 0.2, 5.5, 8.7, 0.12), M.gold);
      frame.position.copy(mirror.position); frame.rotation.copy(mirror.rotation); scene.add(frame);
    }
  });
  const flat = [];
  for (let i = 0; i < 120; i++) flat.push({ p: [R(-6.5, 6.5), 0.012 + i * 0.0002, R(-124, -152)], r: [-Math.PI / 2, 0, R(0, 6.3)], s: R(0.8, 1.2) });
  instanced(new THREE.PlaneGeometry(0.42, 0.6), M.paper, flat);
}
const floatPapers = (() => {
  const n = small ? 18 : 34, m = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.42, 0.6), M.paper, n), data = [];
  for (let i = 0; i < n; i++) data.push({ x: R(-6, 6), y: R(2, 10), z: R(-133, -152), a: R(0, 6), s: R(0.2, 0.6) });
  scene.add(m); return { m, data };
})();

// FURY: candle clusters on the floor
{
  const list = [];
  for (let z = -157; z > -183; z -= 2.2) {
    [-1, 1].forEach((s) => {
      const n = 3 + ((rnd() * 4) | 0);
      for (let i = 0; i < n; i++) {
        const h = R(0.25, 0.9), x = s * R(5.2, 7.2), zz = z + R(-0.8, 0.8);
        list.push({ p: [x, h / 2, zz], s: [R(0.9, 1.6), h, R(0.9, 1.6)] });
        flames.push([x, h + 0.12, zz, 0.36]);
      }
    });
  }
  instanced(new THREE.CylinderGeometry(0.07, 0.07, 1, 10), M.candle, list);
}

// WAR: grand stair, gold pilasters, monumental doors
const doors = [];
{
  const steps = [];
  for (let i = 0; i < 8; i++) { const h = (i + 1) * 0.35; steps.push({ p: [0, h / 2, -197.5 - i], s: [10.5, h, 1] }); }
  steps.push({ p: [0, 1.4, -209.5], s: [10.5, 2.8, 7] });
  instanced(new THREE.BoxGeometry(1, 1, 1), M.marble, steps);
  const pil = []; for (let z = -187; z > -212; z -= 6) [-1, 1].forEach((s) => pil.push({ p: [s * (HALF - 0.25), WALL_H / 2, z], s: [0.3, WALL_H, 0.9] }));
  instanced(new THREE.BoxGeometry(1, 1, 1), M.gold, pil);
  // portal
  const portal = new THREE.Mesh(archRing(11.4, 1.1, 9, 16.5, 1.6), M.stone); portal.position.set(0, 2.8, -213); scene.add(portal);
  const goldRing = new THREE.Mesh(archRing(9.4, 0.18, 9, 14.6, 1.7), M.gold); goldRing.position.set(0, 2.8, -213); scene.add(goldRing);
  const light = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 15), new THREE.MeshBasicMaterial({ color: 0xffd99a, fog: false })); light.position.set(0, 2.8 + 7.5, -215.5); scene.add(light);
  const s = new THREE.Shape([new V2(-HALF, 0), new V2(HALF, 0), new V2(HALF, WALL_H), new V2(-HALF, WALL_H)]);
  s.holes.push(new THREE.Path(archPts(0, 9.2, 2.8, 11.8, 17.2)));
  const endWall = new THREE.Mesh(new THREE.ShapeGeometry(s, 2), M.stone); endWall.position.z = -213.9; scene.add(endWall);
  [-1, 1].forEach((side) => {
    const hinge = new THREE.Group(); hinge.position.set(side * 4.6, 2.8, -213.6); scene.add(hinge);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(4.6, 9, 0.35), M.wood); leaf.position.set(-side * 2.3, 4.5, 0); hinge.add(leaf);
    const trims = [[0, 4.5, 4.4, 0.12], [0, 0.1, 4.4, 0.12], [0, 8.9, 4.4, 0.12], [0, 2.5, 3.6, 0.08], [0, 6.5, 3.6, 0.08]];
    trims.forEach(([x, y, w, h]) => { const t = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.42), M.gold); t.position.set(-side * 2.3 + x, y, 0); hinge.add(t); });
    [-1.7, 1.7].forEach((dx) => { const t = new THREE.Mesh(new THREE.BoxGeometry(0.08, 8.8, 0.42), M.gold); t.position.set(-side * 2.3 + dx, 4.5, 0); hinge.add(t); });
    const ringPull = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.04, 8, 24), M.gold); ringPull.position.set(-side * 0.5, 4.2, 0.24); hinge.add(ringPull);
    doors.push({ hinge, side });
  });
}

// scattered rose petals on the floor (malice, war, hero)
const petalShape = new THREE.Shape(); petalShape.moveTo(0, 0); petalShape.bezierCurveTo(0.12, 0.05, 0.15, 0.22, 0, 0.3); petalShape.bezierCurveTo(-0.15, 0.22, -0.12, 0.05, 0, 0);
const petalGeo = new THREE.ShapeGeometry(petalShape, 6);
{ const pos = petalGeo.attributes.position; for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getX(i) ** 2 * 1.6); petalGeo.computeVertexNormals(); petalGeo.center(); }
{
  const list = [];
  const zones = [[Z_START, -12, 60], [-18, -46, 110], [-186, -212, 120], [-122, -150, 30]];
  zones.forEach(([a, b, n]) => { for (let i = 0; i < n; i++) list.push({ p: [R(-6.5, 6.5), 0.02, R(b, a)], r: [-Math.PI / 2, 0, R(0, 6.3)], s: R(0.7, 1.3) }); });
  instanced(petalGeo, new THREE.MeshStandardMaterial({ color: 0x4a0a16, roughness: 0.6, side: THREE.DoubleSide }), list);
}
instanced(roseGeo, M.rose, roseList);
instanced(new THREE.SphereGeometry(1, 8, 6), M.leaf, leafList);

/* ---------- particles & atmosphere ---------- */
// everything built so far is the hall; after the opening it dissolves and the photo backdrops take over
const hall = [...scene.children];
// glowing points (flames, halos)
function glowPoints(list, color, { flicker = 1, scale = 1 } = {}) {
  const pos = new Float32Array(list.length * 3), size = new Float32Array(list.length), ph = new Float32Array(list.length);
  list.forEach((f, i) => { pos.set([f[0], f[1], f[2]], i * 3); size[i] = f[3] * scale; ph[i] = R(0, 100); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(size, 1)); g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uFlick: { value: flicker }, uScale: { value: renderer.getPixelRatio() * innerHeight / 2 }, uFogD: { value: 0.03 } },
    vertexShader: `attribute float aSize; attribute float aPh; uniform float uTime, uFlick, uScale, uFogD; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0);
        float f = 1.0 + uFlick * (0.14*sin(uTime*11.0+aPh) + 0.09*sin(uTime*23.0+aPh*2.3));
        gl_PointSize = aSize * f * uScale / -mv.z; float d = -mv.z; vA = exp(-uFogD*uFogD*d*d*0.55);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; varying float vA;
      void main(){ vec2 c = gl_PointCoord - 0.5; c.y *= 0.8; float d = length(c);
        float a = smoothstep(0.5, 0.0, d); a = a*a; vec3 col = mix(uColor, vec3(1.0,0.95,0.85), smoothstep(0.18,0.0,d));
        gl_FragColor = vec4(col * a * vA, 1.0); }`,
  });
  const p = new THREE.Points(g, mat); p.frustumCulled = false; scene.add(p); return mat;
}
const flameMat = glowPoints(flames.filter((f) => f[3] > 0), 0xff9a48, { flicker: reduce ? 0 : 1, scale: 1.3 });
const haloMat = glowPoints(glows.filter((f) => f[3] > 0.05), 0xffb070, { flicker: reduce ? 0 : 0.25, scale: 1.2 });

// drifting dust / embers
const dust = (() => {
  const n = small ? 260 : 520, pos = new Float32Array(n * 3), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos.set([R(-7.5, 7.5), R(0.2, 13), R(0, 60)], i * 3); ph[i] = R(0, 50); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uCamZ: { value: 0 }, uColor: { value: new THREE.Color(0xd9b07a) }, uOpacity: { value: 0.6 }, uScale: { value: renderer.getPixelRatio() * innerHeight / 2 } },
    vertexShader: `attribute float aPh; uniform float uTime, uCamZ, uScale; varying float vA;
      void main(){ vec3 p = position; p.x += sin(uTime*0.15 + aPh)*0.6; p.y += sin(uTime*0.11 + aPh*1.7)*0.5;
        p.z = uCamZ + 12.0 - mod(uCamZ - p.z, 60.0);
        vec4 mv = modelViewMatrix * vec4(p,1.0); gl_PointSize = (0.05 + 0.04*fract(aPh)) * uScale / -mv.z;
        vA = (0.4 + 0.6*abs(sin(uTime*0.6 + aPh))) * smoothstep(40.0, 6.0, -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying float vA;
      void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5,0.0,d); gl_FragColor = vec4(uColor * a * vA * uOpacity, 1.0); }`,
  });
  const p = new THREE.Points(g, mat); p.frustumCulled = false; scene.add(p); return mat;
})();

// rain outside the windows
const rain = (() => {
  const n = small ? 900 : 1800, pos = new Float32Array(n * 6), end = new Float32Array(n * 2), spd = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const side = rnd() > .5 ? 1 : -1, x = side * R(HALF + 0.6, 34), y = R(0, 30), z = R(-40, 30), s = R(16, 24);
    pos.set([x, y, z, x, y, z], i * 6); end.set([0, 1], i * 2); spd.set([s, s], i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1)); g.setAttribute('aSpd', new THREE.BufferAttribute(spd, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uCamZ: { value: 0 }, uOpacity: { value: 0 } },
    vertexShader: `attribute float aEnd; attribute float aSpd; uniform float uTime, uCamZ; varying float vE;
      void main(){ vec3 p = position; p.y = mod(p.y - uTime*aSpd, 30.0) - 1.0 + aEnd*0.75; p.x += aEnd*0.05; p.z += uCamZ - 6.0; vE = aEnd;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }`,
    fragmentShader: `uniform float uOpacity; varying float vE; void main(){ gl_FragColor = vec4(0.72,0.79,0.9, uOpacity * (0.15 + 0.85*vE)); }`,
  });
  const l = new THREE.LineSegments(g, mat); l.frustumCulled = false; scene.add(l); return mat;
})();

// falling petals around the camera
const petals = (() => {
  const n = small ? 90 : 180;
  const mat = new THREE.MeshStandardMaterial({ color: 0x7a1224, roughness: 0.5, side: THREE.DoubleSide, transparent: true, opacity: 1, envMapIntensity: 0.3 });
  const m = new THREE.InstancedMesh(petalGeo, mat, n); m.frustumCulled = false; scene.add(m);
  const data = [];
  for (let i = 0; i < n; i++) data.push({ x: R(-7, 7), y: R(0, 13), z: R(-40, 12), vx: R(-.15, .15), vy: R(.25, .6), rx: R(0, 6), ry: R(0, 6), sx: R(.6, 2), sy: R(.6, 2), s: R(0.8, 1.5) });
  return { m, mat, data };
})();

// haze cards
const hazeMat = new THREE.SpriteMaterial({ map: softTex, color: 0x6a5060, transparent: true, opacity: 0.06, depthWrite: false });
for (let z = Z_START; z > Z_END; z -= 9) {
  const s = new THREE.Sprite(hazeMat); s.position.set(R(-3, 3), R(0.5, 1.8), z + R(-2, 2)); s.scale.set(R(9, 13), R(2.5, 4), 1); scene.add(s);
}

hall.push(...scene.children.filter((o) => o.material === flameMat || o.material === haloMat || o.material === hazeMat));

/* ---------- lighting rig ---------- */
const hemi = new THREE.HemisphereLight(0x2a2230, 0x0a0606, 0.4); scene.add(hemi);
const moonLight = new THREE.DirectionalLight(0x9fb3d8, 0.6); scene.add(moonLight, moonLight.target);
const key = new THREE.PointLight(0xc03040, 200, 70, 1.6); scene.add(key);
const warm = new THREE.PointLight(0xffa860, 60, 30, 1.8); scene.add(warm);
const doorLight = new THREE.PointLight(0xffc878, 0, 60, 1.4); doorLight.position.set(0, 7, -211); scene.add(doorLight);

/* camera stops: hero, malice, pain, wrath, ruin, fury, war, close */
const C = (h) => new THREE.Color(h);
const STOPS = [
  { cam: [0, 2.4, 25], look: [0, 4.2, -8], fog: C(0x120c0f), fogD: 0.026, hemi: [C(0x3a2a34), 0.55], moon: [C(0x8fa3c8), 0.6], key: [C(0xb83040), 170, [0, 8, -6]], warm: [C(0xffa860), 50, [3, 4, 6]], rain: 0.25, petals: 0.9, dust: 0.5, exp: 1.15 },
  { cam: [-2.0, 2.6, -21], look: [1.0, 5.6, -44], fog: C(0x1c070c), fogD: 0.03, hemi: [C(0x4a1a24), 0.5], moon: [C(0x6a7aa0), 0.2], key: [C(0xd8283c), 420, [0, 10.5, -48]], warm: [C(0xff9a55), 110, [-4, 3, -28]], rain: 0, petals: 1, dust: 0.6, exp: 1.15 },
  { cam: [2.6, 2.2, -57], look: [-5.2, 4.4, -70], fog: C(0x0b111b), fogD: 0.026, hemi: [C(0x2a3a58), 0.6], moon: [C(0xb4c8ee), 1.8], key: [C(0x7090cc), 220, [-5, 8, -66]], warm: [C(0xffb070), 60, [2.9, 2.0, -70]], rain: 1, petals: 0.12, dust: 0.35, exp: 1.1 },
  { cam: [-1.6, 2.8, -92], look: [9, 3.6, -110], fog: C(0x13070a), fogD: 0.018, hemi: [C(0x3a1820), 0.5], moon: [C(0x8090b0), 0.4], key: [C(0x9a1834), 380, [0, 14, -104]], warm: [C(0xffb880), 70, [-3.4, 2, -104]], rain: 0.5, petals: 0.06, dust: 0.3, exp: 1.15 },
  { cam: [0.3, 1.9, -124], look: [0, 7.8, -140], fog: C(0x1c0609), fogD: 0.03, hemi: [C(0x401420), 0.5], moon: [C(0x000000), 0], key: [C(0xe0303c), 460, [0, 8, -142]], warm: [C(0xffc890), 120, [0, 10, -137]], rain: 0, petals: 0.3, dust: 0.7, exp: 1.15, roll: -0.05 },
  { cam: [1.6, 1.8, -156], look: [-3.6, 2.2, -170], fog: C(0x120d0b), fogD: 0.028, hemi: [C(0x3a3028), 0.45], moon: [C(0x8ea2c4), 0.9], key: [C(0x50648c), 160, [-6, 8, -168]], warm: [C(0xffa050), 200, [-4, 1.4, -166]], rain: 1, petals: 0.18, dust: 0.6, exp: 1.15 },
  { cam: [0, 2.2, -181], look: [0, 7.4, -214], fog: C(0x150f08), fogD: 0.024, hemi: [C(0x4a3820), 0.5], moon: [C(0x9aa4c0), 0.25], key: [C(0xe0b060), 420, [0, 12, -204]], warm: [C(0xffb060), 140, [0, 3, -194]], rain: 0.2, petals: 0.6, dust: 0.8, exp: 1.15 },
  { cam: [0, 6.4, -164], look: [0, 6, -214], fog: C(0x120d07), fogD: 0.022, hemi: [C(0x3a2c18), 0.45], moon: [C(0x9aa4c0), 0.2], key: [C(0xf0c070), 520, [0, 9, -210]], warm: [C(0xffb060), 80, [0, 3, -190]], rain: 0, petals: 1, dust: 1, exp: 1.2 },
];

const cur = {
  cam: new V3(...STOPS[0].cam), look: new V3(...STOPS[0].look), fog: STOPS[0].fog.clone(), fogD: STOPS[0].fogD,
  hemiC: new THREE.Color(), hemiI: 0, moonC: new THREE.Color(), moonI: 0, keyC: new THREE.Color(), keyI: 0, keyP: new V3(),
  warmC: new THREE.Color(), warmI: 0, warmP: new V3(), rain: 0, petals: 0, dust: 0, exp: 1, roll: 0,
};
const tgt = { cam: new V3(), look: new V3(), fog: new THREE.Color(), hemiC: new THREE.Color(), moonC: new THREE.Color(), keyC: new THREE.Color(), keyP: new V3(), warmC: new THREE.Color(), warmP: new V3() };
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

function sample(p) {
  const i = Math.max(0, Math.min(STOPS.length - 2, Math.floor(p))), t = ease(Math.max(0, Math.min(1, p - i)));
  const A = STOPS[i], B = STOPS[i + 1];
  tgt.cam.fromArray(A.cam).lerp(new V3(...B.cam), t);
  tgt.look.fromArray(A.look).lerp(new V3(...B.look), t);
  // lift the camera mid-transition so it glides rather than slides
  tgt.cam.y += Math.sin(t * Math.PI) * 0.9;
  tgt.fog.lerpColors(A.fog, B.fog, t);
  tgt.hemiC.lerpColors(A.hemi[0], B.hemi[0], t); tgt.moonC.lerpColors(A.moon[0], B.moon[0], t);
  tgt.keyC.lerpColors(A.key[0], B.key[0], t); tgt.keyP.fromArray(A.key[2]).lerp(new V3(...B.key[2]), t);
  tgt.warmC.lerpColors(A.warm[0], B.warm[0], t); tgt.warmP.fromArray(A.warm[2]).lerp(new V3(...B.warm[2]), t);
  return {
    fogD: lerp(A.fogD, B.fogD, t), hemiI: lerp(A.hemi[1], B.hemi[1], t), moonI: lerp(A.moon[1], B.moon[1], t), keyI: lerp(A.key[1], B.key[1], t), warmI: lerp(A.warm[1], B.warm[1], t),
    rain: lerp(A.rain, B.rain, t), petals: lerp(A.petals, B.petals, t), dust: lerp(A.dust, B.dust, t), exp: lerp(A.exp, B.exp, t), roll: lerp(A.roll || 0, B.roll || 0, t),
  };
}

/* ---------- loop ---------- */
const clock = new THREE.Clock();
let time = 0, first = true, hallHidden = false;
const bgColor = scene.background;
const ptr = { x: 0, y: 0 };
let perfAcc = 0, perfN = 0, raises = 0;
function adapt(raw) {
  if (document.hidden || raw > 0.5) return;
  perfAcc += raw; perfN++;
  if (perfN < 45) return;
  const avg = perfAcc / perfN; perfAcc = 0; perfN = 0;
  let next = pr;
  if (avg > 1 / 42 && pr > PR_MIN) next = Math.max(PR_MIN, pr - 0.12);
  else if (avg < 1 / 58 && pr < PR_MAX && raises < 4) { next = Math.min(PR_MAX, pr + 0.1); raises++; }
  if (next !== pr) { pr = next; renderer.setPixelRatio(pr); resize(); }
}
function frame() {
  const raw = clock.getDelta();
  adapt(raw);
  const dt = Math.min(raw, 0.05);
  time += reduce ? dt * 0.25 : dt;
  const p = LOG.p || 0;
  const s = sample(p);
  const k = first ? 1 : 1 - Math.exp(-dt * (reduce ? 6 : 4.2));
  first = false;
  cur.cam.lerp(tgt.cam, k); cur.look.lerp(tgt.look, k); cur.fog.lerp(tgt.fog, k);
  cur.hemiC.lerp(tgt.hemiC, k); cur.moonC.lerp(tgt.moonC, k); cur.keyC.lerp(tgt.keyC, k); cur.keyP.lerp(tgt.keyP, k); cur.warmC.lerp(tgt.warmC, k); cur.warmP.lerp(tgt.warmP, k);
  for (const n of ['fogD', 'hemiI', 'moonI', 'keyI', 'warmI', 'rain', 'petals', 'dust', 'exp', 'roll']) cur[n] = lerp(cur[n], s[n], k);

  // camera
  ptr.x = lerp(ptr.x, LOG.pointer?.x || 0, 0.04); ptr.y = lerp(ptr.y, LOG.pointer?.y || 0, 0.04);
  const sway = reduce ? 0 : 1;
  camera.position.set(cur.cam.x + Math.sin(time * 0.21) * 0.18 * sway + ptr.x * 0.6 * sway, cur.cam.y + Math.sin(time * 0.17) * 0.1 * sway - ptr.y * 0.3 * sway, cur.cam.z);
  camera.lookAt(cur.look);
  camera.rotation.z += cur.roll + Math.sin(time * 0.13) * 0.004 * sway;

  // atmosphere: the hall sinks into fog after the opening, then only particles float over the photos
  const dissolve = Math.max(0, Math.min(1, (p - 0.18) / 0.32));
  const photoMode = p > 0.5;
  if (photoMode !== hallHidden) {
    hallHidden = photoMode;
    hall.forEach((o) => { o.visible = !photoMode; });
    scene.background = photoMode ? null : bgColor;
  }
  scene.fog.color.copy(cur.fog);
  scene.fog.density = photoMode ? 0.012 : cur.fogD + dissolve * dissolve * 0.35;
  bgColor.copy(cur.fog);
  hazeMat.color.copy(cur.fog).offsetHSL(0, 0, 0.12);
  if (photoMode) { renderer.toneMappingExposure = 1.2; }
  if (!photoMode) renderer.toneMappingExposure = cur.exp;
  hemi.color.copy(cur.hemiC); hemi.intensity = cur.hemiI;
  moonLight.color.copy(cur.moonC); moonLight.intensity = cur.moonI;
  moonLight.position.set(camera.position.x - 30, 30, camera.position.z - 6); moonLight.target.position.set(camera.position.x, 0, camera.position.z - 12);
  key.color.copy(cur.keyC); key.intensity = cur.keyI; key.position.copy(cur.keyP);
  const flick = reduce ? 1 : 1 + 0.08 * Math.sin(time * 9.3) + 0.05 * Math.sin(time * 17.1);
  warm.color.copy(cur.warmC); warm.intensity = cur.warmI * flick; warm.position.copy(cur.warmP);

  // the final doors open during the afterword
  const open = Math.max(0, Math.min(1, p - 6));
  doors.forEach(({ hinge, side }) => { hinge.rotation.y = side * ease(open) * 0.75; });
  doorLight.intensity = 30 + ease(open) * 600;

  // shader uniforms
  flameMat.uniforms.uTime.value = time; haloMat.uniforms.uTime.value = time;
  flameMat.uniforms.uFogD.value = haloMat.uniforms.uFogD.value = cur.fogD;
  dust.uniforms.uTime.value = time; dust.uniforms.uCamZ.value = camera.position.z; dust.uniforms.uOpacity.value = cur.dust;
  rain.uniforms.uTime.value = time; rain.uniforms.uCamZ.value = camera.position.z; rain.uniforms.uOpacity.value = cur.rain * 0.5;

  // petals
  petals.mat.opacity = cur.petals; petals.m.visible = cur.petals > 0.02;
  if (petals.m.visible) {
    const cz = camera.position.z;
    petals.data.forEach((d, i) => {
      d.y -= d.vy * dt * (reduce ? 0.3 : 1); d.x += Math.sin(time * 0.5 + i) * 0.004 + d.vx * dt;
      if (d.y < 0) { d.y = 13; d.x = R(-7, 7); }
      if (d.z > cz - 2.5) d.z -= 40; else if (d.z < cz - 42.5) d.z += 40; // never right in front of the lens
      dummy.position.set(d.x, d.y, d.z); dummy.rotation.set(d.rx + time * d.sx * 0.4, d.ry + time * d.sy * 0.3, 0); dummy.scale.setScalar(d.s);
      dummy.updateMatrix(); petals.m.setMatrixAt(i, dummy.matrix);
    });
    petals.m.instanceMatrix.needsUpdate = true;
  }
  // floating papers in the ballroom
  if (!photoMode && Math.abs(camera.position.z + 138) < 40) {
    floatPapers.data.forEach((d, i) => {
      const y = d.y + Math.sin(time * d.s + d.a) * 0.6;
      dummy.position.set(d.x + Math.sin(time * 0.2 + d.a) * 0.4, y, d.z); dummy.rotation.set(Math.sin(time * 0.3 + d.a) * 1.2, time * 0.15 * d.s + d.a, Math.cos(time * 0.25 + d.a) * 0.6); dummy.scale.setScalar(1);
      dummy.updateMatrix(); floatPapers.m.setMatrixAt(i, dummy.matrix);
    });
    floatPapers.m.instanceMatrix.needsUpdate = true;
  }
  if (!reduce && !photoMode) chandeliers.forEach((c, i) => { c.rotation.y = Math.sin(time * 0.08 + i) * 0.15; });

  renderer.render(scene, camera);
  if (!root.classList.contains('world-ready')) { root.classList.add('world-ready'); root.classList.remove('no-webgl'); }
  requestAnimationFrame(frame);
}

function resize() {
  camera.aspect = innerWidth / innerHeight; camera.fov = innerWidth < 700 ? 62 : 50; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
  const sc = renderer.getPixelRatio() * innerHeight / 2;
  flameMat.uniforms.uScale.value = haloMat.uniforms.uScale.value = dust.uniforms.uScale.value = sc;
}
addEventListener('resize', resize);canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); root.classList.add('no-webgl'); });
frame();

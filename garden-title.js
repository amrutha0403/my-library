/* Garden title — the library's heading drawn as serif letters with roses grown from each glyph's outline.
   Ported from TYPE GARDEN. Click the heading to rename it; the garden regrows from the new words. */
(() => {
  'use strict';
  const FONT = { family: 'Playfair Display', style: 'italic', weight: 600 };
  const PAL = { petal: ['#FFB3C7', '#E0607E', '#8E1B3F'], stem: '#3E7C62', line: '#FFE3EC', type: '#F6E9EE' };
  const GROW_MS = 1100, TAU = Math.PI * 2;
  const TRACKING = -0.06;
  const FLOWER_RATE = 0.35;  // share of letters that get a rose (0–1); the rest grow just a stem and leaves   // letter spacing as a fraction of font size (negative = tighter)
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const h1 = document.getElementById('libTitle');
  const canvas = document.getElementById('titleGarden');
  if (!h1 || !canvas) return;
  const ctx = canvas.getContext('2d');
  const fontFor = s => `${FONT.style} ${FONT.weight} ${s.toFixed(2)}px "${FONT.family}", Georgia, serif`;

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const c01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const easeOutBack = t => { const c1 = 1.55, c3 = c1 + 1, u = t - 1; return 1 + c3 * u * u * u + c1 * u * u; };
  const easeOutCubic = t => 1 - (1 - t) ** 3;
  function rng32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function seedFor(i) { let h = Math.imul(i + 7, 2654435761) ^ 0x9E3779B9; h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return (h ^ h >>> 16) >>> 0; }

  /* ---------- glyph outline sampling ---------- */
  const scratch = document.createElement('canvas');
  const sctx = scratch.getContext('2d', { willReadFrequently: true });
  const cache = new Map();
  function analyze(ch, sz) {
    const key = sz.toFixed(2) + '|' + ch;
    if (cache.has(key)) return cache.get(key);
    sctx.font = fontFor(sz);
    const A = { adv: sctx.measureText(ch).width, n: 0, edges: null, top: 0, bottom: 0, left: 0, right: 0, topX: 0 };
    if (ch.trim()) {
      const pad = Math.ceil(sz * .45), base = Math.ceil(sz * 1.15), w = Math.ceil(A.adv + pad * 2), h = Math.ceil(sz * 1.65);
      scratch.width = w; scratch.height = h;
      sctx.font = fontFor(sz); sctx.fillStyle = '#000'; sctx.fillText(ch, pad, base);
      const data = sctx.getImageData(0, 0, w, h).data, step = Math.max(1, Math.round(sz / 60)), gw = Math.ceil(w / step), gh = Math.ceil(h / step);
      const grid = new Uint8Array(gw * gh);
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) grid[y * gw + x] = data[((y * step) * w + x * step) * 4 + 3] > 100 ? 1 : 0;
      const pts = []; let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity, topX = 0;
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        const i = y * gw + x; if (!grid[i]) continue;
        const px = x * step - pad, py = y * step - base;
        if (py < top) { top = py; topX = px; } if (py > bottom) bottom = py; if (px < left) left = px; if (px > right) right = px;
        if (x === 0 || y === 0 || x === gw - 1 || y === gh - 1 || !grid[i - 1] || !grid[i + 1] || !grid[i - gw] || !grid[i + gw]) pts.push(px, py);
      }
      if (pts.length) Object.assign(A, { edges: new Float32Array(pts), n: pts.length / 2, top, bottom, left, right, topX });
    }
    cache.set(key, A);
    return A;
  }

  /* ---------- plant geometry ---------- */
  const LEAF = (() => {
    const K = 14, a = new Float32Array(K * 4);
    for (let i = 0; i < K; i++) { const t = i / (K - 1); a[i * 2] = t; a[i * 2 + 1] = -.5 * Math.sin(Math.PI * t ** .7); }
    for (let i = 0; i < K; i++) { const j = K + i, s = K - 1 - i; a[j * 2] = a[s * 2]; a[j * 2 + 1] = -a[s * 2 + 1]; }
    return a;
  })();
  function band(rng, R, ey, rot, n, amp, ox, oy) {
    const K = 44, a = new Float32Array(K * 2), ph = rng() * TAU, ph2 = rng() * TAU, cr = Math.cos(rot), sr = Math.sin(rot);
    for (let i = 0; i < K; i++) {
      const th = i / K * TAU, r = R * (1 - amp + 2 * amp * Math.abs(Math.sin(n * th / 2 + ph)) ** .55 + .05 * Math.sin(3 * th + ph2));
      const x = ox + r * Math.cos(th), y = oy + r * Math.sin(th) * ey;
      a[i * 2] = x * cr - y * sr; a[i * 2 + 1] = x * sr + y * cr;
    }
    return a;
  }
  function flower(rng, x, y, R, front, delay) {
    const rot = (rng() - .5) * 1.2, ey = .76 + rng() * .16, hx = (rng() - .5) * R * .12, hy = -R * (.06 + rng() * .08);
    const bands = [
      band(rng, R, ey, rot, 5 + (rng() * 3 | 0), .13 + rng() * .05, 0, 0),
      band(rng, R * (.64 + rng() * .08), ey, rot + (rng() - .5) * .5, 4 + (rng() * 3 | 0), .12 + rng() * .04, hx * .5, hy * .5),
      band(rng, R * (.34 + rng() * .07), ey, rot + (rng() - .5) * .8, 3 + (rng() * 2 | 0), .1 + rng() * .04, hx, hy),
    ];
    const S = 40, sp = new Float32Array(S * 2), turns = 2.1 + rng() * .6, rh = R * .34, ph = rng() * TAU, cr = Math.cos(rot), sr = Math.sin(rot);
    for (let i = 0; i < S; i++) {
      const t = i / (S - 1), th = ph + t * turns * TAU, r = rh * .85 * t, px = hx + r * Math.cos(th), py = hy + r * Math.sin(th) * ey;
      sp[i * 2] = px * cr - py * sr; sp[i * 2 + 1] = px * sr + py * cr;
    }
    return { x, y, R, front, delay, bands, spiral: sp };
  }
  function pick(A, rng, yMin, yMax, avoid, minD) {
    for (let t = 0; t < 80; t++) {
      const i = (rng() * A.n) | 0, x = A.edges[i * 2], y = A.edges[i * 2 + 1];
      if (y < yMin || y > yMax) continue;
      let ok = true; for (let k = 0; k < avoid.length; k += 2) if (Math.hypot(x - avoid[k], y - avoid[k + 1]) < minD) { ok = false; break; }
      if (ok) return [x, y];
    }
    return null;
  }
  function buildGeo(ch, seed, sz) {
    const A = analyze(ch, sz); if (!A.n) return null;
    const rng = rng32(seed), h = A.bottom - A.top, small = h < sz * .3;
    const geo = { rootX: (A.left + A.right) / 2 + (rng() - .5) * Math.min(A.right - A.left, sz * .3) * .5, rootY: sz * .035, stems: [] };
    // fewer flowers than the toy so a long heading stays readable
    const anchors = [], main = pick(A, rng, A.top, A.top + h * .28, anchors, 0) || [A.topX, A.top];
    anchors.push(...main);
    const hasRose = !small && rng() < FLOWER_RATE;
    if (small) anchors.length = 0;   // commas and dots stay bare
    const RAD = [[.11, .05], [.07, .035]], DELAY = [.4, .52];
    for (let j = 0; j < anchors.length / 2; j++) {
      const tx = anchors[j * 2], ty = anchors[j * 2 + 1], rx = geo.rootX + (rng() - .5) * sz * .12, ry = geo.rootY;
      const dx = tx - rx, dy = ty - ry, len = Math.hypot(dx, dy) || 1, bend = (rng() - .5) * .5 * len;
      const st = { rx, ry, tx, ty, cx: (rx + tx) / 2 - dy / len * bend, cy: (ry + ty) / 2 + dx / len * bend, w: sz * (j ? .026 : .036), delay: DELAY[j], leaves: [] };
      const nl = j === 0 ? 2 : (rng() < .6 ? 1 : 0); let side = rng() < .5 ? -1 : 1;
      for (let q = 0; q < nl; q++) { const ll = sz * (.14 + rng() * .07) * (j ? .72 : 1); st.leaves.push({ t: .22 + q * .25 + rng() * .08, side, len: ll, wid: ll * (.38 + rng() * .12), ang: .55 + rng() * .35 }); side = -side; }
      st.flower = hasRose && flower(rng, tx, ty, sz * (RAD[j][0] + rng() * RAD[j][1]) * (small ? .6 : 1), j === 0 ? true : rng() < .5, DELAY[j]);
      geo.stems.push(st);
    }
    return geo.stems.length ? geo : null;
  }

  /* ---------- layout ---------- */
  let W = 0, H = 0, dpr = 1, size = 80, letters = [], born0 = 0, pointerX = null, pointerY = null;
  function build(text, regrow) {
    const wrapW = Math.min(canvas.parentElement.clientWidth, 1100);
    size = clamp(innerWidth * .075, 38, 96);
    let lines;
    for (let attempt = 0; attempt < 10; attempt++) {
      lines = wrapText(text, wrapW * .94);
      if (lines.length <= 3) break;
      size *= .88;
    }
    const lh = size * 1.32, topRoom = size * .42;
    W = wrapW; H = Math.ceil(topRoom + lines.length * lh + size * .25);
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    letters = []; let gi = 0;
    lines.forEach((ln, k) => {
      const lw = [...ln].reduce((s, ch) => s + analyze(ch, size).adv + size * TRACKING, 0) - size * TRACKING;
      let x = (W - lw) / 2; const y = topRoom + k * lh + size * .95;
      for (const ch of ln) {
        letters.push({ ch, x, y, line: k, i: gi, geo: ch === ' ' ? null : buildGeo(ch, seedFor(gi), size) });
        x += analyze(ch, size).adv + size * TRACKING; gi++;
      }
    });
    if (regrow) born0 = performance.now();
    start();
  }
  function wrapText(text, maxW) {
    const words = text.split(/\s+/).filter(Boolean), lines = []; let cur = '';
    const width = s => [...s].reduce((a, ch) => a + analyze(ch, size).adv + size * TRACKING, 0);
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (cur && width(t) > maxW) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }

  /* ---------- drawing ---------- */
  const QP = { x: 0, y: 0, dx: 0, dy: 0 };
  function quadAt(x0, y0, cx, cy, x1, y1, t) {
    const u = 1 - t;
    QP.x = u * u * x0 + 2 * u * t * cx + t * t * x1; QP.y = u * u * y0 + 2 * u * t * cy + t * t * y1;
    QP.dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx); QP.dy = 2 * u * (cy - y0) + 2 * t * (y1 - cy);
  }
  function stem(x0, y0, cx, cy, x1, y1, p, w0) {
    if (p <= 0) return;
    ctx.strokeStyle = PAL.stem; ctx.lineCap = 'round';
    let px = x0, py = y0;
    for (let i = 1; i <= 12; i++) {
      quadAt(x0, y0, cx, cy, x1, y1, p * i / 12);
      ctx.lineWidth = w0 * (1 - .72 * (i - .5) / 12);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(QP.x, QP.y); ctx.stroke();
      px = QP.x; py = QP.y;
    }
  }
  function leaf(x, y, ang, len, wid, k) {
    if (k <= .01) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    const lx = len * k, ly = wid * k;
    ctx.beginPath(); ctx.moveTo(LEAF[0] * lx, LEAF[1] * ly);
    for (let i = 2; i < LEAF.length; i += 2) ctx.lineTo(LEAF[i] * lx, LEAF[i + 1] * ly);
    ctx.closePath(); ctx.fillStyle = PAL.stem; ctx.fill();
    ctx.globalAlpha = .4; ctx.beginPath(); ctx.moveTo(lx * .06, 0); ctx.quadraticCurveTo(lx * .45, ly * .06, lx * .82, 0);
    ctx.strokeStyle = PAL.line; ctx.lineWidth = Math.max(.6, size * .006); ctx.stroke();
    ctx.restore();
  }
  function rose(f, k) {
    if (k <= .02) return;
    ctx.save(); ctx.translate(f.x, f.y); ctx.scale(k, k);
    const lw = Math.max(.7, size * .007) / k;
    for (let b = 0; b < 3; b++) {
      const B = f.bands[b];
      ctx.beginPath(); ctx.moveTo(B[0], B[1]);
      for (let i = 2; i < B.length; i += 2) ctx.lineTo(B[i], B[i + 1]);
      ctx.closePath(); ctx.fillStyle = PAL.petal[b]; ctx.fill();
      if (b < 2) { ctx.globalAlpha = .35; ctx.strokeStyle = PAL.line; ctx.lineWidth = lw; ctx.stroke(); ctx.globalAlpha = 1; }
    }
    const S = f.spiral; ctx.beginPath(); ctx.moveTo(S[0], S[1]);
    for (let i = 2; i < S.length; i += 2) ctx.lineTo(S[i], S[i + 1]);
    ctx.strokeStyle = PAL.line; ctx.lineWidth = lw * 1.25; ctx.lineCap = 'round'; ctx.stroke();
    ctx.restore();
  }
  function growthOf(L, now) { return REDUCED ? 1 : (now - born0 - 250 - L.i * 45) / GROW_MS; }
  function swayOf(L, now) {
    if (REDUCED || !L.geo) return 0;
    let s = .035 * Math.sin(now / 1000 * TAU / 3.4 + L.i * .5);
    if (pointerX !== null) {   // brush the heading with the cursor and the flowers lean away
      const dx = (L.x + L.geo.rootX - pointerX) / (size * .9), dy = (L.y - size * .4 - pointerY) / (size * 1.2);
      s += .2 * Math.exp(-dx * dx - dy * dy) * Math.sign(dx || 1);
    }
    return s * c01(growthOf(L, now) - .6);
  }
  function plant(L, pass, now) {
    const g = c01(growthOf(L, now)); if (!L.geo || g <= 0) return;
    const geo = L.geo;
    ctx.save(); ctx.translate(L.x + geo.rootX, L.y + geo.rootY); ctx.rotate(swayOf(L, now)); ctx.translate(-geo.rootX, -geo.rootY);
    for (const st of geo.stems) {
      const sp = easeOutCubic(c01(g / (st.delay + .08))), fk = easeOutBack(c01((g - st.delay) / (1 - st.delay)));
      if (pass === 0) {
        stem(st.rx, st.ry, st.cx, st.cy, st.tx, st.ty, sp, st.w);
        for (const lf of st.leaves) {
          if (sp <= lf.t) continue;
          quadAt(st.rx, st.ry, st.cx, st.cy, st.tx, st.ty, lf.t);
          leaf(QP.x, QP.y, Math.atan2(QP.dy, QP.dx) + lf.side * lf.ang, lf.len, lf.wid * lf.side, easeOutBack(c01((sp - lf.t) / .3)));
        }
        if (st.flower && !st.flower.front) rose(st.flower, fk);
      } else if (st.flower && st.flower.front) rose(st.flower, fk);
    }
    ctx.restore();
  }
  function runners(now) {
    for (let k = 0; k < letters.length - 1; k++) {
      const a = letters[k], b = letters[k + 1];
      if (!a.geo || !b.geo || a.line !== b.line) continue;
      const rp = easeOutCubic(c01(c01(growthOf(b, now)) / .55)); if (rp <= 0) continue;
      const x0 = a.x + a.geo.rootX, y0 = a.y + a.geo.rootY, x1 = b.x + b.geo.rootX, y1 = b.y + b.geo.rootY;
      const cx = (x0 + x1) / 2, cy = Math.max(y0, y1) + size * (.08 + (a.i % 5) * .01);
      stem(x0, y0, cx, cy, x1, y1, rp, size * .02);
    }
  }
  function draw(now) {
    ctx.clearRect(0, 0, W, H);
    runners(now);
    for (const L of letters) plant(L, 0, now);
    ctx.font = fontFor(size); ctx.fillStyle = PAL.type; ctx.textBaseline = 'alphabetic';
    for (const L of letters) {
      if (L.ch === ' ') continue;
      const g = growthOf(L, now); ctx.globalAlpha = REDUCED ? 1 : c01(g * 5);
      ctx.fillText(L.ch, L.x, L.y);
    }
    ctx.globalAlpha = 1;
    for (const L of letters) plant(L, 2, now);
  }

  /* ---------- loop: runs only while the heading is on screen ---------- */
  let raf = 0, visible = true;
  function frame(now) { draw(now); raf = (visible && !document.hidden && !REDUCED) ? requestAnimationFrame(frame) : 0; }
  function start() { if (!raf) raf = requestAnimationFrame(frame); }
  new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible) start(); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  canvas.addEventListener('pointermove', e => { const r = canvas.getBoundingClientRect(); pointerX = e.clientX - r.left; pointerY = e.clientY - r.top; });
  canvas.addEventListener('pointerleave', () => { pointerX = pointerY = null; });

  /* ---------- editing: click the garden to rename, it regrows on save ---------- */
  const show = editing => { h1.classList.toggle('editing', editing); canvas.hidden = editing; };
  canvas.addEventListener('click', () => {
    show(true); h1.focus();
    const r = document.createRange(); r.selectNodeContents(h1); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  h1.addEventListener('blur', () => setTimeout(() => { show(false); build(h1.textContent.trim(), true); }));   // after app.js saves it

  let lastW = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== lastW) { lastW = innerWidth; build(h1.textContent.trim(), false); } });

  Promise.race([
    Promise.all([document.fonts.load(fontFor(64)), document.fonts.ready]),
    new Promise(r => setTimeout(r, 3000)),
  ]).finally(() => { h1.classList.add('garden-on'); show(false); build(h1.textContent.trim(), true); });
})();

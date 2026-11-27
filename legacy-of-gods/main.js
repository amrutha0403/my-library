/* Legacy of Gods — scroll engine, reveals, navigation, cursor, dossier.
   Publishes window.LOG = { p, active } for the WebGL world (world.js). */
(() => {
  'use strict';
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  const LOG = (window.LOG = { p: 0, active: 'hero', pointer: { x: 0, y: 0 } });

  /* ---------- WebGL availability / fallback ---------- */
  const probe = document.createElement('canvas');
  const hasGL = !!(window.WebGLRenderingContext && (probe.getContext('webgl2') || probe.getContext('webgl')));
  if (!hasGL) root.classList.add('no-webgl');
  setTimeout(() => { if (!root.classList.contains('world-ready')) root.classList.add('no-webgl'); }, 9000);

  /* ---------- split headings into words ---------- */
  document.querySelectorAll('[data-split]').forEach((el) => {
    let i = 0;
    const wrap = (node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.append(' '); return; }
            const w = document.createElement('span'); w.className = 'w';
            const s = document.createElement('span'); s.textContent = part; s.style.setProperty('--i', i++);
            w.append(s); frag.append(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1) wrap(n);
      });
    };
    el.setAttribute('aria-label', el.textContent.trim());
    wrap(el);
    el.querySelectorAll('.w').forEach((w) => w.setAttribute('aria-hidden', 'true'));
  });

  /* stagger supporting elements inside each section */
  document.querySelectorAll('section, .foot').forEach((sec) => {
    sec.querySelectorAll('[data-reveal]').forEach((el, i) => el.style.setProperty('--d', i));
  });

  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { threshold: 0.2, rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('[data-split], [data-reveal]').forEach((el) => io.observe(el));

  /* ---------- foreground layers (procedural) ---------- */
  const rnd = (() => { let s = 1337; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const R = (a, b) => a + (b - a) * rnd();

  function roseSVG(cls) {
    const W = 520, H = 460; let out = '';
    for (let k = 0; k < 5; k++) {
      const x0 = R(10, 260), hx = x0 + R(-40, 90), hy = H - R(150, 400), w = R(3, 6);
      out += `<path d="M${x0} ${H + 10} C ${x0 + R(-50, 50)} ${H - 120}, ${hx + R(-60, 60)} ${hy + 140}, ${hx} ${hy + 18}" stroke="#0d0607" stroke-width="${w}" fill="none"/>`;
      for (let l = 0; l < 3; l++) {
        const t = R(.2, .8), lx = x0 + (hx - x0) * t + R(-10, 10), ly = H - (H - hy) * t, a = R(-70, 70);
        out += `<ellipse cx="${lx + 16}" cy="${ly}" rx="22" ry="8" fill="#0c0708" transform="rotate(${a} ${lx} ${ly})"/>`;
      }
      const s = R(.8, 1.35);
      out += `<g transform="translate(${hx} ${hy}) scale(${s})">`;
      for (let j = 13; j >= 0; j--) {
        const rx = 7 + j * 2.1, c = j > 9 ? '#2a0810' : j > 4 ? '#3f0d18' : '#5a1322';
        out += `<ellipse rx="${rx}" ry="${rx * .66}" cx="${Math.cos(j) * 2}" cy="${Math.sin(j) * 2}" fill="${c}" stroke="#13040a" stroke-width="1.2" transform="rotate(${j * 47})"/>`;
      }
      out += '</g>';
    }
    for (let p = 0; p < 8; p++) out += `<ellipse cx="${R(0, W)}" cy="${R(H - 60, H)}" rx="${R(6, 11)}" ry="${R(3, 6)}" fill="#3a0b15" transform="rotate(${R(0, 180)} 0 0)"/>`;
    return `<svg class="${cls}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMax meet">${out}</svg>`;
  }
  const roses = document.querySelector('.fg-roses');
  if (roses) roses.innerHTML = roseSVG('l') + roseSVG('r');

  const rain = document.querySelector('.fg-rain');
  if (rain) {
    let h = '';
    for (let i = 0; i < 46; i++) h += `<i style="left:${R(0, 100)}%;top:${R(-20, 80)}%;height:${R(40, 120)}px;animation-duration:${R(.55, 1.1)}s;animation-delay:-${R(0, 2)}s;opacity:${R(.3, .9)}"></i>`;
    for (let i = 0; i < 30; i++) { const s = R(4, 14); h += `<b style="left:${R(0, 100)}%;bottom:${R(0, 60)}%;width:${s}px;height:${s * R(1, 1.4)}px"></b>`; }
    rain.innerHTML = h;
  }
  const city = document.querySelector('.fg-city');
  if (city) {
    let h = '';
    for (let i = 0; i < 18; i++) { const s = R(10, 40); const c = rnd() > .5 ? '173,40,50' : '232,210,170'; h += `<span style="left:${R(0, 100)}%;bottom:${R(2, 16)}%;width:${s}px;height:${s}px;background:rgba(${c},.7)"></span>`; }
    city.innerHTML = h;
  }
  const papers = document.querySelector('.fg-papers');
  if (papers) {
    let h = '';
    [[-2, 8, -18, 2], [8, -10, 12, 6], [78, 4, 22, 3], [88, 26, -9, 8], [16, 34, 34, 10]].forEach(([x, y, r, b]) => {
      h += `<div style="left:${x}%;bottom:${y}%;rotate:${r}deg;filter:blur(${b}px);animation-delay:-${R(0, 10)}s"></div>`;
    });
    papers.innerHTML = h;
  }

  /* ---------- scroll engine ---------- */
  const sections = [...document.querySelectorAll('main > section[data-sec]')];
  const names = sections.map((s) => s.dataset.sec);
  const navLinks = [...document.querySelectorAll('.nav-links a, .rail a')];
  const fgLayers = [...document.querySelectorAll('.fg-layer')];
  const backdrops = [...document.querySelectorAll('.bd')];
  let lastBd = null;
  const heroImg = document.querySelector('.hero-bg img');
  const numerals = sections.map((s) => s.querySelector('.numeral'));
  const railNum = document.getElementById('railNum');
  let stops = [];

  function measure() {
    const max = document.documentElement.scrollHeight - innerHeight;
    stops = sections.map((s, i) => {
      const top = s.getBoundingClientRect().top + scrollY;
      const hold = Math.max(0, s.offsetHeight - innerHeight);
      if (i === 0) return 0;
      // the moment the section is centred / fully pinned
      const c = top + (hold > 0 ? hold * 0.5 : (s.offsetHeight - innerHeight) / 2);
      return Math.min(Math.max(c, 0), max);
    });
  }

  let lastActive = '';
  function update() {
    const y = scrollY;
    let p = 0;
    for (let i = 0; i < stops.length - 1; i++) {
      if (y >= stops[i]) p = i + Math.min(1, (y - stops[i]) / Math.max(1, stops[i + 1] - stops[i]));
    }
    if (y >= stops[stops.length - 1]) p = stops.length - 1;
    LOG.p = p;
    const idx = Math.min(names.length - 1, Math.round(p));
    const name = names[idx];
    // parallax: write transforms straight onto the few moving elements (no page-wide restyle)
    const lp = p - idx;
    if (!reduce) {
      if (p < 1.2) heroImg.style.transform = `scale(${(1.06 - Math.min(1, p) * 0.06).toFixed(4)})`;
      fgLayers.forEach((l) => { if (l.classList.contains('on')) l.style.setProperty('--y', (lp * -36).toFixed(1) + 'px'); });
      const num = numerals[idx];
      if (num) num.style.transform = `translate3d(0, ${(lp * 60).toFixed(1)}px, 0)`;
    }
    // photo backdrop: first image as the chapter arrives, second once it is past centre
    const set = backdrops.filter((b) => b.dataset.sec === name);
    const bd = set.length > 1 && p - idx > 0.12 ? set[1] : set[0] || null;
    if (bd !== lastBd) { backdrops.forEach((b) => b.classList.toggle('on', b === bd)); lastBd = bd; }
    if (name !== lastActive) {
      lastActive = name; LOG.active = name; root.dataset.active = name;
      navLinks.forEach((a) => {
        const on = a.dataset.sec === name;
        a.classList.toggle('active', on);
        if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
      fgLayers.forEach((l) => l.classList.toggle('on', l.dataset.for.split(' ').includes(name)));
      railNum.textContent = String(Math.min(6, Math.max(0, idx))).padStart(2, '0');
    }
  }
  let ticking = false;
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; update(); }); } }, { passive: true });
  addEventListener('resize', () => { measure(); update(); });
  addEventListener('load', () => {
    measure(); update();
    // decode every chapter photo ahead of time so the first crossfade never stalls
    const warm = () => backdrops.forEach((b) => { const img = b.querySelector('img'); img.loading = 'eager'; img.decode?.().catch(() => {}); });
    if (window.requestIdleCallback) requestIdleCallback(warm, { timeout: 1500 }); else setTimeout(warm, 600);
  });
  measure(); update();

  /* ---------- eased wheel scrolling (mouse/trackpad on desktop only) ---------- */
  if (fine && !reduce) {
    let target = scrollY, curY = scrollY, running = false, last = 0;
    const maxY = () => document.documentElement.scrollHeight - innerHeight;
    const step = (t) => {
      const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016); last = t;
      curY += (target - curY) * (1 - Math.exp(-dt * 9));
      if (Math.abs(target - curY) < 0.4) { curY = target; running = false; last = 0; }
      scrollTo({ top: curY, behavior: 'instant' });
      if (running) requestAnimationFrame(step);
    };
    addEventListener('wheel', (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (document.getElementById('dossier').open || document.getElementById('navLinks').classList.contains('open')) return;
      e.preventDefault();
      const d = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
      if (!running) { target = curY = scrollY; }
      target = Math.max(0, Math.min(maxY(), target + d));
      if (!running) { running = true; requestAnimationFrame(step); }
    }, { passive: false });
    // keyboard, scrollbar or anchor scrolling takes over cleanly
    addEventListener('keydown', () => { running = false; }, { passive: true });
    addEventListener('pointerdown', () => { running = false; }, { passive: true });
  }

  /* ---------- anchors & mobile menu ---------- */
  const menuBtn = document.querySelector('.menu-btn');
  const menu = document.getElementById('navLinks');
  function closeMenu() { menu.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); menuBtn.firstElementChild.textContent = 'Menu'; }
  menuBtn.addEventListener('click', () => {
    const open = !menu.classList.contains('open');
    menu.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.firstElementChild.textContent = open ? 'Close' : 'Menu';
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.classList.contains('open')) { closeMenu(); menuBtn.focus(); } });

  // Nav jumps: the browser's own smooth scroll crawls through ~10k px of chapters (2-4s),
  // flashing every book on the way and letting a second click land on the wrong one.
  // Instead: cut to just short of the target, then glide the last stretch in a fixed time.
  let jumpId = 0;
  const stopJump = () => { cancelAnimationFrame(jumpId); jumpId = 0; };
  ['wheel', 'touchstart', 'keydown'].forEach((ev) => addEventListener(ev, stopJump, { passive: true }));
  function glideTo(target) {
    stopJump();
    const lead = innerHeight * 0.9;
    let from = scrollY;
    if (Math.abs(target - from) > lead) { from = target - Math.sign(target - from) * lead; scrollTo({ top: from, behavior: 'instant' }); }
    const dist = target - from, dur = 750, t0 = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      scrollTo({ top: from + dist * ease(k), behavior: 'instant' });
      jumpId = k < 1 ? requestAnimationFrame(step) : 0;
    };
    jumpId = requestAnimationFrame(step);
  }
  function goTo(id, instant) {
    measure();
    const i = names.indexOf(id === 'top' ? 'hero' : id);
    const target = i >= 0 ? stops[i] : (document.getElementById(id)?.getBoundingClientRect().top + scrollY || 0);
    if (reduce || instant) { stopJump(); scrollTo({ top: target, behavior: 'instant' }); } else glideTo(target);
    history.replaceState(null, '', id === 'top' ? location.pathname : '#' + id);
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href').slice(1);
    if (!id) return;
    e.preventDefault();
    closeMenu();
    if (dialog.open) dialog.close();
    goTo(id);
  });
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const jumpToHash = () => { if (location.hash.length > 1) { measure(); goTo(location.hash.slice(1), true); update(); } };
  jumpToHash();
  addEventListener('load', () => setTimeout(jumpToHash, 60));

  /* ---------- dossier ---------- */
  const BOOKS = {
    malice: { n: '01', vol: 'Book One', t: 'God <em>of</em> Malice', pair: 'Killian Carson × Glyndon King', img: 'img/god-of-malice.webp', next: 'pain',
      lede: 'The series opens on a campus of old money and older secrets. Killian is all polish on the surface; Glyndon is the one person who sees what moves underneath — and that is exactly what makes her interesting to him.',
      facts: [['World', 'Elite universities on an island, inherited names, private societies'], ['Mood', 'Obsession · dangerous charm · psychological tension'], ['Palette', 'Crimson corridors, storm-grey cliffs, candlelit rooms'], ['Read for', 'A morally grey hero who never pretends to be anything else']],
      note: 'curiosity is a kind of hunger.' },
    pain: { n: '02', vol: 'Book Two', t: 'God <em>of</em> Pain', pair: 'Creighton King × Annika Volkov', img: 'img/god-of-pain.webp', next: 'wrath',
      lede: 'Creighton says very little and feels far more than he shows. Annika has been kept safe her whole life by a family that is anything but. Two opposite temperatures in the same cold building.',
      facts: [['World', 'Quiet corridors, rain on tall windows, a family with long reach'], ['Mood', 'Silence · emotional walls · hidden vulnerability'], ['Palette', 'Moonlit blue, black water, one warm lamp'], ['Read for', 'Sunshine meeting a wall — and the wall giving way']],
      note: 'the quiet ones listen.' },
    wrath: { n: '03', vol: 'Book Three', t: 'God <em>of</em> Wrath', pair: 'Jeremy Volkov × Cecily Knight', img: 'img/god-of-wrath.webp', next: 'ruin',
      lede: 'Jeremy carries the weight and the reputation of the Volkov name. Cecily has opinions, principles and absolutely no interest in being impressed — which is precisely the problem.',
      facts: [['World', 'Penthouse heights, rival families, the price of power'], ['Mood', 'Ambition · rivalry · dangerous attraction'], ['Palette', 'Black marble, burgundy light, a city that never sleeps'], ['Read for', 'A clever heroine who argues back']],
      note: 'every crown has a cost.' },
    ruin: { n: '04', vol: 'Book Four', t: 'God <em>of</em> Ruin', pair: 'Landon King × Mia Sokolov', img: 'img/god-of-ruin.webp', next: 'fury',
      lede: 'Landon is brilliant, theatrical and bored by anyone he can predict. Mia refuses to play the part he writes for her. What follows is less a romance than a match — moves, counter-moves, and pieces sacrificed on purpose.',
      facts: [['World', 'Ballrooms, mirrors, studios full of unfinished things'], ['Mood', 'Chaos · secrets · manipulation'], ['Palette', 'Red-lit rooms, distorted reflections, scattered pages'], ['Read for', 'Two players who are both certain they are winning']],
      note: 'never show your hand.' },
    fury: { n: '05', vol: 'Book Five', t: 'God <em>of</em> Fury', pair: 'Nikolai Sokolov × Brandon King', img: 'img/god-of-fury.webp', next: 'war',
      lede: 'Nikolai is impulse and noise and ink. Brandon is the twin who always behaves, who paints and keeps his edges neat. The story lives in the space between who Brandon has been and who he might be.',
      facts: [['World', 'Rain-dark campus streets, art studios, late nights'], ['Mood', 'Forbidden feelings · identity · vulnerability'], ['Palette', 'Amber streetlight, wet brick, warm candlelight'], ['Read for', 'A slow, careful unravelling of a perfect façade']],
      note: 'you were never the calm one.' },
    war: { n: '06', vol: 'Book Six', t: 'God <em>of</em> War', pair: 'Eli King × Ava Nash', img: 'img/god-of-war.webp', next: 'close',
      lede: 'The eldest King heir is the most controlled of them all — and Ava is the variable his strategies keep failing to account for. The final book draws the six stories into one legacy.',
      facts: [['World', 'Grand staircases, monumental doors, libraries of old leather'], ['Mood', 'Power · conflict · legacy'], ['Palette', 'Antique gold, dark marble, firelight'], ['Read for', 'The culmination of the whole universe']],
      note: 'the last door was always yours.' },
  };
  const dialog = document.getElementById('dossier');
  const $ = (id) => document.getElementById(id);
  let opener = null;
  document.querySelectorAll('.discover').forEach((btn) => btn.addEventListener('click', () => {
    const b = BOOKS[btn.dataset.book]; if (!b) return;
    opener = btn;
    $('dImg').src = b.img; $('dImg').alt = '';
    $('dNum').textContent = b.n; $('dVol').textContent = b.vol;
    $('dTitle').innerHTML = b.t; $('dPair').textContent = b.pair; $('dLede').textContent = b.lede;
    $('dFacts').innerHTML = b.facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    $('dNote').textContent = b.note;
    const nx = $('dNext'); nx.href = '#' + b.next; nx.firstElementChild.textContent = b.next === 'close' ? 'Into the afterlight' : 'Next world';
    dialog.showModal();
    raiseCursor();
  }));
  $('dClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { if (opener) opener.focus({ preventScroll: true }); });

  /* ---------- cover tilt ---------- */
  if (!reduce) document.querySelectorAll('[data-tilt] .frame').forEach((f) => {
    f.addEventListener('pointermove', (e) => {
      const r = f.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      f.style.setProperty('--ry', (x * 9).toFixed(2) + 'deg'); f.style.setProperty('--rx', (-y * 7).toFixed(2) + 'deg');
      f.style.setProperty('--sheen', (100 - (x + .5) * 100).toFixed(1) + '%');
    });
    f.addEventListener('pointerleave', () => { f.style.setProperty('--ry', '0deg'); f.style.setProperty('--rx', '0deg'); f.style.setProperty('--sheen', '100%'); });
  });

  /* the custom cursor rides in the top layer as a popover; re-showing it after the
     modal card opens stacks it above the card */
  const cursorEl = document.querySelector('.cursor');
  const canPopover = typeof cursorEl.showPopover === 'function';
  function raiseCursor() {
    if (!root.classList.contains('has-cursor') || !canPopover) return;
    try { if (cursorEl.matches(':popover-open')) cursorEl.hidePopover(); cursorEl.showPopover(); } catch (e) { /* ignore */ }
  }

  /* ---------- pointer, custom cursor, magnetic ---------- */
  addEventListener('pointermove', (e) => { LOG.pointer.x = e.clientX / innerWidth - .5; LOG.pointer.y = e.clientY / innerHeight - .5; }, { passive: true });
  if (fine && !reduce) {
    root.classList.add('has-cursor');
    if (canPopover) { cursorEl.setAttribute('popover', 'manual'); raiseCursor(); } else root.classList.add('no-popover');
    const cur = cursorEl, dot = cur.querySelector('.c-dot'), ring = cur.querySelector('.c-ring');
    let mx = -100, my = -100, rx = -100, ry = -100;
    addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; cur.classList.toggle('hot', !!e.target.closest('a, button, [data-tilt]')); }, { passive: true });
    addEventListener('pointerdown', () => cur.classList.add('down'));
    addEventListener('pointerup', () => cur.classList.remove('down'));
    document.addEventListener('mouseleave', () => { mx = my = -100; });
    (function loop() {
      rx += (mx - rx) * .16; ry += (my - ry) * .16;
      dot.style.transform = `translate3d(${mx}px, ${my}px, 0)`;
      ring.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
      requestAnimationFrame(loop);
    })();
    document.querySelectorAll('[data-magnetic]').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .22}px, ${(e.clientY - r.top - r.height / 2) * .3}px)`;
      });
      el.addEventListener('pointerleave', () => { el.style.transform = ''; });
      el.style.transition = 'transform .6s cubic-bezier(.19,.8,.2,1), background-color .6s, color .6s, border-color .6s, opacity 1.3s, filter 1.3s';
    });
  }
})();

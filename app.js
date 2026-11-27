/* My Library — a personal PDF bookshelf. Everything is stored locally in IndexedDB. */
'use strict';

const pdfjsLib = window['pdfjs-dist/build/pdf'];
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
function hash(str) { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/* ---------------- settings (localStorage, best effort) ---------------- */
const Settings = {
  get(k, d) { try { const v = localStorage.getItem('shelf.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('shelf.' + k, JSON.stringify(v)); } catch { } },
};

/* ---------------- IndexedDB ---------------- */
const DB = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('my-bookshelf', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('books', { keyPath: 'id' }); r.result.createObjectStore('files'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (store, mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode); const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  };
  return {
    allBooks: () => tx('books', 'readonly', s => s.getAll()),
    putBook: b => tx('books', 'readwrite', s => s.put(b)),
    delBook: id => tx('books', 'readwrite', s => s.delete(id)),
    getFile: id => tx('files', 'readonly', s => s.get(id)),
    putFile: (id, blob) => tx('files', 'readwrite', s => s.put(blob, id)),
    delFile: id => tx('files', 'readwrite', s => s.delete(id)),
  };
})();

/* ---------------- state ---------------- */
const state = {
  books: [],
  filter: 'all',
  query: '',
  view: Settings.get('view', 'spines'),
  sort: Settings.get('sort', 'recent'),
};
const status = b => b.finished ? 'finished' : (b.lastOpened ? 'reading' : 'unread');
const progressOf = b => b.finished ? 1 : (b.lastOpened ? clamp(b.lastPage / b.pages, 0, 1) : 0);

/* ---------------- toast ---------------- */
let toastTimer;
function toast(msg, sticky = false) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

/* ---------------- import ---------------- */
function titleFromFile(name) {
  return name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\s*-\s*/g, ' – ').replace(/\s+/g, ' ').trim() || 'Untitled';
}
function cleanMetaTitle(t) {
  t = (t || '').trim();
  if (t.length < 2 || t.length > 160) return '';
  if (/^(untitled|microsoft word|document\d*|title|slide \d+|powerpoint)/i.test(t)) return '';
  if (/\.(docx?|pdf|tex|indd|pptx?|qxd|rtf|txt)$/i.test(t)) return '';
  return t;
}

/* Spine colour = the cover's most common colour, ignoring black.
   A clearly coloured area wins over plain white/grey paper; a cover that is only black gets a black spine. */
const SPINE_BLACK = '#161416';
function spineColorFrom(source) {
  const W = 48, H = 64;
  const s = document.createElement('canvas'); s.width = W; s.height = H;
  const ctx = s.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data, total = W * H;
  const count = new Uint32Array(512), sr = new Float64Array(512), sg = new Float64Array(512), sb = new Float64Array(512);
  const colourful = new Uint8Array(512);
  let nonBlack = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (Math.max(r, g, b) < 55) continue;                       // black / near-black: ignored
    nonBlack++;
    const k = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5);
    count[k]++; sr[k] += r; sg[k] += g; sb[k] += b;
    const [, sat, l] = rgbToHsl(r, g, b);
    if (sat > 0.25 && l > 0.15 && l < 0.92) colourful[k] = 1;
  }
  if (nonBlack < total * 0.06) return SPINE_BLACK;              // nothing but black (plus a little text)
  let best = -1, bestColour = -1;
  for (let k = 0; k < 512; k++) {
    if (!count[k]) continue;
    if (best < 0 || count[k] > count[best]) best = k;
    if (colourful[k] && (bestColour < 0 || count[k] > count[bestColour])) bestColour = k;
  }
  const k = bestColour >= 0 && count[bestColour] >= total * 0.04 ? bestColour : best;
  const hex = v => Math.round(v / count[k]).toString(16).padStart(2, '0');
  return '#' + hex(sr[k]) + hex(sg[k]) + hex(sb[k]);
}
// up to 6 distinct colours that cover a meaningful part of the cover, most common first (black last, if present)
function coverSwatches(source) {
  const W = 48, H = 64, s = document.createElement('canvas'); s.width = W; s.height = H;
  const ctx = s.getContext('2d', { willReadFrequently: true }); ctx.drawImage(source, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data, total = W * H;
  const count = new Uint32Array(512), sr = new Float64Array(512), sg = new Float64Array(512), sb = new Float64Array(512);
  let dark = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (Math.max(r, g, b) < 55) { dark++; continue; }
    const k = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5); count[k]++; sr[k] += r; sg[k] += g; sb[k] += b;
  }
  const out = [];
  [...count.keys()].filter(k => count[k] >= total * 0.02).sort((a, b) => count[b] - count[a]).forEach(k => {
    const c = [sr[k] / count[k], sg[k] / count[k], sb[k] / count[k]];
    if (out.length < 6 && !out.some(o => Math.hypot(o[0] - c[0], o[1] - c[1], o[2] - c[2]) < 48)) out.push(c);
  });
  const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  const list = out.map(hex);
  if (dark >= total * 0.04 || !list.length) list.push(SPINE_BLACK);
  return list;
}
function readableOn(hexColour) {
  const n = parseInt(hexColour.slice(1), 16), lum = (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#1d1b18' : '#f6efe6';
}
async function ensureSpineColours() {
  let changed = false;
  for (const b of state.books) {
    if (b.spine || !b.cover) continue;
    try {
      const img = new Image(); img.src = b.cover; await img.decode();
      b.spine = spineColorFrom(img); await DB.putBook(b); changed = true;
    } catch { }
  }
  if (changed) render();
}
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b); let h = 0, s = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min; s = l > .5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6;
  }
  return [h * 360, s, l];
}

async function renderCover(pdf) {
  const page = await pdf.getPage(1);
  const v0 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: 420 / v0.width });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return { cover: c.toDataURL('image/jpeg', 0.82), spine: spineColorFrom(c) };
}

async function importFiles(fileList) {
  const files = [...fileList].filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  if (!files.length) { toast('Only PDF files can be added'); return; }
  let added = 0, skipped = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    toast(`Adding ${files.length > 1 ? `${i + 1} of ${files.length} · ` : ''}${f.name}`, true);
    if (state.books.some(b => b.fileName === f.name && b.size === f.size)) { skipped++; continue; }
    let pdf;
    try {
      const buf = await f.arrayBuffer();
      pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      let info = {};
      try { info = (await pdf.getMetadata()).info || {}; } catch { }
      const { cover, spine } = await renderCover(pdf);
      const book = {
        id: uid(), title: cleanMetaTitle(info.Title) || titleFromFile(f.name), author: (info.Author || '').trim().slice(0, 120),
        fileName: f.name, size: f.size, pages: pdf.numPages, cover, spine,
        addedAt: Date.now(), lastOpened: 0, lastPage: 1, finished: false, shelves: [], bookmarks: [],
      };
      await DB.putFile(book.id, f);
      await DB.putBook(book);
      state.books.push(book); added++;
      render();
    } catch (e) {
      console.error(e); toast(`Couldn't read “${f.name}”`); await new Promise(r => setTimeout(r, 1200));
    } finally { pdf?.destroy(); }
  }
  toast(added ? `Added ${added} book${added > 1 ? 's' : ''} to your shelf${skipped ? ` · ${skipped} already there` : ''}` : (skipped ? 'Already on your shelf' : 'Nothing added'));
  try { navigator.storage?.persist?.(); } catch { }
}

/* ---------------- spine look ---------------- */
function spineLook(b) {
  const h = hash(b.id + b.title);
  const bg = b.spine || SPINE_BLACK, fg = readableOn(bg);
  const w = Math.round(24 + Math.min(34, Math.sqrt(b.pages || 50) * 2));
  const ht = 224 + (h >> 4) % 62;
  const room = ht - (b.author ? 120 : 64);
  const fit = room / (Math.max(b.title.length, 6) * 0.48);
  const fs = clamp(Math.min(Math.round(w * 0.42), Math.floor(fit)), 10, 19);
  return { bg, fg, w, h: ht, fs, sans: (h >> 9) % 3 === 0 };
}

/* ---------------- library rendering ---------------- */
function visibleBooks() {
  const q = state.query.trim().toLowerCase();
  let list = state.books.filter(b => {
    if (state.filter === 'reading' || state.filter === 'unread' || state.filter === 'finished') { if (status(b) !== state.filter) return false; }
    else if (state.filter.startsWith('shelf:') && !b.shelves.includes(state.filter.slice(6))) return false;
    if (q && !(`${b.title} ${b.author} ${b.fileName}`.toLowerCase().includes(q))) return false;
    return true;
  });
  const by = {
    recent: (a, b) => (b.lastOpened || 0) - (a.lastOpened || 0) || b.addedAt - a.addedAt,
    added: (a, b) => b.addedAt - a.addedAt,
    title: (a, b) => a.title.localeCompare(b.title),
    author: (a, b) => (a.author || '~').localeCompare(b.author || '~') || a.title.localeCompare(b.title),
    progress: (a, b) => progressOf(b) - progressOf(a),
  }[state.sort];
  return list.sort(by);
}

function render() {
  const n = state.books.length;
  $('#count').textContent = `${n} volume${n === 1 ? '' : 's'}`;
  $('#empty').hidden = n > 0;
  $('.controls').hidden = n === 0;
  renderChips();
  renderContinue();
  $$('.seg-btn[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === state.view));
  $('#sort').value = state.sort;
  const list = visibleBooks();
  const shelf = $('#shelf');
  if (!n) { shelf.innerHTML = ''; return; }
  if (!list.length) { shelf.innerHTML = `<p class="empty"><span style="font-family:var(--serif);font-style:italic;font-size:22px;color:var(--muted)">No books match that.</span></p>`; return; }
  state.view === 'covers' ? renderCovers(shelf, list) : renderSpines(shelf, list);
}

function renderChips() {
  const counts = { all: state.books.length, reading: 0, unread: 0, finished: 0 };
  const shelves = new Map();
  for (const b of state.books) { counts[status(b)]++; b.shelves.forEach(s => shelves.set(s, (shelves.get(s) || 0) + 1)); }
  if (state.filter.startsWith('shelf:') && !shelves.has(state.filter.slice(6))) state.filter = 'all';
  const items = [['all', 'All'], ['reading', 'Reading'], ['unread', 'Unread'], ['finished', 'Finished']]
    .filter(([k]) => k === 'all' || counts[k])
    .map(([k, l]) => [k, l, counts[k]])
    .concat([...shelves].sort((a, b) => a[0].localeCompare(b[0])).map(([s, c]) => ['shelf:' + s, s, c]));
  $('#chips').innerHTML = items.map(([k, l, c]) =>
    `<button class="chip ${state.filter === k ? 'active' : ''}" data-filter="${esc(k)}">${esc(l)}<span class="n">${c}</span></button>`).join('');
}

function renderContinue() {
  const list = state.books.filter(b => status(b) === 'reading').sort((a, b) => b.lastOpened - a.lastOpened).slice(0, 3);
  $('#continue').hidden = !list.length;
  $('#continueList').innerHTML = list.map(b => `
    <button class="c-card" data-read="${b.id}">
      <img src="${b.cover}" alt="">
      <div>
        <div class="t">${esc(b.title)}</div>
        <div class="s">Page ${b.lastPage} of ${b.pages} · ${Math.round(progressOf(b) * 100)}%</div>
        <div class="bar"><span style="width:${progressOf(b) * 100}%"></span></div>
      </div>
    </button>`).join('');
}

function renderSpines(shelf, list) {
  const avail = Math.max(200, shelf.clientWidth - 32 - 44);
  const rows = []; let row = [], used = 0;
  for (const b of list) {
    const look = spineLook(b);
    if (row.length && used + look.w + 3 > avail) { rows.push(row); row = []; used = 0; }
    row.push([b, look]); used += look.w + 3;
  }
  if (row.length) rows.push(row);
  let i = 0;
  shelf.innerHTML = rows.map(r => `
    <div class="row">
      <div class="books">${r.map(([b, l]) => `
        <button class="book ${l.sans ? 'sans' : ''} ${b.finished ? 'done' : ''}" data-open="${b.id}"
          data-label="${esc(b.title)}${b.author ? ' — ' + esc(b.author) : ''}"
          style="--c:${l.bg};--fg:${l.fg};--w:${l.w}px;--h:${l.h}px;--fs:${l.fs}px;--i:${i++}">
          <span class="band"></span>
          <span class="spine-title">${esc(b.title)}</span>
          ${b.author ? `<span class="spine-author">${esc(b.author.split(/[,;&]| and /)[0].trim().split(' ').slice(-1)[0])}</span>` : ''}
          <span class="band"></span>
          ${status(b) !== 'unread' ? '<span class="ribbon"></span>' : ''}
        </button>`).join('')}
      </div>
      <div class="plank"></div>
    </div>`).join('');
}

function renderCovers(shelf, list) {
  shelf.innerHTML = `<div class="grid">${list.map((b, i) => `
    <button class="cover-card" data-open="${b.id}" style="--i:${i}">
      <div class="img"><img src="${b.cover}" alt="" loading="lazy"></div>
      <div class="t">${esc(b.title)}</div>
      <div class="a">${esc(b.author || `${b.pages} pages`)}</div>
      ${status(b) !== 'unread' ? `<div class="bar"><span style="width:${progressOf(b) * 100}%"></span></div>` : ''}
    </button>`).join('')}</div>`;
}

/* ---------------- book details modal ---------------- */
let current = null;
function openModal(book) {
  current = book;
  $('#mCover').src = book.cover;
  const added = new Date(book.addedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  $('#mMeta').textContent = `${book.pages} pages · added ${added}`;
  $('#mTitle').textContent = book.title;
  $('#mAuthor').textContent = book.author || '';
  const p = progressOf(book);
  $('#mBar').style.width = p * 100 + '%';
  $('#mProg').textContent = book.finished ? 'Finished' : book.lastOpened ? `Page ${book.lastPage} of ${book.pages} · ${Math.round(p * 100)}%` : 'Not started';
  $('#mRead').textContent = book.finished ? 'Read again' : book.lastOpened ? 'Continue reading' : 'Start reading';
  $('#mFinish').textContent = book.finished ? 'Mark as unread' : 'Mark as finished';
  renderModalShelves();
  stopPicking();
  prepareSpinePicker(book);
  $('#modal').hidden = false;
}
function renderModalShelves() {
  const all = [...new Set(state.books.flatMap(b => b.shelves))].sort();
  $('#mShelves').innerHTML = all.map(s =>
    `<button class="chip ${current.shelves.includes(s) ? 'active' : ''}" data-shelf="${esc(s)}">${esc(s)}</button>`).join('') +
    `<input class="chip-input" id="newShelf" placeholder="+ New shelf" maxlength="30">`;
}
function closeModal() { stopPicking(); $('#modal').hidden = true; current = null; render(); }

/* ---------------- spine colour picker ---------------- */
const sampler = document.createElement('canvas');
const samplerCtx = sampler.getContext('2d', { willReadFrequently: true });
let swatchList = [], picking = false;
async function prepareSpinePicker(book) {
  swatchList = []; renderSpineUI();
  try {
    const img = new Image(); img.src = book.cover; await img.decode();
    if (current !== book) return;
    sampler.width = img.naturalWidth; sampler.height = img.naturalHeight; samplerCtx.drawImage(img, 0, 0);
    swatchList = coverSwatches(img);
    if (!book.spine) { book.spine = spineColorFrom(img); saveBook(book); }
  } catch { }
  renderSpineUI();
}
function renderSpineUI(preview) {
  if (!current) return;
  $('#mSpinePrev').style.background = preview || current.spine || SPINE_BLACK;
  $('#mSwatches').innerHTML = swatchList.map(c =>
    `<button class="swatch ${c === current.spine ? 'on' : ''}" data-colour="${c}" style="background:${c}" title="${c}" aria-label="Use ${c}"></button>`).join('');
  $('#mSpineCustom').value = /^#[0-9a-f]{6}$/i.test(current.spine || '') ? current.spine : '#161416';
  $('#mSpineAuto').disabled = !current.spineManual;
  $('#mSpineAuto').style.opacity = current.spineManual ? 1 : .45;
}
function setSpine(colour, manual = true) {
  if (!current) return;
  current.spine = colour; current.spineManual = manual;
  saveBook(current); renderSpineUI(); render();
}
function sampleCover(e) {
  const img = $('#mCover'), r = img.getBoundingClientRect();
  if (!sampler.width || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return null;
  const x = Math.floor((e.clientX - r.left) / r.width * sampler.width), y = Math.floor((e.clientY - r.top) / r.height * sampler.height);
  const R = 2, x0 = clamp(x - R, 0, sampler.width - 1), y0 = clamp(y - R, 0, sampler.height - 1);
  const w = Math.min(R * 2 + 1, sampler.width - x0), h = Math.min(R * 2 + 1, sampler.height - y0);
  const d = samplerCtx.getImageData(x0, y0, w, h).data; let rr = 0, gg = 0, bb = 0, n = 0;   // tiny average so JPEG noise doesn't matter
  for (let i = 0; i < d.length; i += 4) { rr += d[i]; gg += d[i + 1]; bb += d[i + 2]; n++; }
  const wrap = $('#mCoverWrap').getBoundingClientRect();
  return { colour: '#' + [rr, gg, bb].map(v => Math.round(v / n).toString(16).padStart(2, '0')).join(''), x: e.clientX - wrap.left, y: e.clientY - wrap.top };
}
function startPicking() {
  picking = true;
  $('#mCoverWrap').classList.add('picking'); $('#mDropper').classList.add('on'); $('#mPickHint').hidden = false;
}
function stopPicking() {
  picking = false;
  $('#mCoverWrap').classList.remove('picking'); $('#mDropper').classList.remove('on'); $('#mPickHint').hidden = true; $('#mPickDot').hidden = true;
  renderSpineUI();
}
async function saveBook(b) { await DB.putBook(b); }

/* ---------------- reader ---------------- */
const R = {
  book: null, pdf: null, page: 1, zoom: 1, renderId: 0, dir: 0,
  fit: Settings.get('r.fit', 'page'), spread: Settings.get('r.spread', false), theme: Settings.get('r.theme', 'night'),
};

async function openReader(book) {
  const blob = await DB.getFile(book.id);
  if (!blob) { toast('The file for this book is missing'); return; }
  toast('Opening…', true);
  try {
    R.pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  } catch (e) { console.error(e); toast('Could not open this PDF'); return; }
  $('#toast').hidden = true;
  $('#modal').hidden = true;
  R.book = book; R.zoom = 1; R.dir = 0;
  R.page = book.finished ? 1 : clamp(book.lastPage || 1, 1, R.pdf.numPages);
  if (book.finished) book.finished = false;
  book.lastOpened = Date.now(); saveBook(book);
  $('#rTitle').textContent = book.title;
  $('#rSlider').max = R.pdf.numPages;
  $('#reader').hidden = false;
  document.body.style.overflow = 'hidden';
  history.pushState({ reader: book.id }, '');
  applyReaderPrefs();
  buildToc();
  renderMarks();
  await renderPages();
  $('#rStage').focus();
  poke();
}

function closeReader(fromPop = false) {
  if (!R.pdf) return;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
  saveProgressNow();
  R.pdf.destroy(); R.pdf = null; R.renderId++;
  $('#reader').hidden = true; $('#rSide').hidden = true; $('#rPages').innerHTML = '';
  document.body.style.overflow = '';
  if (!fromPop && history.state?.reader) history.back();
  R.book = null;
  render();
}

function spreadPages(n) {
  const N = R.pdf.numPages;
  if (!R.spread || n === 1) return [n];
  const a = n % 2 === 0 ? n : n - 1;
  return a + 1 <= N ? [a, a + 1] : [a];
}
function goTo(n, dir = 0) {
  if (!R.pdf) return;
  n = clamp(Math.round(n), 1, R.pdf.numPages);
  if (spreadPages(n)[0] === spreadPages(R.page)[0] && n === R.page) return;
  R.dir = dir; R.page = n;
  renderPages(); saveProgress();
}
const next = () => { const p = spreadPages(R.page); if (p[p.length - 1] < R.pdf.numPages) goTo(p[p.length - 1] + 1, 1); };
const prev = () => { const p = spreadPages(R.page); if (p[0] > 1) goTo(spreadPages(p[0] - 1)[0], -1); };

async function renderPages() {
  if (!R.pdf) return;
  const id = ++R.renderId;
  const nums = spreadPages(R.page);
  updateReaderUI(nums);
  const pages = await Promise.all(nums.map(n => R.pdf.getPage(n)));
  if (id !== R.renderId) return;
  const stage = $('#rStage');
  const W = stage.clientWidth - 48, H = stage.clientHeight - 32;
  const vps = pages.map(p => p.getViewport({ scale: 1 }));
  const totalW = vps.reduce((s, v) => s + v.width, 0), maxH = Math.max(...vps.map(v => v.height));
  let scale = R.fit === 'width' ? Math.min(W / totalW, 4) : Math.min(W / totalW, H / maxH);
  scale *= R.zoom;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const wrap = document.createElement('div');
  wrap.className = 'r-spread' + (nums.length > 1 ? ' two' : '') + (R.dir > 0 ? ' anim-next' : R.dir < 0 ? ' anim-prev' : '');
  const jobs = pages.map(p => {
    const vp = p.getViewport({ scale: scale * dpr });
    const c = document.createElement('canvas');
    c.className = 'r-page'; c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    c.style.width = Math.floor(vp.width / dpr) + 'px'; c.style.height = Math.floor(vp.height / dpr) + 'px';
    wrap.appendChild(c);
    return p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  });
  try { await Promise.all(jobs); } catch (e) { if (id === R.renderId) console.warn(e); }
  if (id !== R.renderId) return;
  $('#rPages').replaceChildren(wrap);
  stage.scrollTop = 0; stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
  R.dir = 0;
}

function updateReaderUI(nums = spreadPages(R.page)) {
  const N = R.pdf.numPages;
  $('#rPageLabel').textContent = nums.length > 1 ? `${nums[0]}–${nums[1]} / ${N}` : `${nums[0]} / ${N}`;
  $('#rPct').textContent = `${Math.round(nums[nums.length - 1] / N * 100)}%`;
  $('#rSlider').value = nums[0];
  $('#rPrev').disabled = nums[0] <= 1;
  $('#rNext').disabled = nums[nums.length - 1] >= N;
  const marked = R.book.bookmarks.includes(R.page);
  $('#rMark').textContent = marked ? '★' : '☆';
  $('#rMark').classList.toggle('on', marked);
}

function applyReaderPrefs() {
  $('#reader').dataset.rtheme = R.theme;
  $$('.r-themes button').forEach(b => b.classList.toggle('active', b.dataset.rt === R.theme));
  $('#rFit').textContent = R.fit === 'page' ? 'Fit page' : 'Fit width';
  $('#rSpread').textContent = R.spread ? '2 pages' : '1 page';
  $('#rZoom').textContent = Math.round(R.zoom * 100) + '%';
}

const saveProgress = debounce(saveProgressNow, 500);
function saveProgressNow() {
  const b = R.book; if (!b || !R.pdf) return;
  const nums = spreadPages(R.page);
  b.lastPage = R.page; b.lastOpened = Date.now();
  if (nums[nums.length - 1] >= R.pdf.numPages) b.finished = true;
  saveBook(b);
}

async function buildToc() {
  const box = $('#rToc'); box.innerHTML = '<div class="none">Loading…</div>';
  const pdf = R.pdf;
  let outline = null;
  try { outline = await pdf.getOutline(); } catch { }
  if (pdf !== R.pdf) return;
  if (!outline || !outline.length) { box.innerHTML = '<div class="none">This PDF has no table of contents.</div>'; return; }
  const build = items => `<ul>${items.map((it, i) => `<li><button data-dest='${esc(JSON.stringify(it.dest))}'>${esc(it.title)}</button>${it.items?.length ? build(it.items) : ''}</li>`).join('')}</ul>`;
  box.innerHTML = build(outline);
}
async function jumpToDest(destJson) {
  try {
    let dest = JSON.parse(destJson);
    if (typeof dest === 'string') dest = await R.pdf.getDestination(dest);
    if (!Array.isArray(dest)) return;
    const ref = dest[0];
    const idx = typeof ref === 'object' && ref !== null ? await R.pdf.getPageIndex(ref) : ref;
    goTo(idx + 1);
    if (innerWidth < 760) $('#rSide').hidden = true;
  } catch (e) { console.warn(e); toast('Could not follow that link'); }
}
function renderMarks() {
  const b = R.book; const list = [...b.bookmarks].sort((a, c) => a - c);
  $('#rMarks').innerHTML = list.length ? `<ul>${list.map(p => `<li><button data-page="${p}"><span>Page ${p}</span><span class="pg">✕</span></button></li>`).join('')}</ul>`
    : '<div class="none">No bookmarks yet. Press B or ☆ to mark a page.</div>';
}
function toggleBookmark() {
  const b = R.book; const i = b.bookmarks.indexOf(R.page);
  if (i >= 0) b.bookmarks.splice(i, 1); else b.bookmarks.push(R.page);
  saveBook(b); renderMarks(); updateReaderUI();
  toast(i >= 0 ? 'Bookmark removed' : `Page ${R.page} bookmarked`);
}
function setZoom(z) { R.zoom = clamp(Math.round(z * 100) / 100, 0.4, 4); applyReaderPrefs(); renderPages(); }

// auto-hide reader chrome while reading
let idleTimer;
function poke() {
  $('#reader').classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if ($('#rSide').hidden) $('#reader').classList.add('idle'); }, 2800);
}

/* ---------------- events ---------------- */
function bind() {

  // library title
  const title = $('#libTitle');
  const DEFAULT_TITLE = 'Welcome to the library, darling';
  const saved = Settings.get('title', DEFAULT_TITLE);
  title.textContent = saved === 'Welcome to my library' ? DEFAULT_TITLE : saved;
  title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } });
  title.addEventListener('blur', () => { const t = title.textContent.trim() || DEFAULT_TITLE; title.textContent = t; Settings.set('title', t); document.title = t; });
  document.title = title.textContent;

  // adding books
  const pick = () => $('#fileInput').click();
  $('#addBtn').onclick = pick; $('#emptyAdd').onclick = pick;
  $('#fileInput').onchange = e => { importFiles(e.target.files); e.target.value = ''; };
  let dragDepth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e) || R.pdf) return; e.preventDefault(); dragDepth++; $('#drop').hidden = false; });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop').hidden = true; } });
  addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth = 0; $('#drop').hidden = true; if (!R.pdf) importFiles(e.dataTransfer.files); });

  // filters / search / view / sort
  $('#chips').onclick = e => { const c = e.target.closest('[data-filter]'); if (c) { state.filter = c.dataset.filter; render(); } };
  $('#search').oninput = debounce(e => { state.query = e.target.value; render(); }, 120);
  $$('.seg-btn[data-view]').forEach(b => b.onclick = () => { state.view = b.dataset.view; Settings.set('view', state.view); render(); });
  $('#sort').onchange = e => { state.sort = e.target.value; Settings.set('sort', state.sort); render(); };
  let lastW = innerWidth;
  addEventListener('resize', debounce(() => {
    if (R.pdf) renderPages();
    else if (state.view === 'spines' && innerWidth !== lastW) { lastW = innerWidth; render(); }
  }, 150));

  // opening books
  const byId = id => state.books.find(b => b.id === id);
  $('#shelf').onclick = e => { const el = e.target.closest('[data-open]'); if (el) openModal(byId(el.dataset.open)); };
  $('#continueList').onclick = e => { const el = e.target.closest('[data-read]'); if (el) openReader(byId(el.dataset.read)); };

  // modal
  $('#modalClose').onclick = closeModal;
  $('#modal').onclick = e => { if (e.target === $('#modal')) closeModal(); };
  $('#mRead').onclick = () => openReader(current);
  $('#mFinish').onclick = async () => {
    current.finished = !current.finished;
    if (current.finished) { current.lastPage = current.pages; current.lastOpened ||= Date.now(); }
    else { current.lastOpened = 0; current.lastPage = 1; }
    await saveBook(current); openModal(current); render();
  };
  $('#mDelete').onclick = async () => {
    if (!confirm(`Remove “${current.title}” from your library? The PDF stored in this browser will be deleted.`)) return;
    await DB.delFile(current.id); await DB.delBook(current.id);
    state.books = state.books.filter(b => b.id !== current.id);
    toast('Removed from your shelf'); closeModal();
  };
  const editField = (el, key, fallback) => {
    el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } });
    el.addEventListener('blur', () => {
      if (!current) return;
      const v = el.textContent.trim(); current[key] = v || fallback(current); el.textContent = current[key];
      saveBook(current);
    });
  };
  editField($('#mTitle'), 'title', b => titleFromFile(b.fileName));
  editField($('#mAuthor'), 'author', () => '');
  $('#mDropper').onclick = () => picking ? stopPicking() : startPicking();
  $('#mSwatches').onclick = e => { const s = e.target.closest('[data-colour]'); if (s) { stopPicking(); setSpine(s.dataset.colour); } };
  $('#mSpineCustom').oninput = e => { stopPicking(); setSpine(e.target.value); };
  $('#mSpineAuto').onclick = async () => {
    stopPicking();
    try { const img = new Image(); img.src = current.cover; await img.decode(); setSpine(spineColorFrom(img), false); } catch { }
  };
  const coverImg = $('#mCover');
  coverImg.addEventListener('pointermove', e => {
    if (!picking) return;
    const s = sampleCover(e), dot = $('#mPickDot');
    if (!s) { dot.hidden = true; renderSpineUI(); return; }
    dot.hidden = false; dot.style.left = s.x + 'px'; dot.style.top = s.y + 'px'; dot.style.background = s.colour;
    renderSpineUI(s.colour);
  });
  coverImg.addEventListener('pointerleave', () => { if (picking) { $('#mPickDot').hidden = true; renderSpineUI(); } });
  coverImg.addEventListener('click', e => {
    if (!picking) return;
    const s = sampleCover(e); if (!s) return;
    stopPicking(); setSpine(s.colour); toast('Spine colour updated');
  });
  $('#mShelves').onclick = e => {
    const c = e.target.closest('[data-shelf]'); if (!c) return;
    const s = c.dataset.shelf; const i = current.shelves.indexOf(s);
    i >= 0 ? current.shelves.splice(i, 1) : current.shelves.push(s);
    saveBook(current); renderModalShelves();
  };
  $('#mShelves').addEventListener('keydown', e => {
    if (e.target.id !== 'newShelf' || e.key !== 'Enter') return;
    const s = e.target.value.trim(); if (!s) return;
    if (!current.shelves.includes(s)) current.shelves.push(s);
    saveBook(current); renderModalShelves(); $('#newShelf').focus();
  });

  // reader controls
  $('#rClose').onclick = () => closeReader();
  addEventListener('popstate', () => { if (R.pdf) closeReader(true); });
  $('#rPrev').onclick = prev; $('#rNext').onclick = next;
  $('#rSlider').oninput = e => { const n = +e.target.value; $('#rPageLabel').textContent = `${n} / ${R.pdf.numPages}`; };
  $('#rSlider').onchange = e => goTo(+e.target.value);
  $('#rZoomIn').onclick = () => setZoom(R.zoom * 1.15);
  $('#rZoomOut').onclick = () => setZoom(R.zoom / 1.15);
  $('#rZoom').onclick = () => setZoom(1);
  $('#rFit').onclick = () => { R.fit = R.fit === 'page' ? 'width' : 'page'; R.zoom = 1; Settings.set('r.fit', R.fit); applyReaderPrefs(); renderPages(); };
  $('#rSpread').onclick = () => { R.spread = !R.spread; Settings.set('r.spread', R.spread); applyReaderPrefs(); renderPages(); };
  $$('.r-themes button').forEach(b => b.onclick = () => { R.theme = b.dataset.rt; Settings.set('r.theme', R.theme); applyReaderPrefs(); });
  $('#rFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('#reader').requestFullscreen?.();
  $('#rMark').onclick = toggleBookmark;
  $('#rSideBtn').onclick = () => { $('#rSide').hidden = !$('#rSide').hidden; poke(); };
  $$('.r-side .seg-btn').forEach(b => b.onclick = () => {
    $$('.r-side .seg-btn').forEach(x => x.classList.toggle('active', x === b));
    $('#rToc').hidden = b.dataset.tab !== 'toc'; $('#rMarks').hidden = b.dataset.tab !== 'marks';
  });
  $('#rToc').onclick = e => { const el = e.target.closest('[data-dest]'); if (el) jumpToDest(el.dataset.dest); };
  $('#rMarks').onclick = e => {
    const el = e.target.closest('[data-page]'); if (!el) return;
    const p = +el.dataset.page;
    if (e.target.classList.contains('pg')) { R.book.bookmarks = R.book.bookmarks.filter(x => x !== p); saveBook(R.book); renderMarks(); updateReaderUI(); }
    else goTo(p);
  };

  const reader = $('#reader'), stage = $('#rStage');
  reader.addEventListener('mousemove', poke);
  // click left/right edges of the page area to turn
  stage.addEventListener('click', e => {
    if (getSelection().toString()) return;
    const x = e.clientX / innerWidth;
    if (x < 0.28) prev(); else if (x > 0.72) next(); else { reader.classList.toggle('idle'); }
  });
  // wheel turns pages when the page fits on screen
  let wheelLock = 0;
  stage.addEventListener('wheel', e => {
    if (e.ctrlKey) { e.preventDefault(); setZoom(R.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); return; }
    const atTop = stage.scrollTop <= 0, atBottom = stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 2;
    if (Date.now() < wheelLock || Math.abs(e.deltaY) < 8) return;
    if (e.deltaY > 0 && atBottom) { next(); wheelLock = Date.now() + 450; }
    else if (e.deltaY < 0 && atTop) { prev(); wheelLock = Date.now() + 450; }
  }, { passive: false });
  // swipe on touch
  let sx = null, sy = null;
  stage.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  stage.addEventListener('touchend', e => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && R.zoom <= 1) dx < 0 ? next() : prev();
  });

  // keyboard
  addEventListener('keydown', e => {
    if (e.target.isContentEditable || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    if (R.pdf) {
      const k = e.key;
      if (['ArrowRight', 'PageDown', ' ', 'l'].includes(k) && !e.shiftKey) {
        const atBottom = stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 2;
        if ((k === ' ' || k === 'PageDown') && !atBottom) return; // let it scroll first
        e.preventDefault(); next();
      }
      else if (['ArrowLeft', 'PageUp', 'h'].includes(k) || (k === ' ' && e.shiftKey)) {
        const atTop = stage.scrollTop <= 0;
        if ((k === ' ' || k === 'PageUp') && !atTop) return;
        e.preventDefault(); prev();
      }
      else if (k === 'Home') goTo(1);
      else if (k === 'End') goTo(R.pdf.numPages);
      else if (k === 'Escape') { if (!$('#rSide').hidden) $('#rSide').hidden = true; else if (!document.fullscreenElement) closeReader(); }
      else if (k === 'f') $('#rFull').click();
      else if (k === 'b') toggleBookmark();
      else if (k === 'd') $('#rSpread').click();
      else if (k === 'w') $('#rFit').click();
      else if (k === '+' || k === '=') setZoom(R.zoom * 1.15);
      else if (k === '-') setZoom(R.zoom / 1.15);
      else if (k === '0') setZoom(1);
      else if (k === 't') $('#rSideBtn').click();
      else return;
      poke();
    } else if (!$('#modal').hidden && e.key === 'Escape') { if (picking) stopPicking(); else closeModal(); }
    else if (e.key === '/' ) { e.preventDefault(); $('#search').focus(); }
  });
}

/* ---------------- boot ---------------- */
(async function init() {
  bind();
  if (!pdfjsLib) { toast('Could not load the PDF engine — check your internet connection', true); }
  try {
    state.books = (await DB.allBooks()).map(b => ({ shelves: [], bookmarks: [], ...b }));
  } catch (e) { console.error(e); toast('Could not open local storage in this browser', true); }
  render();
  ensureSpineColours();   // books added before this feature get their spine colour from the saved cover
})();

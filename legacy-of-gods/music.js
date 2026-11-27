// Background music for the reading room: "Mind Games" by Sickick.
// Browsers block autoplay with sound, so music starts on the first click of the
// Sound button. If the visitor had it on last time, it resumes on their first tap anywhere.
(() => {
  const btn = document.getElementById('sound');
  const audio = document.getElementById('bgm');
  if (!btn || !audio) return;

  const KEY = 'log-sound';
  const TARGET = 0.55;
  let fadeId = 0;

  const store = {
    get() { try { return localStorage.getItem(KEY); } catch { return null; } },
    set(v) { try { localStorage.setItem(KEY, v); } catch {} },
  };

  const setUI = (on) => {
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'Pause music' : 'Play music: Mind Games by Sickick');
  };

  const fade = (to, ms, done) => {
    cancelAnimationFrame(fadeId);
    const from = audio.volume, t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      audio.volume = from + (to - from) * k;
      if (k < 1) fadeId = requestAnimationFrame(step); else if (done) done();
    };
    fadeId = requestAnimationFrame(step);
  };

  const play = async () => {
    audio.volume = 0;
    try {
      await audio.play();
      setUI(true);
      store.set('on');
      fade(TARGET, 1800);
    } catch (err) {
      if (err && err.name === 'NotAllowedError') return; // needs a user gesture first
      missing();
    }
  };

  const pause = () => {
    setUI(false);
    store.set('off');
    fade(0, 600, () => audio.pause());
  };

  const missing = () => {
    setUI(false);
    btn.classList.add('is-missing');
    btn.title = 'Add the track at legacy-of-gods/audio/mind-games.mp3';
  };
  audio.addEventListener('error', missing);

  btn.addEventListener('click', () => (audio.paused || btn.getAttribute('aria-pressed') !== 'true') ? play() : pause());

  // Remembered "on": resume on the visitor's first interaction with the page.
  if (store.get() === 'on') {
    const events = ['pointerdown', 'keydown'];
    const resume = (e) => {
      events.forEach((ev) => removeEventListener(ev, resume, true));
      if (!btn.contains(e.target)) play(); // the button's own click handles itself
    };
    events.forEach((ev) => addEventListener(ev, resume, true));
  }

  // Quiet while the tab is hidden.
  document.addEventListener('visibilitychange', () => {
    if (btn.getAttribute('aria-pressed') !== 'true') return;
    if (document.hidden) audio.pause(); else audio.play().catch(() => {});
  });
})();

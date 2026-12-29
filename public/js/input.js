// Steuerung: Steuerkreuz und Tasten laufen, solange man drückt. Loslassen hält an.
// Alternativ Wischen: gibt die Richtung vor, die Figur läuft weiter, kurzes Antippen hält an.
const MIN = 16;    // Pixel bis ein Wisch erkannt wird
const CENTER = 0.1; // ruhige Mitte des Steuerkreuzes, Anteil der Breite

export function bindInput({ area, pad, bombButton, active, enabled, swipeMode, dir, hold, halt, bomb, holdMode, show }) {
  // ---------- Gehaltene Richtungen, die zuletzt gedrückte gilt
  const held = [];
  let sent = null;
  const update = () => {
    const d = enabled() ? held.at(-1) ?? null : null; // gesperrt heißt stehen bleiben
    if (d === sent) return;
    sent = d;
    if (d) hold(d); else halt();
  };
  const press = d => { if (!held.includes(d)) held.push(d); update(); };
  const release = d => { const i = held.indexOf(d); if (i >= 0) held.splice(i, 1); update(); };

  area.addEventListener('touchstart', e => { if (!e.target.closest('button')) e.preventDefault(); }, { passive: false });
  area.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  area.addEventListener('contextmenu', e => e.preventDefault());

  // ---------- Steuerkreuz: Daumen darf liegen bleiben und in eine andere Richtung rutschen
  let thumb = null, padDir = null;
  const point = d => {
    if (d === padDir) return;
    const old = padDir; padDir = d; pad.dataset.on = d ?? '';
    if (d) press(d);
    if (old) release(old);
  };
  const aim = e => {
    const r = pad.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2, ax = Math.abs(dx), ay = Math.abs(dy);
    if (Math.max(ax, ay) < r.width * CENTER) { point(null); return; }
    // Nahe der Diagonale bleibt die bisherige Richtung, sonst flattert es.
    if (padDir && Math.abs(ax - ay) < Math.max(ax, ay) * 0.18) return;
    point(ax > ay ? (dx > 0 ? 'r' : 'l') : dy > 0 ? 'd' : 'u');
  };
  pad.addEventListener('pointerdown', e => { if (thumb !== null || !active()) return; e.preventDefault(); thumb = e.pointerId; aim(e); });
  addEventListener('pointermove', e => { if (e.pointerId === thumb) aim(e); });
  for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { if (e.pointerId === thumb) { thumb = null; point(null); } });

  // ---------- Wischen
  const fingers = new Map();
  let last = null;
  area.addEventListener('pointerdown', e => {
    if (!swipeMode() || e.target.closest('button') || !enabled()) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), swiped: null });
  });
  addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId);
    if (!f || !enabled()) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < MIN) return;
    const d = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : dy > 0 ? 'd' : 'u';
    f.x = e.clientX; f.y = e.clientY;
    if (d === f.swiped) return;
    f.swiped = last = d;
    dir(d); show(e.clientX, e.clientY, d);
  });
  const up = e => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    fingers.delete(e.pointerId);
    if (!enabled()) return;
    if (f.swiped ? holdMode() && last === f.swiped : e.type === 'pointerup' && performance.now() - f.t < 300) halt();
  };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);

  // ---------- Fass
  bombButton.addEventListener('pointerdown', e => { e.preventDefault(); bombButton.classList.add('on'); if (enabled()) bomb(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) bombButton.addEventListener(ev, () => bombButton.classList.remove('on'));

  // ---------- Tastatur: Pfeiltasten oder WASD, Leertaste oder Eingabe für das Fass
  const KEYS = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd', KeyA: 'l', KeyD: 'r', KeyW: 'u', KeyS: 'd' };
  addEventListener('keydown', e => {
    if (!active() || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      // Knöpfe auf dem Ergebnis, Zahnrad und Pause bleiben mit der Tastatur bedienbar.
      if (!enabled() || e.target.closest?.('#gear, #pause')) return;
      e.preventDefault(); if (!e.repeat) bomb(); return;
    }
    const d = KEYS[e.code];
    if (d) { e.preventDefault(); press(d); }
  });
  addEventListener('keyup', e => { const d = KEYS[e.code]; if (d) release(d); });
  // Alles loslassen und sicher anhalten, auch nach einem Wisch.
  const stop = () => { held.length = 0; fingers.clear(); thumb = null; padDir = null; pad.dataset.on = ''; sent = null; halt(); };
  addEventListener('blur', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

  // Beim Rundenstart und nach einer Pause: noch gedrückte Richtung erneut melden.
  // In der Pause enden nur angefangene Wische, Gehaltenes zählt danach weiter.
  return { stop, dropSwipes() { fingers.clear(); }, resend() { sent = null; update(); } };
}

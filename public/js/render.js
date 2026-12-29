// Zeichnet das Spielfeld. Der Server schickt Zustände, dazwischen wird weich überblendet.
import { W, H, LEVELS } from './shared.js';
import { loadSprites, TILE_IDS } from './art.js';

const DELAY = 80; // ms Rückstand, damit immer zwei Zustände zum Überblenden da sind
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export class Renderer {
  constructor(canvas, stage) {
    this.canvas = canvas; this.stage = stage; this.g = canvas.getContext('2d');
    this.snaps = []; this.parts = []; this.slots = new Map(); this.sprites = {}; this.level = LEVELS[0]; this.shake = 0; this.offset = null; this.flip = {};
    new ResizeObserver(() => this.resize()).observe(stage);
  }
  async setMatch(level, slots, me) {
    this.level = LEVELS.find(l => l.id === level) || LEVELS[0]; this.me = me;
    this.slots = new Map(slots.map(s => [s.id, s])); this.snaps = []; this.parts = []; this.offset = null; this.key = null;
    await this.resize();
  }
  async resize() {
    const { width, height } = this.stage.getBoundingClientRect();
    if (!width || !this.slots.size) return;
    const dpr = Math.min(devicePixelRatio || 1, 3), portrait = innerHeight > innerWidth;
    const css = Math.max(12, Math.min(width / (W + .5), (portrait ? innerHeight * .55 : height) / (H + .7)));
    const T = Math.floor(css * dpr), pad = Math.round(T * .25), top = Math.round(T * .42);
    const key = [T, this.level.id, ...[...this.slots.values()].map(s => s.avatar)].join();
    if (key === this.key) return;
    this.key = key;
    const sprites = await loadSprites([...TILE_IDS, ...[...this.slots.values()].map(s => s.avatar)], T);
    if (this.key !== key) return;
    Object.assign(this, { T, pad, top, sprites, dpr });
    this.canvas.width = W * T + pad * 2; this.canvas.height = H * T + pad + top;
    this.canvas.style.width = this.canvas.width / dpr + 'px'; this.canvas.style.height = this.canvas.height / dpr + 'px';
    this.back = this.paintFloor();
  }
  paintFloor() {
    const { T, pad, top, level } = this, c = document.createElement('canvas'), k = T / 40;
    c.width = this.canvas.width; c.height = this.canvas.height;
    const g = c.getContext('2d');
    const box = (d, f) => { g.fillStyle = f; g.beginPath(); g.roundRect ? g.roundRect(pad - d, top - d, W * T + 2 * d, H * T + 2 * d, d * 1.6) : g.rect(pad - d, top - d, W * T + 2 * d, H * T + 2 * d); g.fill(); };
    box(pad, '#082a33'); box(pad * .68, level.frame);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      g.fillStyle = level.floor[(x + y) % 2]; g.fillRect(pad + x * T, top + y * T, T, T);
      if ((x * 7 + y * 5) % 6 === 0) { g.strokeStyle = level.crack; g.lineWidth = 1.6 * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(pad + x * T + 9 * k, top + y * T + 12 * k); g.lineTo(pad + x * T + 15 * k, top + y * T + 16 * k); g.lineTo(pad + x * T + 14 * k, top + y * T + 21 * k); g.stroke(); }
    }
    return c;
  }
  push(s) {
    const now = performance.now(), off = now - s.t;
    this.offset = this.offset === null ? off : Math.min(off, this.offset + 0.4);
    this.snaps.push(s); if (this.snaps.length > 20) this.snaps.shift();
    for (const e of s.ev) this.effect(e);
  }
  effect(e) {
    const add = (n, f) => { for (let i = 0; i < n; i++) this.parts.push({ x: e.x, y: e.y, vx: 0, vy: 0, g: 0, t: 0, life: .6, r: .1, ...f(i) }); };
    if (e.e === 'crate') add(7, i => ({ vx: (Math.random() - .5) * 5, vy: -Math.random() * 4 - 1, g: 13, r: .07 + Math.random() * .09, c: ['#f2a65a', '#c26f2c', '#7b431f'][i % 3], sq: 1 }));
    if (e.e === 'boom') { this.shake = calm.matches ? 0 : 1; add(8, i => ({ vx: Math.cos(i * .785) * 1.6, vy: Math.sin(i * .785) * 1.6, t: -.3, life: .8, r: .17, c: 'rgba(60,60,66,.3)', grow: 1 })); }
    if (e.e === 'item') add(8, i => ({ vx: Math.cos(i * .785) * 2.6, vy: Math.sin(i * .785) * 2.6, life: .4, r: .07, c: '#ffd34d' }));
    if (e.e === 'dead') { const s = this.slots.get(e.id); if (s) this.parts.push({ x: e.x, y: e.y, vx: 0, vy: -5.5, g: 12, t: 0, life: 1.1, sprite: s.avatar }); add(10, i => ({ vx: Math.cos(i * .63) * 2.2, vy: Math.sin(i * .63) * 2.2, life: .7, r: .14, c: e.why === 'flood' ? '#9fe0f7' : '#fff6e2', grow: 1 })); }
  }
  // Zwei Zustände um den Darstellungszeitpunkt herum
  sample() {
    const t = performance.now() - this.offset - DELAY, s = this.snaps;
    let i = s.length - 1; while (i > 0 && s[i].t > t) i--;
    const a = s[i], b = s[Math.min(i + 1, s.length - 1)], k = a === b ? 0 : Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
    return { a, b, k };
  }
  draw(dt) {
    const { g, T, pad, top } = this;
    if (!this.snaps.length || !this.back) return;
    const { a, b, k } = this.sample(), now = performance.now() / 1000, SP = Math.ceil(T * 1.2), ox = T * .1, oy = T * .15;
    const put = (id, x, y, sx = 1, sy = 1, rot = 0) => {
      const im = this.sprites[id]; if (!im) return;
      if (sx === 1 && sy === 1 && !rot) { g.drawImage(im, Math.round(pad + x * T - ox), Math.round(top + y * T - oy), SP, SP); return; }
      g.save(); g.translate(pad + (x + .5) * T, top + (y + .92) * T); g.rotate(rot); g.scale(sx, sy); g.drawImage(im, -T * .5 - ox, -T * .92 - oy, SP, SP); g.restore();
    };
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.shake > .02) { g.translate(Math.sin(now * 90) * this.shake * T * .07, Math.cos(now * 77) * this.shake * T * .07); this.shake *= Math.exp(-dt * 8); }
    g.drawImage(this.back, 0, 0);
    // Wasser und Vorwarnung
    for (let i = 0; i < W * H; i++) {
      const x = i % W, y = (i - x) / W, ring = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (a.g[i] === '~' || (a.g[i] === '#' && ring < this.flooded(a))) this.water(x, y, now);
      else if (ring === a.w) { g.fillStyle = `rgba(70,190,240,${.28 + .22 * Math.sin(now * 9)})`; g.fillRect(pad + x * T, top + y * T, T, T); }
    }
    for (const [x, y, type] of a.i) put('i_' + type, x, y + (calm.matches ? 0 : Math.sin(now * 4 + x) * .035));
    for (const f of a.f) this.flame(...f);
    const players = a.p.map((p, n) => { const q = b.p[n] || p; return { id: p[0], x: p[1] + (q[1] - p[1]) * k, y: p[2] + (q[2] - p[2]) * k, face: p[3], moving: p[4], alive: p[5], shield: p[6], grace: p[10] }; }).filter(p => p.alive).sort((p, q) => p.y - q.y);
    let next = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) { const c = a.g[y * W + x]; if (c === '#') put(this.level.wall, x, y); else if (c === 'c') put('crate', x, y); }
      for (const [, bx, by, t] of a.b) if (by === y) {
        const hot = t < .7, s = 1 + Math.sin(now * (hot ? 26 : 9)) * (hot ? .09 : .045); put('bomb', bx, by, s, 2 - s);
        const r = T * (.1 + .04 * Math.sin(now * 40 + bx)), sx = pad + (bx + .65) * T, sy = top + (by + .08) * T;
        g.fillStyle = 'rgba(255,170,50,.45)'; g.beginPath(); g.arc(sx, sy, r * 1.8, 0, 7); g.fill(); g.fillStyle = '#fff3b8'; g.beginPath(); g.arc(sx, sy, r, 0, 7); g.fill();
      }
      while (next < players.length && (players[next].y <= y + .5 || y === H - 1)) this.figure(players[next++], now, put);
    }
    this.particles(dt, put);
  }
  flooded(s) { for (let r = 0; r <= H >> 1; r++) if (![...this.ringTiles(r)].some(i => s.g[i] === '~')) return r; return 99; }
  *ringTiles(r) { for (let x = r; x < W - r; x++) yield r * W + x; }
  water(x, y, now) {
    const { g, T, pad, top } = this, px = pad + x * T, py = top + y * T;
    g.fillStyle = (x + y) % 2 ? '#2a94c8' : '#2f9dd2'; g.fillRect(px, py, T, T);
    g.strokeStyle = 'rgba(200,240,255,.7)'; g.lineWidth = T * .05; g.lineCap = 'round'; g.beginPath();
    const w = Math.sin(now * 2 + x * 1.7 + y) * T * .08;
    g.moveTo(px + T * .22 + w, py + T * .36); g.quadraticCurveTo(px + T * .36 + w, py + T * .26, px + T * .5 + w, py + T * .36);
    g.moveTo(px + T * .5 - w, py + T * .7); g.quadraticCurveTo(px + T * .64 - w, py + T * .6, px + T * .78 - w, py + T * .7); g.stroke();
  }
  figure(p, now, put) {
    const { g, T, pad, top } = this, s = this.slots.get(p.id); if (!s) return;
    if (p.face === 'l') this.flip[p.id] = -1; else if (p.face === 'r') this.flip[p.id] = 1;
    const cx = pad + (p.x + .5) * T, by = top + (p.y + .93) * T;
    if (p.id === this.me) { g.strokeStyle = '#ffd34d'; g.lineWidth = T * .07; g.beginPath(); g.ellipse(cx, by, T * .45, T * .16, 0, 0, 7); g.stroke(); }
    const step = p.moving && !calm.matches ? now * 15 : null, hop = step === null ? 0 : Math.abs(Math.sin(step)) * .11, sq = step === null ? 1 + Math.sin(now * 3 + p.x) * .015 : 1 + Math.sin(step * 2) * .05;
    g.globalAlpha = p.grace && Math.sin(now * 30) > 0 ? .4 : 1;
    put(s.avatar, p.x, p.y - hop, 1.12 * sq * (this.flip[p.id] || 1), 1.12 * (2 - sq), step === null ? 0 : Math.sin(step) * .06);
    g.globalAlpha = 1;
    if (p.shield) { g.fillStyle = 'rgba(170,150,255,.22)'; g.strokeStyle = 'rgba(215,205,255,.9)'; g.lineWidth = T * .045; g.beginPath(); g.arc(cx, top + (p.y + .45) * T, T * .62, 0, 7); g.fill(); g.stroke(); }
    if (p.id === this.me) { const y = top + (p.y - .32) * T + Math.sin(now * 5) * T * .04; g.fillStyle = '#ffd34d'; g.strokeStyle = '#082a33'; g.lineWidth = T * .05; g.beginPath(); g.moveTo(cx - T * .14, y - T * .12); g.lineTo(cx + T * .14, y - T * .12); g.lineTo(cx, y + T * .06); g.closePath(); g.stroke(); g.fill(); }
  }
  flame(x, y, l, r, u, d, t) {
    const { g, T, pad, top } = this, cx = pad + (x + .5) * T, cy = top + (y + .5) * T, now = performance.now() / 1000;
    const grow = Math.min(1, (1 - t) * 7 + .35) * Math.min(1, t * 3.2);
    for (const [w, c, cut] of [[.44, '#e8432e', 0], [.33, '#ff8a24', .14], [.21, '#ffd34d', .28], [.1, '#fffbe8', .46]]) {
      const hw = w * T * (.35 + .65 * grow);
      g.fillStyle = c; g.beginPath();
      for (const [n, a] of [[r, 0], [d, 1], [l, 2], [u, 3]]) {
        const len = (n + .48 - cut) * T * Math.min(1, (1 - t) * 6 + .5), cs = [1, 0, -1, 0][a], sn = [0, 1, 0, -1][a], at = (p, q) => [cx + p * cs - q * sn, cy + p * sn + q * cs];
        const wob = p => hw * (1 + .13 * Math.sin(p / T * 11 + now * 38 + a)), N = Math.max(3, Math.ceil(len / T * 6));
        g.moveTo(...at(0, -hw));
        for (let i = 0; i <= N; i++) { const p = (len - hw * .7) * i / N; g.lineTo(...at(p, -wob(p))); }
        g.quadraticCurveTo(...at(len + hw * .25, 0), ...at(len - hw * .7, wob(len)));
        for (let i = N; i >= 0; i--) { const p = (len - hw * .7) * i / N; g.lineTo(...at(p, wob(p + T))); }
        g.closePath();
      }
      g.fill(); g.beginPath(); g.arc(cx, cy, hw * 1.2, 0, 7); g.fill();
    }
  }
  particles(dt, put) {
    const { g, T, pad, top } = this;
    this.parts = this.parts.filter(p => (p.t += dt) < p.life);
    for (const p of this.parts) {
      if (p.t < 0) continue;
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      const k = p.t / p.life; g.globalAlpha = 1 - k * k;
      if (p.sprite) { put(p.sprite, p.x, p.y, 1.1, 1.1, k * 5); continue; }
      const r = p.r * T * (p.grow ? 1 + k * 1.5 : 1 - k * .4), x = pad + (p.x + .5) * T, y = top + (p.y + .5) * T;
      g.fillStyle = p.c;
      if (p.sq) { g.save(); g.translate(x, y); g.rotate(p.t * 9 + p.vx); g.fillRect(-r, -r * .5, r * 2, r); g.restore(); } else { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    }
    g.globalAlpha = 1;
  }
}

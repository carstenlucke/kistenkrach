// Spiellogik einer Runde. Kennt weder Netzwerk noch Räume und ist dadurch gut testbar.
import { W, H, DIRS, OPPOSITE } from '../public/js/shared.js';
import { think } from './bot.js';

export const RULES = {
  fuse: 2.6,          // Sekunden bis zur Explosion
  flame: 0.5,         // so lange brennt es
  chainDelay: 0.08,   // Verzögerung bei Kettenreaktionen
  baseSpeed: 3.3,     // Felder pro Sekunde
  speedStep: 0.45,
  maxSpeed: 4, maxBombs: 6, maxRange: 8,
  roundTime: 150,     // danach steigt das Wasser
  floodWarn: 3, floodPause: 5,
  wishTime: 1.1,      // so lange gilt ein Wisch, der noch nicht ausführbar ist
  shieldGrace: 1.2,
  endDelay: 1.1,
};
export const SPAWNS = [[0, 0], [W - 1, H - 1], [W - 1, 0], [0, H - 1]];
export const idx = (x, y) => y * W + x;
export const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
export const ringOf = (x, y) => Math.min(x, y, W - 1 - x, H - 1 - y);
const LAST_RING = Math.floor((Math.min(W, H) - 1) / 2);
const EPS = 1e-6;

export class Game {
  constructor({ level, players, rng = Math.random, spawnShift = 0, roundTime = RULES.roundTime }) {
    this.rng = rng;
    this.level = level;
    this.grid = [...level.map.join('')];
    this.items = new Map();     // Feldindex -> Typ, sichtbar
    this.hidden = new Map();    // Feldindex -> Typ, in Kiste
    this.reveal = [];           // Extras, die nach dem Feuer erscheinen
    this.bombs = [];
    this.flames = [];
    this.events = [];
    this.time = 0;
    this.left = roundTime;
    this.flood = { ring: -1, warn: -1, t: 0 };
    this.nextBomb = 1;
    this.over = false;
    this.winner = null;
    this.endT = null;
    this.placeCrates();
    this.players = players.map((p, i) => {
      const [x, y] = SPAWNS[(i + spawnShift) % SPAWNS.length];
      return { id: p.id, bot: p.bot || null, x, y, from: [x, y], to: null, cur: null, want: null, wantT: 0, hold: null,
        face: 'd', alive: true, bombs: 1, range: 2, speed: 0, shield: false, grace: 0, waitUntil: 0 };
    });
  }

  placeCrates() {
    const free = new Set(SPAWNS.flatMap(([x, y]) => [[x, y], [x ? x - 1 : 1, y], [x, y ? y - 1 : 1]]).map(([x, y]) => idx(x, y)));
    const crates = [];
    this.grid.forEach((c, i) => {
      if (c === '.' && !free.has(i) && this.rng() < this.level.crates) { this.grid[i] = 'c'; crates.push(i); }
    });
    for (let i = crates.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [crates[i], crates[j]] = [crates[j], crates[i]]; }
    const loot = [...Array(8).fill('bomb'), ...Array(8).fill('range'), ...Array(6).fill('speed'), ...Array(3).fill('shield')];
    loot.slice(0, crates.length).forEach((t, i) => this.hidden.set(crates[i], t));
  }

  player(id) { return this.players.find(p => p.id === id); }
  tileOf(p) { return [Math.round(p.x), Math.round(p.y)]; }
  standsOn(p, [x, y]) { const [px, py] = this.tileOf(p); return px === x && py === y; }
  bombAt(x, y) { return this.bombs.find(b => b.x === x && b.y === y); }
  solid(x, y) { return !inside(x, y) || this.grid[idx(x, y)] !== '.'; }
  open(x, y) { return !this.solid(x, y) && !this.bombAt(x, y); }
  speedOf(p) { return RULES.baseSpeed + p.speed * RULES.speedStep; }

  // ---------- Eingaben
  // hold: Taste oder Steuerkreuz wird gehalten. Ohne hold ist es ein Wisch, die Figur läuft von selbst weiter.
  steer(id, dir, hold = false) {
    const p = this.player(id);
    if (!p?.alive || typeof dir !== 'string' || !Object.hasOwn(DIRS, dir)) return;
    p.want = dir; p.wantT = RULES.wishTime; p.hold = hold ? dir : null;
  }
  halt(id) { const p = this.player(id); if (p) { p.want = null; p.cur = null; p.hold = null; } }
  dropBomb(id) {
    const p = this.player(id);
    if (!p?.alive || this.over) return false;
    const [x, y] = this.tileOf(p);
    if (this.bombAt(x, y) || this.grid[idx(x, y)] !== '.') return false;
    if (this.bombs.filter(b => b.owner === id).length >= p.bombs) return false;
    this.bombs.push({ id: this.nextBomb++, x, y, owner: id, t: RULES.fuse, range: p.range });
    this.events.push({ e: 'drop', x, y });
    return true;
  }

  // ---------- Ablauf
  step(dt) {
    if (this.over) return;
    this.time += dt;
    this.left = Math.max(0, this.left - dt);
    for (const p of this.players) if (p.alive) this.move(p, dt);
    this.stepBombs(dt);
    this.stepFlood(dt);
    this.collect();
    this.hurt();
    for (const p of this.players) p.grace = Math.max(0, p.grace - dt);
    const alive = this.players.filter(p => p.alive);
    if (this.endT === null && alive.length <= 1) this.endT = RULES.endDelay;
    if (this.endT !== null && (this.endT -= dt) <= 0) {
      this.over = true;
      this.winner = alive.length === 1 ? alive[0].id : null;
    }
  }

  // Figuren laufen von Feldmitte zu Feldmitte. Ein Wisch wird gemerkt, bis abgebogen werden kann.
  move(p, dt) {
    let dist = this.speedOf(p) * dt;
    if (p.want) { p.wantT -= dt; if (p.wantT <= 0 && p.want !== p.cur) p.want = null; }
    for (let guard = 0; guard < 6 && dist > EPS; guard++) {
      if (!p.to) {
        const cx = Math.round(p.x), cy = Math.round(p.y);
        if (p.bot) { p.cur = think(this, p); p.want = null; }
        else if (p.hold) { p.cur = this.heldDir(p, cx, cy); p.want = null; }
        else if (p.want && this.free(cx, cy, p.want)) { p.cur = p.want; p.want = null; }
        if (!p.cur) return;
        p.face = p.cur;
        if (!this.free(cx, cy, p.cur)) { p.cur = null; return; }
        const [dx, dy] = DIRS[p.cur];
        p.from = [cx, cy]; p.to = [cx + dx, cy + dy];
      } else if (!p.bot && (p.want = p.hold || p.want)) this.redirect(p);
      const [tx, ty] = p.to, rest = Math.abs(tx - p.x) + Math.abs(ty - p.y), go = Math.min(rest, dist);
      p.x += Math.sign(tx - p.x) * Math.min(go, Math.abs(tx - p.x));
      p.y += Math.sign(ty - p.y) * Math.min(go, Math.abs(ty - p.y));
      dist -= go;
      if (go >= rest - EPS) { p.x = tx; p.y = ty; p.to = null; }
    }
  }
  // Gehaltene Richtung; wer etwas zu früh abbiegt, läuft höchstens ein Feld weiter bis zur Lücke.
  heldDir(p, x, y) {
    if (this.free(x, y, p.hold)) return p.hold;
    if (!p.cur || p.cur === p.hold || p.cur === OPPOSITE[p.hold] || !this.free(x, y, p.cur)) return null;
    const [dx, dy] = DIRS[p.cur];
    return this.free(x + dx, y + dy, p.hold) ? p.cur : null;
  }
  free(x, y, dir) { const [dx, dy] = DIRS[dir]; return this.open(x + dx, y + dy); }

  // Mitten auf dem Weg: sofort umdrehen oder eine knapp verpasste Abzweigung noch erwischen.
  redirect(p) {
    const heading = Object.keys(DIRS).find(d => DIRS[d][0] === p.to[0] - p.from[0] && DIRS[d][1] === p.to[1] - p.from[1]);
    if (p.want === heading) { p.cur = heading; p.want = null; return; }
    const back = () => { [p.from, p.to] = [p.to, p.from]; };
    if (p.want === OPPOSITE[heading]) {
      if (!this.standsOn(p, p.from) && !this.open(...p.from)) { p.want = null; return; } // dort steht inzwischen ein Fass
      back(); p.cur = p.face = p.want; p.want = null; return;
    }
    const gone = Math.abs(p.x - p.from[0]) + Math.abs(p.y - p.from[1]);
    if (gone < 0.4 && this.free(...p.from, p.want) && !this.free(...p.to, p.want)) back();
  }

  blast(x, y, range) {
    const arms = {}, tiles = [[x, y]];
    for (const [d, [dx, dy]] of Object.entries(DIRS)) {
      arms[d] = 0;
      for (let n = 1; n <= range; n++) {
        const tx = x + dx * n, ty = y + dy * n;
        if (!inside(tx, ty)) break;
        const c = this.grid[idx(tx, ty)];
        if (c === '#' || c === '~') break;
        arms[d] = n; tiles.push([tx, ty]);
        if (c === 'c') break;
      }
    }
    return { arms, tiles };
  }

  stepBombs(dt) {
    for (const f of this.flames) f.t -= dt;
    this.flames = this.flames.filter(f => f.t > 0);
    this.reveal = this.reveal.filter(r => {
      if ((r.t -= dt) > 0) return true;
      if (this.grid[r.i] === '.') this.items.set(r.i, r.type);
      return false;
    });
    for (const b of this.bombs) b.t -= dt;
    const due = this.bombs.filter(b => b.t <= 0);
    if (!due.length) return;
    this.bombs = this.bombs.filter(b => b.t > 0);
    // Erst alle Reichweiten bestimmen, dann Kisten entfernen: gleichzeitige Explosionen teilen sich eine Kiste.
    const blasts = due.map(b => ({ b, ...this.blast(b.x, b.y, b.range) }));
    for (const { b, arms, tiles } of blasts) {
      this.flames.push({ x: b.x, y: b.y, arms, t: RULES.flame, owner: b.owner, tiles: new Set(tiles.map(([x, y]) => idx(x, y))) });
      this.events.push({ e: 'boom', x: b.x, y: b.y, r: b.range });
      for (const [x, y] of tiles) {
        const i = idx(x, y), other = this.bombAt(x, y);
        if (other) other.t = Math.min(other.t, RULES.chainDelay);
        this.items.delete(i);
        if (this.grid[i] === 'c') {
          this.grid[i] = '.';
          this.events.push({ e: 'crate', x, y });
          if (this.hidden.has(i)) { this.reveal.push({ i, type: this.hidden.get(i), t: RULES.flame }); this.hidden.delete(i); }
        }
      }
    }
  }

  // Nach Ablauf der Zeit läuft der Keller von außen nach innen voll Wasser.
  stepFlood(dt) {
    if (this.left > 0 || this.flood.ring >= LAST_RING) return;
    const f = this.flood;
    if ((f.t -= dt) > 0) return;
    if (f.warn < 0) { f.warn = f.ring + 1; f.t = RULES.floodWarn; this.events.push({ e: 'warn', ring: f.warn }); return; }
    f.ring = f.warn; f.warn = -1; f.t = RULES.floodPause;
    this.events.push({ e: 'flood', ring: f.ring });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ringOf(x, y) === f.ring) {
      const i = idx(x, y);
      if (this.grid[i] !== '#') this.grid[i] = '~';
      this.items.delete(i); this.hidden.delete(i);
    }
    this.bombs = this.bombs.filter(b => this.grid[idx(b.x, b.y)] !== '~');
    for (const p of this.players) if (p.to && this.grid[idx(...p.to)] === '~' && this.grid[idx(...this.tileOf(p))] !== '~') { [p.from, p.to] = [p.to, p.from]; p.cur = null; }
  }

  collect() {
    for (const p of this.players) {
      if (!p.alive) continue;
      const i = idx(...this.tileOf(p)), type = this.items.get(i);
      if (!type) continue;
      this.items.delete(i);
      if (type === 'bomb') p.bombs = Math.min(RULES.maxBombs, p.bombs + 1);
      if (type === 'range') p.range = Math.min(RULES.maxRange, p.range + 1);
      if (type === 'speed') p.speed = Math.min(RULES.maxSpeed, p.speed + 1);
      if (type === 'shield') p.shield = true;
      this.events.push({ e: 'item', id: p.id, type, x: p.x, y: p.y });
    }
  }

  hurt() {
    for (const p of this.players) {
      if (!p.alive) continue;
      const i = idx(...this.tileOf(p));
      if (this.grid[i] === '~') { this.kill(p.id, null, 'flood'); continue; }
      const fire = p.grace <= 0 && this.flames.find(f => f.tiles.has(i));
      if (!fire) continue;
      if (p.shield) { p.shield = false; p.grace = RULES.shieldGrace; this.events.push({ e: 'shield', id: p.id }); }
      else this.kill(p.id, fire.owner, 'fire');
    }
  }
  kill(id, by, why) {
    const p = this.player(id);
    if (!p?.alive) return;
    p.alive = false; p.to = null;
    this.events.push({ e: 'dead', id, by, why, x: p.x, y: p.y });
  }

  snapshot() {
    const r = n => Math.round(n * 100) / 100;
    return {
      g: this.grid.join(''), left: Math.ceil(this.left),
      p: this.players.map(p => [p.id, r(p.x), r(p.y), p.face, p.to ? 1 : 0, p.alive ? 1 : 0, p.shield ? 1 : 0, p.bombs, p.range, p.speed, p.grace > 0 ? 1 : 0]),
      b: this.bombs.map(b => [b.id, b.x, b.y, r(b.t)]),
      f: this.flames.map(f => [f.x, f.y, f.arms.l, f.arms.r, f.arms.u, f.arms.d, r(f.t / RULES.flame)]),
      i: [...this.items].map(([i, t]) => [i % W, Math.floor(i / W), t]),
      w: this.flood.warn,
    };
  }
}

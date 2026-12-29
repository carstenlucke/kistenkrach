// Computergegner: schaut, welche Felder wann brennen, und sucht sich sichere Wege.
import { W, H, DIRS } from '../public/js/shared.js';
import { RULES, idx, ringOf } from './game.js';

const SKILL = {
  leicht: { pause: [0.25, 0.8], bombChance: 0.35, attack: 0.5, blunder: 0.012, margin: 0.35 },
  mittel: { pause: [0, 0.25], bombChance: 0.8, attack: 3, blunder: 0.001, margin: 0.2 },
  schwer: { pause: [0, 0], bombChance: 1, attack: 7, blunder: 0, margin: 0.14 },
};

// Für jedes Feld eine Liste von Zeitfenstern [von, bis], in denen es tödlich ist.
export function dangerMap(game, extra) {
  const danger = Array.from({ length: W * H }, () => []);
  for (const f of game.flames) for (const i of f.tiles) danger[i].push([0, f.t]);
  const bombs = [...game.bombs, ...(extra ? [extra] : [])].map(b => ({ t: Math.max(0, b.t), i: idx(b.x, b.y), tiles: game.blast(b.x, b.y, b.range).tiles.map(([x, y]) => idx(x, y)) }));
  for (let changed = true; changed;) {
    changed = false;
    for (const a of bombs) for (const b of bombs) {
      const t = a.t + RULES.chainDelay;
      if (a !== b && b.t > t + 1e-9 && a.tiles.includes(b.i)) { b.t = t; changed = true; }
    }
  }
  for (const b of bombs) for (const i of b.tiles) danger[i].push([b.t, b.t + RULES.flame]);
  const { warn, ring, t } = game.flood;
  const soon = warn >= 0 ? warn : game.left < 4 ? ring + 1 : -1;
  if (soon >= 0) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ringOf(x, y) <= soon) danger[idx(x, y)].push([warn >= 0 ? t : game.left + RULES.floodWarn, Infinity]);
  return danger;
}
const clear = (list, from, to) => list.every(([a, b]) => to < a || from > b);

// Breitensuche mit Ankunftszeiten; betritt nur Felder, die dann gerade nicht brennen.
export function explore(game, p, danger, margin, blocked = -1) {
  const x0 = Math.round(p.x), y0 = Math.round(p.y), step = 1 / game.speedOf(p);
  const nodes = [{ x: x0, y: y0, n: 0, first: null }], seen = new Set([idx(x0, y0)]);
  for (let k = 0; k < nodes.length; k++) {
    const a = nodes[k];
    for (const [d, [dx, dy]] of Object.entries(DIRS)) {
      const x = a.x + dx, y = a.y + dy;
      if (!game.open(x, y)) continue;
      const i = idx(x, y), t = (a.n + 1) * step;
      if (i === blocked || seen.has(i) || !clear(danger[i], t - step / 2 - margin, t + step / 2 + margin)) continue;
      seen.add(i);
      nodes.push({ x, y, n: a.n + 1, first: a.first || d });
    }
  }
  for (const n of nodes) n.safe = danger[idx(n.x, n.y)].every(([, end]) => end < n.n * step - margin);
  return nodes;
}

function bombValue(game, p, x, y, skill) {
  let v = 0;
  for (const [tx, ty] of game.blast(x, y, p.range).tiles) {
    if (game.grid[idx(tx, ty)] === 'c') v += 3;
    if (game.players.some(q => q !== p && q.alive && Math.round(q.x) === tx && Math.round(q.y) === ty)) v += skill.attack;
  }
  return v;
}

// Liefert die nächste Laufrichtung oder null (stehen bleiben). Legt bei Bedarf selbst ein Fass.
export function think(game, p) {
  const skill = SKILL[p.bot] || SKILL.mittel, rnd = game.rng;
  let danger = dangerMap(game);
  const x = Math.round(p.x), y = Math.round(p.y), here = idx(x, y);
  const flee = nodes => {
    const safe = nodes.find(n => n.safe);
    if (safe) return safe.first;
    return nodes.reduce((a, b) => {
      const first = n => Math.min(Infinity, ...danger[idx(n.x, n.y)].map(([t]) => t));
      return first(b) > first(a) ? b : a;
    }).first;
  };
  if (danger[here].length) {
    if (rnd() < skill.blunder) { p.waitUntil = game.time + 0.4; return null; }
    if (game.time < p.waitUntil && p.bot === 'leicht') return null;
    return flee(explore(game, p, danger, skill.margin));
  }
  if (game.time < p.waitUntil) return null;
  const nodes = explore(game, p, danger, skill.margin);
  const canBomb = game.bombs.filter(b => b.owner === p.id).length < p.bombs && !game.bombAt(x, y);

  // Lohnt sich hier ein Fass, und komme ich danach noch weg?
  if (canBomb && bombValue(game, p, x, y, skill) > 0 && rnd() < skill.bombChance) {
    const after = dangerMap(game, { x, y, t: RULES.fuse, range: p.range });
    const way = explore(game, p, after, skill.margin + 0.1).find(n => n.safe && n.n > 0 && n.n / game.speedOf(p) < RULES.fuse - 0.4);
    if (way && game.dropBomb(p.id)) return way.first;
  }
  let best = null, bestV = 0;
  const rivals = game.players.filter(q => q !== p && q.alive);
  for (const n of nodes) {
    if (!n.safe || n.n === 0) continue;
    const item = game.items.get(idx(n.x, n.y));
    let v = item && !(item === 'shield' && p.shield) ? 12 / (n.n + 1) : 0;
    if (canBomb || n.n > 3) v += bombValue(game, p, n.x, n.y, skill) / (n.n + 2);
    const near = Math.min(...rivals.map(q => Math.abs(q.x - n.x) + Math.abs(q.y - n.y)));
    v += skill.attack * 0.12 / (near + 1) + rnd() * 0.04;
    if (v > bestV) { bestV = v; best = n; }
  }
  const [lo, hi] = skill.pause;
  if (hi) p.waitUntil = game.time + 1 / game.speedOf(p) + lo + rnd() * (hi - lo);
  return best ? best.first : null;
}

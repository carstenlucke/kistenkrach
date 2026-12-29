import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, RULES, SPAWNS, idx } from '../server/game.js';
import { LEVELS, W, H } from '../public/js/shared.js';

export const rngFrom = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const make = (o = {}) => new Game({ level: { ...LEVELS[0], crates: 0 }, players: [{ id: 'a' }, { id: 'b' }], rng: rngFrom(1), ...o });
const run = (g, s) => { for (let t = 0; t < s; t += 1 / 30) g.step(1 / 30); };

test('Levels: richtige Größe, Startecken frei, alles erreichbar', () => {
  for (const l of LEVELS) {
    assert.equal(l.map.length, H); l.map.forEach(r => assert.equal(r.length, W, l.id));
    const g = l.map.join('');
    for (const [x, y] of SPAWNS) for (const [a, b] of [[x, y], [x ? x - 1 : 1, y], [x, y ? y - 1 : 1]]) assert.equal(g[idx(a, b)], '.', l.id);
    const seen = new Set([0]), q = [0];
    while (q.length) { const i = q.pop(), x = i % W, y = (i - x) / W; for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (a >= 0 && b >= 0 && a < W && b < H && g[idx(a, b)] === '.' && !seen.has(idx(a, b))) { seen.add(idx(a, b)); q.push(idx(a, b)); } }
    assert.equal(seen.size, [...g].filter(c => c === '.').length, l.id + ' hat abgeschnittene Felder');
  }
});
test('Ein Wisch lässt die Figur bis zum Hindernis laufen', () => {
  const g = make(); g.steer('a', 'r'); run(g, 6);
  assert.deepEqual([g.player('a').x, g.player('a').y], [W - 1, 0]);
});
test('Vorgemerkter Wisch biegt an der nächsten Lücke ab', () => {
  const g = make(); g.steer('a', 'r'); run(g, 0.4); g.steer('a', 'd'); run(g, 5);
  assert.deepEqual([g.player('a').x, g.player('a').y], [2, H - 1]);
});
test('Antippen hält auf Feldmitte an', () => {
  const g = make(); g.steer('a', 'r'); run(g, 0.5); g.halt('a'); run(g, 1);
  const p = g.player('a'); assert.equal(p.x, Math.round(p.x)); assert.ok(p.x > 0 && p.x < 4);
});
test('Gehaltene Richtung: Loslassen hält an, Ecke wird erwischt, Kiste blockt nur solange sie steht', () => {
  let g = make(); g.steer('a', 'r', true); run(g, 0.5); g.halt('a'); run(g, 1); assert.equal(g.player('a').x, 2);
  g = make(); g.steer('a', 'r', true); run(g, 0.35); g.steer('a', 'd', true); run(g, 5); assert.deepEqual([g.player('a').x, g.player('a').y], [2, H - 1]);
  g = make(); g.grid[idx(2, 0)] = 'c'; g.steer('a', 'r', true); run(g, 2); assert.equal(g.player('a').x, 1); g.grid[idx(2, 0)] = '.'; run(g, 0.5); assert.ok(g.player('a').x > 1);
});
test('Explosion trifft, Säule schützt, Schild rettet einmal', () => {
  let g = make(); g.dropBomb('a'); run(g, RULES.fuse + 0.2); assert.equal(g.player('a').alive, false);
  g = make(); g.player('a').shield = true; g.dropBomb('a'); run(g, RULES.fuse + 0.9); assert.equal(g.player('a').alive, true); assert.equal(g.player('a').shield, false);
  g = make(); g.bombs.push({ id: 9, x: 1, y: 0, owner: 'b', t: 0.1, range: 5 }); Object.assign(g.player('a'), { x: 0, y: 1 }); run(g, 0.4); assert.equal(g.player('a').alive, true);
});
test('Kiste stoppt das Feuer und gibt ihr Extra frei', () => {
  const g = make(); g.grid[idx(4, 2)] = 'c'; g.hidden.clear(); g.hidden.set(idx(4, 2), 'range');
  g.bombs.push({ id: 9, x: 3, y: 2, owner: 'b', t: 0.05, range: 5 }); run(g, 0.2);
  assert.equal(g.flames[0].arms.r, 1); assert.equal(g.grid[idx(4, 2)], '.');
  run(g, 0.6); assert.equal(g.items.get(idx(4, 2)), 'range');
});
test('Kettenreaktion', () => {
  const g = make(); g.bombs.push({ id: 1, x: 4, y: 2, owner: 'b', t: 0.05, range: 3 }, { id: 2, x: 6, y: 2, owner: 'b', t: 2.5, range: 3 }); run(g, 0.4);
  assert.equal(g.bombs.length, 0);
});
test('Nur so viele Fässer wie erlaubt', () => {
  const g = make(); assert.equal(g.dropBomb('a'), true); assert.equal(g.dropBomb('a'), false);
  Object.assign(g.player('a'), { x: 2 }); assert.equal(g.dropBomb('a'), false);
});
test('Kaputte Richtungen werden ignoriert', () => {
  const g = make(); for (const d of [{ toString: 1 }, ['r'], null, 5, '__proto__', 'x']) g.steer('a', d, true);
  run(g, 0.5); assert.equal(g.player('a').x, 0);
});
test('Kein Zurück auf ein verlassenes Fass, davor schon', () => {
  for (const hold of [true, false]) {
    let g = make(); g.dropBomb('a'); g.steer('a', 'r', hold); while (g.player('a').x < 0.6) g.step(1 / 30);
    g.steer('a', 'l', hold); for (let i = 0; i < 30; i++) { g.step(1 / 30); assert.ok(g.player('a').x >= 0.6, 'läuft auf das Fass'); }
    g = make(); g.dropBomb('a'); g.steer('a', 'r', hold); g.step(1 / 30); g.step(1 / 30); assert.ok(g.player('a').x < 0.4);
    g.steer('a', 'l', hold); run(g, 0.5); assert.equal(g.player('a').x, 0);
  }
});
test('Hochwasser beendet jede Runde', () => {
  const g = make({ roundTime: 1 }); run(g, 60); assert.equal(g.over, true);
});
test('Computergegner: spielen zu Ende und sprengen sich selten selbst', () => {
  for (const [diff, limit] of [['leicht', 0.4], ['mittel', 0.2], ['schwer', 0.18]]) {
    let self = 0, n = 0, crates = 0, sum = 0;
    for (let s = 0; s < 40; s++) {
      const g = new Game({ level: LEVELS[s % LEVELS.length], rng: rngFrom(s + 1), players: ['a', 'b', 'c', 'd'].map(id => ({ id, bot: diff })) });
      let t = 0;
      while (!g.over && t < 260) { g.step(1 / 30); t += 1 / 30; for (const e of g.events) { if (e.e === 'crate') crates++; if (e.e === 'dead' && e.by === e.id) self++; } g.events.length = 0; }
      assert.equal(g.over, true, diff + ' Runde ' + s); n += 4; sum += t;
    }
    console.log(diff, 'Selbsttreffer', (self / n).toFixed(2), 'Kisten/Runde', (crates / 40).toFixed(0), 'Dauer', (sum / 40).toFixed(0) + 's');
    assert.ok(self / n <= limit, diff + ' ' + self / n); assert.ok(crates / 40 > 15);
  }
});

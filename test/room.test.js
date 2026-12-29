// Raum ohne Netzwerk: Pause, Abbrüche und Wiedereinstieg.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/room.js';

const run = (r, s) => { for (let t = 0; t < s; t += 1 / 30) r.tick(1 / 30); };
const client = id => { const log = []; return { id, log, ws: { readyState: 1, send: t => log.push(JSON.parse(t)) } }; };
const enter = (r, id, o = {}) => { const c = client(id); r.join(c, o); return c; };
const offlineFor = (r, id, s) => { r.lost(id); r.members.get(id).goneAt -= s * 1000; r.tick(1 / 30); };
const playing = (o = {}, ids = ['a']) => { const r = new Room(o.solo ? 'solo-a' : 'zusammen', o), c = ids.map(id => enter(r, id)); if (ids.length > 1) r.config.bots = 0; r.handle('a', { k: 'start' }); run(r, 3.5); assert.equal(r.phase, 'play'); return [r, ...c]; };

test('Kaputte Namen: Ersatzname statt Absturz', () => {
  for (const name of [{ toString: 1 }, ['x'], 7, null, undefined, '  ']) {
    const r = new Room('zusammen'); enter(r, 'a', { name, avatar: 'krah' });
    assert.equal(r.members.get('a').name, 'Krah');
    r.handle('a', { k: 'profile', name, avatar: { toString: 1 } }); assert.ok(r.members.get('a').name);
  }
});
test('Letzter Mitspieler geht: Raum kehrt in die Lobby zurück, auch aus der Pause', () => {
  for (const paused of [true, false]) {
    const [r] = playing(), w = enter(r, 'w', { watch: true });
    if (paused) r.handle('a', { k: 'pause', on: true });
    offlineFor(r, 'a', 21);
    assert.equal(r.phase, 'lobby'); assert.equal(w.log.at(-1).phase, 'lobby');
    const n = enter(r, 'n'); r.handle('n', { k: 'start' }); run(r, 1);
    assert.equal(r.phase, 'count'); assert.equal(r.paused, false); assert.equal(n.log.at(-1).k, 's');
  }
});
test('Partie läuft weiter, wenn noch jemand spielt oder nur ein Zuschauer geht', () => {
  const [r] = playing({}, ['a', 'b']); r.leave('b'); assert.notEqual(r.phase, 'lobby');
  const z = new Room('zusammen'); enter(z, 'w', { watch: true }); enter(z, 'v', { watch: true });
  z.handle('w', { k: 'start' }); run(z, 3.5); z.leave('v'); assert.equal(z.phase, 'play');
});
test('Solo: Abbruch pausiert, die Partie wartet 15 Minuten', () => {
  const [r] = playing({ solo: true });
  offlineFor(r, 'a', 14 * 60); assert.equal(r.members.size, 1); assert.equal(r.phase, 'play'); assert.equal(r.paused, true);
  const b = client('a'); r.resume(b); r.handle('a', { k: 'pause', on: false }); run(r, 3); assert.equal(b.log.at(-1).ph, 'play');
  offlineFor(r, 'a', 15 * 60 + 1); assert.equal(r.members.size, 0);
});
test('Abbruch und ersetzte Verbindung halten die Figur an', () => {
  const [r] = playing({}, ['a', 'b']);
  r.handle('a', { k: 'dir', d: 'r', hold: true }); r.lost('a'); assert.equal(r.game.player('a').hold, null);
  r.resume(client('a')); r.handle('a', { k: 'dir', d: 'r', hold: true }); r.resume(client('a')); assert.equal(r.game.player('a').hold, null);
});
test('Wiedereinstieg in der Pause bringt den Spielstand mit, ohne Ereignisse zu verschlucken', () => {
  const [r, , b] = playing({}, ['a', 'b']);
  r.handle('a', { k: 'bomb' }); r.handle('a', { k: 'pause', on: true });
  const again = client('a'); r.resume(again);
  const s = again.log.find(m => m.k === 's'); assert.ok(s); assert.equal(s.b.length, 1); assert.deepEqual(s.ev, []);
  r.handle('a', { k: 'pause', on: false }); run(r, 0.1); assert.ok(b.log.some(m => m.k === 's' && m.ev.some(e => e.e === 'drop')));
});
test('Wiedereinstieg nach dem Rundenende: Ergebnis nennt, wer nicht mehr mitspielt', () => {
  const [r] = playing({}, ['a', 'b']);
  r.game.over = true; r.game.winner = 'a'; r.tick(1 / 30); assert.equal(r.phase, 'pause');
  r.leave('b'); const b = enter(r, 'b');
  for (const k of ['start', 'result']) assert.equal(b.log.find(m => m.k === k).slots.find(s => s.id === 'b').left, true, k);
});

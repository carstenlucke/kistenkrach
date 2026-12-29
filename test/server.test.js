import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';

const connect = async (port, token) => {
  const ws = new WebSocket(`ws://localhost:${port}`), log = [];
  ws.on('message', d => log.push(JSON.parse(d)));
  await new Promise(r => ws.on('open', r));
  const c = { ws, log, send: m => ws.send(JSON.stringify(m)),
    wait: async (f, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { const m = log.findLast(f); if (m) return m; await new Promise(r => setTimeout(r, 15)); } throw Error('Zeitüberschreitung: ' + f); } };
  c.send({ k: 'hello', token });
  Object.assign(c, await c.wait(m => m.k === 'welcome').then(({ id, token }) => ({ id, token })));
  return c;
};
const withApp = async fn => { const app = createApp({ roundTime: 5 }); const port = await app.listen(0); try { await fn(port, app); } finally { await app.close(); } };

test('Zwei Handys: Lobby, Avatare eindeutig, Spiel, Steuerung, Wiedereinstieg', () => withApp(async port => {
  const a = await connect(port), b = await connect(port);
  a.send({ k: 'join', name: 'Anna', avatar: 'krah' }); await a.wait(m => m.k === 'lobby');
  b.send({ k: 'join', name: '<b>Ben</b>', avatar: 'krah' });
  const l = await a.wait(m => m.k === 'lobby' && m.members.length === 2);
  assert.equal(l.host, a.id); assert.notEqual(l.members[0].avatar, l.members[1].avatar); assert.ok(!/[<>]/.test(l.members[1].name));
  b.send({ k: 'config', config: { bots: 0 } }); b.send({ k: 'start' });
  a.send({ k: 'config', config: { bots: 1, wins: 1, level: 'wein' } }); a.send({ k: 'start' });
  const s = await b.wait(m => m.k === 'start');
  assert.equal(s.slots.length, 3); assert.equal(s.level, 'wein');
  await a.wait(m => m.k === 's' && m.ph === 'play');
  a.send({ k: 'bomb' }); await b.wait(m => m.k === 's' && m.b.length > 0);
  b.send({ k: 'pause', on: true }); assert.equal((await a.wait(m => m.k === 'pause' && m.on)).by, 'bBen/b'); a.send({ k: 'pause', on: false }); await b.wait(m => m.k === 'pause' && !m.on);
  b.ws.close(); await a.wait(m => m.k === 'lobby' && m.members.some(x => !x.online));
  const b2 = await connect(port, b.token); assert.equal(b2.id, b.id); await b2.wait(m => m.k === 'start');
  a.ws.close(); b2.ws.close();
}));
test('Solo: privat, Pause hält an, Partie endet', () => withApp(async port => {
  const a = await connect(port), b = await connect(port);
  a.send({ k: 'join', solo: true }); b.send({ k: 'join', solo: true });
  assert.equal((await a.wait(m => m.k === 'lobby')).members.length, 1);
  a.send({ k: 'config', config: { bots: 3, wins: 1, diff: 'leicht' } }); a.send({ k: 'start' });
  await a.wait(m => m.k === 's' && m.ph === 'play');
  a.send({ k: 'pause', on: true }); await a.wait(m => m.k === 'pause' && m.on);
  await new Promise(r => setTimeout(r, 100)); const states = () => a.log.filter(m => m.k === 's').length, n = states(); await new Promise(r => setTimeout(r, 300)); assert.equal(states(), n);
  a.send({ k: 'pause', on: false }); await a.wait(m => m.k === 's' && m.ph === 'count' && m.cd <= 2); await new Promise(r => setTimeout(r, 200)); await a.wait(m => m.k === 's' && m.ph === 'play' && m === a.log.at(-1)); a.send({ k: 'bomb' });
  await a.wait(m => m.k === 'result', 50000);
  a.ws.close(); b.ws.close();
}));
test('Fünfte Person schaut zu, kaputte Nachrichten schaden nicht', () => withApp(async port => {
  const all = []; for (let i = 0; i < 5; i++) { const c = await connect(port); c.send({ k: 'join' }); all.push(c); }
  const l = await all[0].wait(m => m.k === 'lobby' && m.members.length === 5);
  assert.deepEqual(l.members.map(m => m.watch), [false, false, false, false, true]);
  all[0].ws.send('kaputt'); all[0].ws.send('null'); all[0].send({ k: 'dir', d: '__proto__' }); all[0].send({ k: 'config', config: { bots: 99 } });
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/%2e%2e%2fpackage.json']) assert.notEqual((await fetch(`http://localhost:${port}${p}`)).status, 200);
  const info = await (await fetch(`http://localhost:${port}/api/info`)).json(); assert.ok(Array.isArray(info.urls));
  all.forEach(c => c.ws.close());
}));
test('Kaputte Nachrichten in der laufenden Runde beenden den Server nicht', () => withApp(async (port, app) => {
  const a = await connect(port);
  a.send({ k: 'join', name: { toString: 1 } }); await a.wait(m => m.k === 'lobby'); a.send({ k: 'start' }); await a.wait(m => m.k === 's' && m.ph === 'play');
  const later = async (f, n = a.log.length) => { await a.wait(m => a.log.lastIndexOf(m) >= n && f(m)); };
  a.send({ k: 'dir', d: { toString: 1 } }); a.send({ k: 'halt' }); await later(m => m.k === 'hb');
  // Auch ein unerwarteter Fehler in der Verarbeitung trifft nur diese eine Nachricht.
  const room = app.rooms.get('zusammen'), handle = room.handle, error = console.error, seen = [];
  console.error = (...x) => seen.push(x); room.handle = () => { throw Error('Testfehler'); };
  try { a.send({ k: 'bomb' }); const end = Date.now() + 2000; while (!seen.length && Date.now() < end) await new Promise(r => setTimeout(r, 10)); } finally { console.error = error; room.handle = handle; }
  assert.equal(seen.length, 1); assert.ok(seen[0].includes('bomb'));
  a.send({ k: 'pause', on: true }); await later(m => m.k === 'pause' && m.on); a.ws.close();
}));
test('Gleiches Token in zwei Tabs: nur der neuere spielt, auch vor dem Beitritt', () => withApp(async (port, app) => {
  const a = await connect(port), closed = new Promise(r => { a.ws.on('close', r); setTimeout(r, 3000, 'noch offen'); }), b = await connect(port, a.token);
  assert.equal(b.id, a.id); if (a.ws.readyState === 1) a.send({ k: 'join', name: 'Alt' });
  assert.equal(await closed, 4000);
  b.send({ k: 'join', name: 'Neu' }); await b.wait(m => m.k === 'lobby');
  assert.deepEqual([...app.rooms.get('zusammen').members.values()].map(m => m.name), ['Neu']);
  assert.equal(b.ws.readyState, 1); b.ws.close();
}));
test('Lebenszeichen kommt auch in der Lobby', () => withApp(async port => {
  const a = await connect(port); await a.wait(m => m.k === 'hb', 3000); a.ws.close();
}));

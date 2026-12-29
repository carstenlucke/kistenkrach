// HTTP-Server für die Spieldateien und WebSocket-Verbindung für das Spiel.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { Room } from './room.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };

// Adressen im Heimnetz; übliche WLAN-Bereiche und "en0" zuerst.
export function lanAddresses() {
  const rank = ([n, a]) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : 5) + (n === 'en0' ? -0.5 : /^(utun|bridge|vmnet|docker|tailscale)/.test(n) ? 4 : 0);
  return Object.entries(os.networkInterfaces()).flatMap(([n, l]) => l.filter(i => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map(i => [n, i.address])).sort((a, b) => rank(a) - rank(b)).map(([, a]) => a);
}

export function createApp({ roundTime } = {}) {
  const rooms = new Map();
  let port = 0;

  const server = http.createServer(async (req, res) => {
    const end = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }); res.end(req.method === 'HEAD' ? undefined : body); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, 'text/plain', '');
    let file;
    try { file = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return end(400, 'text/plain', ''); }
    if (file === '/api/info') {
      const urls = lanAddresses().map(a => `http://${a}:${port}`);
      const qr = urls[0] ? await QRCode.toString(urls[0], { type: 'svg', margin: 1, color: { dark: '#0e3c47', light: '#ffffff' } }) : '';
      return end(200, 'application/json', JSON.stringify({ urls, qr }));
    }
    const full = path.join(PUBLIC, file === '/' ? 'index.html' : file);
    if (!full.startsWith(PUBLIC + path.sep)) return end(404, 'text/plain; charset=utf-8', 'Nicht gefunden');
    try { end(200, TYPES[path.extname(full)] || 'application/octet-stream', await readFile(full)); } catch { end(404, 'text/plain; charset=utf-8', 'Nicht gefunden'); }
  });

  const tokens = new Map();
  const current = new Map(); // Client-ID -> einzige gültige Verbindung

  const wss = new WebSocketServer({ server, maxPayload: 2048 });
  wss.on('connection', ws => {
    const client = { id: null, ws, room: null };
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('message', data => {
      let msg; try { msg = JSON.parse(data); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      // Ein Fehler in einer einzelnen Nachricht darf nicht das Spiel aller beenden.
      try { receive(msg); } catch (e) { console.error('Fehler bei Nachricht', typeof msg.k === 'string' ? msg.k : '?', e); }
    });
    const receive = msg => {
      if (msg.k === 'hello') {
        if (client.id) return;
        // Das Token bleibt geheim auf dem Gerät; andere sehen nur die öffentliche ID.
        const old = typeof msg.token === 'string' ? tokens.get(msg.token) : null;
        const token = old ? msg.token : randomBytes(16).toString('hex');
        client.id = old?.id ?? randomBytes(6).toString('hex');
        tokens.set(token, { id: client.id, seen: Date.now() });
        ws.send(JSON.stringify({ k: 'welcome', id: client.id, token }));
        const before = current.get(client.id);
        current.set(client.id, ws);
        before?.close(4000, 'ersetzt');
        const room = [...rooms.values()].find(r => r.members.has(client.id));
        if (room) { client.room = room; room.resume(client); }
        else ws.send(JSON.stringify({ k: 'home' }));
        return;
      }
      if (!client.id || current.get(client.id) !== ws) return; // nach dem Ersetzen können noch alte Nachrichten eintreffen
      if (msg.k === 'join') {
        client.room?.leave(client.id);
        const id = msg.solo ? 'solo-' + client.id : 'zusammen';
        if (!rooms.has(id)) rooms.set(id, new Room(id, { solo: !!msg.solo, roundTime }));
        client.room = rooms.get(id);
        client.room.join(client, msg);
      } else if (msg.k === 'leave') { client.room?.leave(client.id); client.room = null; ws.send(JSON.stringify({ k: 'home' })); }
      else client.room?.handle(client.id, msg);
    };
    ws.on('close', () => {
      if (current.get(client.id) === ws) current.delete(client.id);
      if (client.room?.members.get(client.id)?.ws === ws) client.room.lost(client.id);
    });
  });

  let last = performance.now(), acc = 0;
  const loop = setInterval(() => {
    const now = performance.now();
    acc = Math.min(acc + (now - last) / 1000, 0.2); last = now;
    while (acc >= 1 / 30) {
      acc -= 1 / 30;
      for (const [id, r] of rooms) { r.tick(1 / 30); if (!r.members.size) rooms.delete(id); }
    }
  }, 1000 / 60);
  const beat = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
    for (const [t, v] of tokens) if (Date.now() - v.seen > 864e5) tokens.delete(t);
  }, 5000);
  // Lebenszeichen für die Handys: bleibt es aus, verbinden sie sich neu.
  const pulse = setInterval(() => { for (const ws of wss.clients) if (ws.readyState === 1) ws.send('{"k":"hb"}'); }, 2000);

  return {
    rooms,
    listen: (want, tries = 10) => new Promise((ok, no) => {
      const attempt = p => {
        const fail = e => { if (e.code === 'EADDRINUSE' && p && p < want + tries) attempt(p + 1); else no(e); };
        server.once('error', fail);
        server.listen(p, () => { server.off('error', fail); port = server.address().port; ok(port); });
      };
      wss.on('error', () => {});
      attempt(want);
    }),
    close: () => { clearInterval(loop); clearInterval(beat); clearInterval(pulse); for (const c of wss.clients) c.terminate(); return new Promise(r => server.close(r)); },
  };
}

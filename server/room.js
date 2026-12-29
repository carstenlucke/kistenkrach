// Ein Raum: Lobby, Runden und Punktestand. "zusammen" ist der gemeinsame Raum, Solo-Räume sind privat.
import { AVATARS, LEVELS, LEVEL_MIX, DIFFICULTIES, MAX_PLAYERS } from '../public/js/shared.js';
import { Game } from './game.js';

const COUNTDOWN = 3.2, ROUND_PAUSE = 4.5, GONE_AFTER = 20, SOLO_GONE_AFTER = 15 * 60, RESUME = 2.2, STEP = 1 / 30;
const clean = (s, fallback) => (typeof s === 'string' ? s : '').replace(/[\p{C}<>]/gu, '').trim().slice(0, 12) || fallback;

export class Room {
  constructor(id, { solo = false, roundTime } = {}) {
    this.id = id; this.solo = solo; this.roundTime = roundTime;
    this.members = new Map();
    this.config = { bots: 3, level: LEVEL_MIX, diff: solo ? 'mittel' : 'leicht', wins: 3 };
    this.phase = 'lobby'; this.slots = []; this.game = null; this.round = 0; this.paused = false; this.resumeT = 0; this.t = 0; this.result = null;
  }

  // ---------- Mitglieder
  get active() { return [...this.members.values()]; }
  get seated() { return this.active.filter(m => !m.watch); }
  get host() { return this.seated.find(m => m.ws) || this.active.find(m => m.ws) || null; }
  freeAvatar(wish, except) {
    const used = new Set(this.seated.filter(m => m !== except).map(m => m.avatar));
    if (AVATARS.some(a => a.id === wish) && !used.has(wish)) return wish;
    return AVATARS.find(a => !used.has(a.id)).id;
  }
  join(client, { name, avatar, watch }) {
    const m = { id: client.id, ws: client.ws, goneAt: 0, onlyWatch: !!watch, watch: !!watch || this.seated.length >= MAX_PLAYERS, name: '', avatar: '' };
    this.members.set(m.id, m);
    this.setProfile(m, name, avatar);
    this.sync(m);
    this.lobby();
  }
  setProfile(m, name, avatar) {
    if (!m.watch) m.avatar = this.freeAvatar(avatar, m); else m.avatar = AVATARS.some(a => a.id === avatar) ? avatar : AVATARS[0].id;
    m.name = clean(name, AVATARS.find(a => a.id === m.avatar).name);
  }
  // Nach Verbindungsabbruch oder Neuladen wieder einsteigen.
  resume(client) {
    const m = this.members.get(client.id);
    if (!m) return false;
    m.ws = client.ws; m.goneAt = 0;
    this.game?.halt(m.id); // die alte Verbindung kann ohne lost() ersetzt worden sein
    this.sync(m); this.lobby();
    return true;
  }
  lost(id) {
    const m = this.members.get(id);
    if (!m) return;
    m.ws = null; m.goneAt = Date.now();
    this.game?.halt(id);
    if (this.solo) this.pause(true, m.name);
    this.lobby();
  }
  leave(id) {
    if (!this.members.delete(id)) return;
    const s = this.slots.find(s => s.id === id);
    if (s && this.phase !== 'lobby') { s.left = true; this.game?.kill(id, null, 'left'); }
    // Ohne Mitspieler ist die Partie vorbei. Reine Computerpartien, die ein Zuschauer gestartet hat, laufen weiter.
    if (s && this.phase !== 'lobby' && !this.slots.some(s => !s.bot && !s.left)) { this.toLobby(); return; }
    if (this.phase === 'lobby') this.promote();
    this.lobby();
  }
  promote() { for (const m of this.active) if (m.watch && !m.onlyWatch && this.seated.length < MAX_PLAYERS) { m.watch = false; m.avatar = this.freeAvatar(m.avatar, m); } }

  // ---------- Nachrichten der Spieler
  handle(id, msg) {
    const m = this.members.get(id);
    if (!m) return;
    const isHost = this.host === m, g = this.phase === 'play' && !this.paused && this.resumeT <= 0 ? this.game : null;
    switch (msg.k) {
      case 'dir': g?.steer(id, msg.d, msg.hold === true); break;
      case 'halt': g?.halt(id); break;
      case 'bomb': g?.dropBomb(id); break;
      case 'profile': if (this.phase === 'lobby') { this.setProfile(m, msg.name, msg.avatar); this.lobby(); } break;
      case 'config': if (isHost && this.phase === 'lobby') { this.configure(msg.config || {}); this.lobby(); } break;
      case 'start': if (isHost && (this.phase === 'lobby' || this.phase === 'end')) this.startMatch(m); break;
      case 'lobby': if (isHost && this.phase === 'end') this.toLobby(); break;
      case 'pause': if (this.slots.some(s => s.id === id && !s.left)) this.pause(!!msg.on, m.name); break;
    }
  }
  // Jeder Mitspieler darf anhalten und weiterspielen. Danach zählt es kurz herunter, damit alle bereit sind.
  pause(on, by) {
    if (!['count', 'play', 'pause'].includes(this.phase) || on === this.paused) return;
    this.paused = on; this.pausedBy = by;
    if (!on && this.phase === 'play') this.resumeT = RESUME;
    for (const p of this.game.players) this.game.halt(p.id);
    this.send({ k: 'pause', on, by });
  }
  configure(c) {
    if (Number.isInteger(c.bots) && c.bots >= (this.solo ? 1 : 0) && c.bots < MAX_PLAYERS) this.config.bots = c.bots;
    if (c.level === LEVEL_MIX || LEVELS.some(l => l.id === c.level)) this.config.level = c.level;
    if (DIFFICULTIES.some(([d]) => d === c.diff)) this.config.diff = c.diff;
    if ([1, 3, 5].includes(c.wins)) this.config.wins = c.wins;
  }

  // ---------- Ablauf
  startMatch(by) {
    this.promote();
    const humans = this.seated.filter(m => m.ws), used = new Set(humans.map(m => m.avatar));
    const pool = AVATARS.filter(a => !used.has(a.id)).sort(() => Math.random() - 0.5);
    const bots = Array.from({ length: Math.min(this.config.bots, MAX_PLAYERS - humans.length) }, (_, i) => ({ id: 'bot' + i, name: pool[i].name, avatar: pool[i].id, bot: this.config.diff, score: 0 }));
    const slots = [...humans.map(m => ({ id: m.id, name: m.name, avatar: m.avatar, bot: null, score: 0 })), ...bots];
    if (slots.length < 2) { this.tell(by, { k: 'toast', text: 'Zum Starten fehlt noch jemand. Nimm Computergegner dazu oder warte auf Mitspieler.' }); return; }
    this.slots = slots; this.round = 0; this.paused = false;
    this.startRound();
  }
  startRound() {
    const pick = this.config.level === LEVEL_MIX ? LEVELS[this.round % LEVELS.length] : LEVELS.find(l => l.id === this.config.level);
    this.levelId = pick.id;
    this.game = new Game({ level: pick, players: this.slots.filter(s => !s.left), spawnShift: this.round, roundTime: this.roundTime });
    this.round++; this.phase = 'count'; this.resumeT = 0; this.t = COUNTDOWN; this.result = null;
    this.send(this.startMsg());
  }
  startMsg() { return { k: 'start', level: this.levelId, round: this.round, wins: this.config.wins, slots: this.slotList(), solo: this.solo }; }
  slotList() { return this.slots.map(({ id, name, avatar, bot, score, left }) => ({ id, name, avatar, bot: !!bot, score, left: !!left })); }

  tick(dt) {
    const wait = (this.solo ? SOLO_GONE_AFTER : GONE_AFTER) * 1000;
    for (const m of this.active) if (!m.ws && Date.now() - m.goneAt > wait) this.leave(m.id);
    if (this.phase === 'lobby' || this.paused) return;
    if (this.resumeT > 0) this.resumeT -= dt;
    else if (this.phase === 'count') {
      if ((this.t -= dt) <= 0) this.phase = 'play';
    } else if (this.phase === 'play') {
      // Sind nur noch Computergegner im Spiel, läuft der Rest im Zeitraffer.
      const humans = this.game.players.some(p => p.alive && !p.bot);
      for (let i = humans || this.game.endT !== null ? 1 : 4; i > 0 && !this.game.over; i--) this.game.step(STEP);
      if (this.game.over) this.endRound();
    } else if (this.phase === 'pause' && (this.t -= dt) <= 0) { this.startRound(); return; }
    this.broadcastState();
  }
  endRound() {
    const s = this.slots.find(s => s.id === this.game.winner);
    if (s) s.score++;
    const done = (s && s.score >= this.config.wins) || this.slots.filter(s => !s.left).length < 2;
    this.phase = done ? 'end' : 'pause'; this.t = ROUND_PAUSE;
    this.result = { k: 'result', winner: s ? s.id : null, final: done, slots: this.slotList() };
    this.send(this.result);
  }
  toLobby() { this.phase = 'lobby'; this.game = null; this.slots = []; this.result = null; this.paused = false; this.promote(); this.lobby(); }

  // ---------- Senden
  broadcastState() { if (this.game) this.send(this.stateMsg(this.game.events.splice(0))); }
  stateMsg(ev) {
    const s = this.game.snapshot();
    s.k = 's'; s.t = Date.now(); s.ph = this.phase; s.ev = ev;
    if (this.phase === 'count') s.cd = Math.ceil(this.t - 0.2);
    if (this.phase === 'play' && this.resumeT > 0) { s.ph = 'count'; s.cd = Math.ceil(this.resumeT - 0.2); }
    return s;
  }
  lobbyMsg() {
    const host = this.host;
    return { k: 'lobby', phase: this.phase, solo: this.solo, config: this.config, host: host?.id ?? null,
      members: this.active.map(m => ({ id: m.id, name: m.name, avatar: m.avatar, watch: m.watch, online: !!m.ws })) };
  }
  lobby() { this.send(this.lobbyMsg()); }
  sync(m) {
    this.tell(m, this.lobbyMsg());
    if (this.phase === 'lobby') return;
    this.tell(m, this.startMsg());
    if (this.result) this.tell(m, { ...this.result, slots: this.slotList() });
    // In der Pause kommen keine Spielzustände, deshalb hier einmal den aktuellen mitgeben.
    if (this.paused) { this.tell(m, { k: 'pause', on: true, by: this.pausedBy }); this.tell(m, this.stateMsg([])); }
  }
  tell(m, msg) { if (m?.ws?.readyState === 1) m.ws.send(JSON.stringify(msg)); }
  send(msg) { const text = JSON.stringify(msg); for (const m of this.members.values()) if (m.ws?.readyState === 1) m.ws.send(text); }
}

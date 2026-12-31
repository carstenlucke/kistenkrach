import { AVATARS, LEVELS, LEVEL_MIX, DIFFICULTIES, MAX_PLAYERS } from './shared.js';
import { spriteUrl } from './art.js';
import { Renderer } from './render.js';
import { bindInput } from './input.js';
import * as audio from './audio.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const avatarOf = id => AVATARS.find(a => a.id === id) || AVATARS[0];
const store = {
  get(k, d, s = localStorage) { try { return JSON.parse(s.getItem('kistenkrach.' + k)) ?? d; } catch { return d; } },
  set(k, v, s = localStorage) { try { s.setItem('kistenkrach.' + k, JSON.stringify(v)); } catch { /* privater Modus */ } },
};

const profile = store.get('profil', { name: '', avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)].id });
const opts = { music: true, musicVol: 50, sfx: true, sfxVol: 80, vib: true, swipe: false, hold: false, left: false, ...store.get('einstellungen', {}) };
const view = { screen: '', me: null, lobby: null, match: null, state: null, solo: false };
const renderer = new Renderer($('canvas'), $('stage'));
document.querySelectorAll('[data-icon]').forEach(i => { i.src = spriteUrl(i.dataset.icon); });

// ---------- Verbindung
const SILENCE = 8000, WAKE = 3000; // der Server meldet sich mindestens alle 2 Sekunden
let ws, retry = 0, lastMsg = 0, connected = false;
const send = m => { if ((connected || m.k === 'hello') && ws?.readyState === 1) ws.send(JSON.stringify(m)); };
function connect() {
  const mine = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  lastMsg = Date.now();
  ws.onopen = () => send({ k: 'hello', token: store.get('token', null, sessionStorage) });
  ws.onmessage = e => { if (mine !== ws) return; retry = 0; lastMsg = Date.now(); const m = JSON.parse(e.data); on[m.k]?.(m); };
  ws.onclose = e => {
    if (mine !== ws) return;
    if (e.code === 4000) { disconnected(); toast('Du spielst jetzt in einem anderen Fenster weiter.', 60000); return; }
    reconnect();
  };
}
function disconnected() { ws = null; input.stop(); connected = false; }
function reconnect() {
  disconnected();
  $('offline').hidden = false;
  setTimeout(connect, Math.min(3000, 400 * ++retry));
}
// Verschwindet der Laptop ohne Abschied aus dem WLAN, kommt kein onclose. Dann hilft nur die Stille.
setInterval(() => { if (!ws || document.hidden || Date.now() - lastMsg < SILENCE) return; const old = ws; reconnect(); old.close(); }, 1000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (view.solo && playing()) send({ k: 'pause', on: true }); }
  else { retry = 0; lastMsg = Math.max(lastMsg, Date.now() - SILENCE + WAKE); } // wartende Nachrichten erst ankommen lassen
});

const on = {
  welcome(m) { connected = true; view.me = m.id; store.set('token', m.token, sessionStorage); $('offline').hidden = true; },
  home() { setPaused(false); view.lobby = view.match = null; view.solo = false; $('result').hidden = true; show('home'); },
  lobby(m) {
    view.lobby = m; view.solo = m.solo;
    const me = m.members.find(x => x.id === view.me);
    if (me && !me.watch && me.avatar !== profile.avatar && m.phase === 'lobby') { toast(`${avatarOf(profile.avatar).name} ist schon vergeben. Du bist jetzt ${avatarOf(me.avatar).name}.`); profile.avatar = me.avatar; }
    if (m.phase === 'lobby') { setPaused(false); view.match = null; $('result').hidden = true; show('lobby'); drawLobby(); }
    else if (!$('result').hidden) resultButtons();
  },
  start(m) {
    view.match = m; view.state = null; view.count = null; setPaused(false); document.activeElement?.blur();
    $('result').hidden = true; banner('');
    $('game').classList.toggle('watch', !seated());
    drawScores(m.slots); show('game');
    renderer.setMatch(m.level, m.slots, view.me);
    toastOnce(m);
    audio.hurry(false);
  },
  s(m) { if (view.match) { renderer.push(m); hud(m); m.ev.forEach(sound); } },
  result(m) {
    input.dropSwipes();
    view.match.slots = m.slots; drawScores(m.slots); view.result = m;
    const w = m.slots.find(s => s.id === m.winner), playingToo = seated();
    $('rTitle').textContent = !w ? 'Unentschieden!' : m.final ? `${w.name} holt den Pokal!` : `${w.name} gewinnt die Runde`;
    $('rImg').hidden = !w; if (w) $('rImg').src = spriteUrl(w.avatar);
    $('rList').replaceChildren(...[...m.slots].sort((a, b) => b.score - a.score).map(scoreRow));
    resultButtons();
    $('toast').classList.remove('on');
    $('result').hidden = false;
    audio.sfx(w && (w.id === view.me || !playingToo) ? 'win' : 'lose'); audio.hurry(false);
  },
  pause(m) { setPaused(m.on, m.by); },
  toast(m) { toast(m.text); },
};
const isHost = () => view.lobby?.host === view.me;
const playing = () => view.screen === 'game' && view.match;
// Wer ausgeschieden und neu beigetreten ist, steht noch mit left in der Liste und schaut bis zum Ende zu.
const seated = () => !!view.match?.slots.some(s => s.id === view.me && !s.left);
const active = () => connected && playing() && $('settings').hidden && $('paused').hidden;
const steering = () => active() && $('result').hidden && seated();

// ---------- Bildschirme
function show(name) {
  if (view.screen !== name) { view.screen = name; for (const s of ['home', 'lobby', 'game']) $(s).hidden = s !== name; if (name === 'home') drawHome(); }
  $('pause').hidden = name !== 'game' || !seated();
  audio.music(name === 'game' ? 'spiel' : 'menue');
}
let toastT;
function toast(text, ms = 3200) { $('toast').textContent = text; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), ms); }
function toastOnce(m) { if ((m.round === 1 || view.fresh) && !seated()) toast(view.watchOnly ? 'Du schaust zu.' : 'Du schaust zu. In der nächsten Partie bist du dabei, wenn ein Platz frei ist.'); view.fresh = false; $('tip').classList.toggle('off', !KEYBOARD && m.round > 1); }

function avatarGrid(box, current, taken, pick) {
  box.replaceChildren(...AVATARS.map(a => {
    const b = el('button', { type: 'button', disabled: taken.has(a.id), onclick: () => { audio.sfx('tap'); pick(a.id); } }, el('img', { src: spriteUrl(a.id), alt: '' }), a.name);
    b.style.setProperty('--c', a.color); b.setAttribute('aria-pressed', a.id === current);
    return b;
  }));
}
function drawHome() { $('name').value = profile.name; avatarGrid($('homeAvatars'), profile.avatar, new Set(), id => { profile.avatar = id; store.set('profil', profile); drawHome(); }); }
function saveName() { profile.name = $('name').value.trim(); store.set('profil', profile); }
$('name').addEventListener('input', saveName);
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
const join = extra => { view.watchOnly = !!extra.watch; view.fresh = true; saveName(); audio.sfx('tap'); send({ k: 'join', ...profile, ...extra }); };
$('goTogether').onclick = () => join({});
$('goSolo').onclick = () => join({ solo: true });
$('goWatch').onclick = () => join({ watch: true });

fetch('/api/info').then(r => r.json()).then(({ urls, qr }) => {
  $('url').textContent = (urls[0] || location.origin).replace('http://', '');
  $('qr').innerHTML = qr; // kommt vom eigenen Server, enthält nur die eigene Adresse
}).catch(() => { $('url').textContent = location.host; });

function drawLobby() {
  const { members, config, solo } = view.lobby, host = isHost(), seated = members.filter(m => !m.watch), me = members.find(m => m.id === view.me);
  $('lobbyTitle').textContent = solo ? 'Allein spielen' : 'Zusammen';
  $('invite').hidden = solo;
  const bots = Math.min(config.bots, MAX_PLAYERS - seated.length);
  $('cards').replaceChildren(...seated.map(m => {
    const a = avatarOf(m.avatar), c = el('div', { className: m.id === view.me ? 'me' : '' }, el('img', { src: spriteUrl(m.avatar), alt: a.name }), el('p', {}, el('b', { textContent: m.name }), el('small', { textContent: !m.online ? 'Verbindung weg' : m.id === view.me ? 'Das bist du' : m.id === view.lobby.host ? 'Startet das Spiel' : 'Bereit' })));
    c.style.setProperty('--c', a.color); return c;
  }), ...Array.from({ length: MAX_PLAYERS - seated.length }, (_, i) => el('div', { className: 'free', textContent: i < bots ? 'Computer' : 'Freier Platz' })));
  const names = members.filter(m => m.watch).map(m => m.name);
  $('watchers').textContent = names.length ? `Schaut zu: ${names.join(', ')}` : '';
  segment('bots', (solo ? [1, 2, 3] : [0, 1, 2, 3]).map(n => [n, String(n)]), config.bots);
  segment('diff', DIFFICULTIES, config.diff);
  segment('wins', [[1, '1'], [3, '3'], [5, '5']], config.wins);
  $('level').value = config.level;
  $('config').inert = !host;
  $('start').hidden = !host;
  $('waiting').textContent = host ? '' : `${members.find(m => m.id === view.lobby.host)?.name ?? 'Jemand'} startet gleich das Spiel.`;
  const pick = me && !me.watch;
  $('pickTitle').hidden = $('lobbyAvatars').hidden = !pick;
  if (pick) avatarGrid($('lobbyAvatars'), me.avatar, new Set(seated.filter(m => m !== me).map(m => m.avatar)), id => { profile.avatar = id; store.set('profil', profile); send({ k: 'profile', ...profile }); });
}
function segment(key, list, current) {
  document.querySelector(`.seg[data-key=${key}]`).replaceChildren(...list.map(([v, text]) => {
    const b = el('button', { type: 'button', textContent: text, onclick: () => { audio.sfx('tap'); send({ k: 'config', config: { [key]: v } }); } });
    b.setAttribute('aria-pressed', v === current); return b;
  }));
}
$('level').append(...[[LEVEL_MIX, 'Immer wechseln'], ...LEVELS.map(l => [l.id, l.name])].map(([value, textContent]) => el('option', { value, textContent })));
$('level').onchange = e => send({ k: 'config', config: { level: e.target.value } });
$('start').onclick = () => { audio.sfx('tap'); send({ k: 'start' }); };
$('leave').onclick = () => send({ k: 'leave' });

// ---------- Anzeige im Spiel
function scoreRow(s) {
  const r = el('div', { className: 'score' + (s.id === view.me ? ' me' : '') }, el('img', { src: spriteUrl(s.avatar), alt: '' }), el('span', { textContent: s.name }), el('b', { textContent: s.score }));
  r.style.setProperty('--c', avatarOf(s.avatar).color); r.dataset.id = s.id; return r;
}
function drawScores(slots) { $('scores').replaceChildren(...slots.map(scoreRow)); }
const setText = (e, t) => { if (e.textContent !== t) e.textContent = t; };
let bannerT;
function banner(text, small = false, ms = 0) { clearTimeout(bannerT); $('banner').className = small ? 'small' : ''; $('banner').replaceChildren(...(text ? [el('span', { textContent: text })] : [])); if (ms) bannerT = setTimeout(() => banner(''), ms); }
function hud(m) {
  view.state = m;
  setText($('clock'), m.left > 0 ? `${Math.floor(m.left / 60)}:${String(m.left % 60).padStart(2, '0')}` : 'Flut!');
  $('clock').classList.toggle('wet', m.left <= 0);
  for (const p of m.p) {
    document.querySelector(`#scores [data-id="${CSS.escape(p[0])}"]`)?.classList.toggle('dead', !p[5]);
    if (p[0] === view.me) { setText($('sBomb'), String(p[7])); setText($('sRange'), String(p[8])); setText($('sSpeed'), String(p[9])); }
  }
  if (m.ph === 'count' && m.cd !== view.count) { view.count = m.cd; if (m.cd > 0) { banner(String(m.cd)); audio.sfx('tick'); } }
  if (m.ph === 'play' && view.count !== 'los') { if (view.count !== null) { banner('Los!', false, 700); audio.sfx('go'); } view.count = 'los'; input.resend(); if (!KEYBOARD) setTimeout(() => $('tip').classList.add('off'), 9000); }
}
const nameOf = id => view.match.slots.find(s => s.id === id)?.name ?? '';
const buzz = p => { if (opts.vib) try { navigator.vibrate?.(p); } catch { /* egal */ } };
function sound(e) {
  switch (e.e) {
    case 'boom': audio.sfx('boom', Math.min(1, e.r / 6)); break;
    case 'warn': audio.sfx('warn'); if (e.ring === 0) { banner('Das Wasser steigt! Ab in die Mitte!', true, 2600); audio.hurry(true); } break;
    case 'dead':
      audio.sfx('dead'); if (e.id === view.me) buzz([60, 40, 120]);
      toast(e.why === 'flood' ? `${nameOf(e.id)} ist baden gegangen.` : e.why === 'left' ? `${nameOf(e.id)} ist gegangen.` : e.by === e.id ? `${nameOf(e.id)} hat sich selbst erwischt.` : `${nameOf(e.by)} erwischt ${nameOf(e.id)}!`, 2200); break;
    case 'item': if (e.id === view.me) { audio.sfx('item'); buzz(15); toast({ bomb: 'Ein Fass mehr!', range: 'Größere Reichweite!', speed: 'Schneller!', shield: 'Schild: schützt dich einmal!' }[e.type], 1300); } break;
    default: audio.sfx(e.e);
  }
}
function resultButtons() {
  const f = view.result?.final, h = isHost();
  $('rButtons').hidden = !(f && h);
  $('rWait').textContent = !f ? 'Gleich geht es weiter …' : h ? '' : 'Warte auf die nächste Partie …';
}
$('again').onclick = () => send({ k: 'start' });
$('toLobby').onclick = () => send({ k: 'lobby' });

const input = bindInput({
  area: $('game'), pad: $('pad'), bombButton: $('bomb'), active, enabled: steering, swipeMode: () => opts.swipe, hold: d => send({ k: 'dir', d, hold: true }), holdMode: () => opts.hold,
  dir: d => send({ k: 'dir', d }), halt: () => send({ k: 'halt' }), bomb: () => { send({ k: 'bomb' }); buzz(12); },
  show: (x, y, d) => { const s = $('swipe'); s.style.transform = `translate(${x}px,${y}px) rotate(${{ r: 0, d: 90, l: 180, u: 270 }[d]}deg)`; s.classList.remove('show'); void s.offsetWidth; s.classList.add('show'); },
});

// ---------- Pause
function setPaused(on, by) {
  view.paused = on;
  $('pausedBy').textContent = on && !view.solo ? `${by} hat angehalten.` : '';
  $('resume').hidden = !seated();
  $('resumeWait').textContent = seated() ? '' : 'Gleich geht es weiter …';
  $('paused').hidden = !on;
  if (on) input.dropSwipes();
  document.activeElement?.blur();
}
const pauseGame = on => { if (connected && playing()) send({ k: 'pause', on }); };
$('pause').onclick = () => pauseGame(true);
$('resume').onclick = () => pauseGame(false);

// ---------- Einstellungen
const KEYBOARD = matchMedia('(hover: hover) and (pointer: fine)').matches;
// opts.left (für Linkshänder): Fass-Knopf links, Steuerkreuz rechts
const leftFor = side => (side === 'l') === opts.swipe;
function applyOptions() {
  audio.setOptions({ music: opts.music, musicVol: opts.musicVol / 100, sfx: opts.sfx, sfxVol: opts.sfxVol / 100 });
  document.body.classList.toggle('left', opts.left);
  document.body.classList.toggle('swipe', opts.swipe);
  $('holdRow').hidden = !opts.swipe;
  // Beim Wischen gibt es kein Steuerkreuz, dann zählt die Seite des Fass-Knopfs.
  $('sideLabel').textContent = opts.swipe ? 'Fass-Knopf' : 'Steuerkreuz';
  for (const b of $('side').children) b.setAttribute('aria-pressed', opts.left === leftFor(b.dataset.side));
  $('tip').textContent = KEYBOARD ? 'Pfeiltasten: laufen. Leertaste: Fass. P: Pause.' : opts.swipe ? 'Wische irgendwo: Deine Figur läuft los. Antippen: stehen bleiben.' : 'Drücken: laufen. Loslassen: stehen bleiben.';
  store.set('einstellungen', opts);
}
const FIELDS = { oMusic: 'music', oMusicVol: 'musicVol', oSfx: 'sfx', oSfxVol: 'sfxVol', oVib: 'vib', oSwipe: 'swipe', oHold: 'hold' };
for (const [id, key] of Object.entries(FIELDS)) {
  const f = $(id), check = f.type === 'checkbox';
  if (check) f.checked = opts[key]; else f.value = opts[key];
  f.addEventListener('input', () => { opts[key] = check ? f.checked : Number(f.value); applyOptions(); });
  if (key === 'sfxVol' || key === 'sfx') f.addEventListener('change', () => audio.sfx('boom', 0));
}
for (const b of $('side').children) b.onclick = () => { audio.sfx('tap'); opts.left = leftFor(b.dataset.side); applyOptions(); };
$('vibRow').hidden = !navigator.vibrate;
$('setFull').hidden = !document.documentElement.requestFullscreen;
function openSettings() { input.stop(); $('setLeave').hidden = view.screen === 'home'; $('settings').hidden = false; view.autoPause = view.solo && playing() && !view.paused; if (view.autoPause) pauseGame(true); }
function closeSettings() { $('settings').hidden = true; document.activeElement?.blur(); if (view.autoPause) pauseGame(false); view.autoPause = false; }
$('gear').onclick = openSettings;
$('setClose').onclick = closeSettings;
$('settings').addEventListener('click', e => { if (e.target === $('settings')) closeSettings(); });
addEventListener('keydown', e => {
  if (e.repeat || e.metaKey || e.ctrlKey) return;
  if (e.key === 'Escape' && !$('settings').hidden) closeSettings();
  else if (playing() && $('settings').hidden && (e.key === 'Escape' || e.code === 'KeyP')) pauseGame(!view.paused);
});
$('setLeave').onclick = () => { closeSettings(); send({ k: 'leave' }); };
for (const id of ['rLeave', 'pLeave']) $(id).onclick = () => send({ k: 'leave' });
$('setFull').onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); };
applyOptions();
for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(ev, audio.unlock, { capture: true, passive: true });

// ---------- Los
let prev = performance.now();
(function frame(now) { const dt = Math.min(.05, Math.max(0, (now - prev) / 1000)); prev = now; if (view.screen === 'game') renderer.draw(dt); requestAnimationFrame(frame); })(prev);
window.kistenkrach = { view, audio, renderer }; // zum Nachsehen in der Konsole
connect();

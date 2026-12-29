// Klang: Musik und Geräusche entstehen vollständig im Browser (WebAudio), ganz ohne Audiodateien.
// Beide Stücke sind eigens für Kistenkrach geschrieben.
let ctx, musicBus, duck, sfxBus, noiseBuf, timer, song = null, wanted = null, pos = 0, nextT = 0, fast = false;
let opts = { music: true, musicVol: 0.5, sfx: true, sfxVol: 0.8 };

const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const freq = n => { const m = /^([A-G])([#b]?)(\d)$/.exec(n); return 440 * 2 ** ((NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (m[3] - 4) * 12 - 9) / 12); };
const bars = s => s.trim().split('\n').flatMap(l => l.trim().split(/\s+/));

const SONGS = {
  // Runde: treibend, d-Dorisch, 16 Takte
  spiel: {
    bpm: 138,
    lead: bars(`D5 . A4 D5 F5 . E5 D5
      C5 . A4 . G4 A4 . .
      F5 . C5 F5 A5 . G5 F5
      G5 . D5 . B4 D5 G5 .
      A5 . F5 . D5 F5 A5 .
      Bb5 . A5 G5 F5 . D5 .
      E5 . G5 . C5 E5 G5 E5
      D5 . . A4 D5 . . .
      C5 . . F5 . . A5 .
      G5 . E5 . C5 . . .
      Bb4 . . D5 . . G5 .
      A5 . G5 E5 C#5 . . .
      A5 . . C6 . . A5 F5
      G5 . E5 G5 . E5 C5 .
      D5 . Bb4 D5 G5 . F5 .
      E5 . C#5 . A4 . . .`),
    chords: ['D F A', 'D F A', 'F A C', 'G B D', 'D F A', 'Bb D F', 'C E G', 'D F A', 'F A C', 'C E G', 'G Bb D', 'A C# E', 'F A C', 'C E G', 'G Bb D', 'A C# E'],
    bass: [0, null, 0, 12, null, 0, 7, 12], kick: '10001010', snare: '00100010', hat: 1,
  },
  // Menü: gemütlich, G-Dur, 8 Takte
  menue: {
    bpm: 96,
    lead: bars(`B4 . D5 . G4 . . A4
      B4 . . E5 D5 . B4 .
      C5 . E5 . G5 . E5 .
      D5 . . . A4 . . .
      G4 . B4 . D5 . . E5
      E5 . D5 B4 G4 . . .
      A4 . C5 . E5 . D5 C5
      B4 . A4 . G4 . . .`),
    chords: ['G B D', 'E G B', 'C E G', 'D F# A', 'G B D', 'E G B', 'A C E', 'D F# A'],
    bass: [0, null, null, 7, null, 0, null, 7], kick: '10000100', snare: '00100010', hat: 0.5,
  },
};

function init() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* nicht überall vorhanden */ }
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor(); comp.connect(ctx.destination);
  musicBus = ctx.createGain(); duck = ctx.createGain(); sfxBus = ctx.createGain();
  duck.connect(musicBus); musicBus.connect(comp); sfxBus.connect(comp);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  setOptions(opts);
  timer = setInterval(schedule, 50);
  if (wanted) music(wanted);
}
// Browser erlauben Ton erst nach einer Berührung.
export function unlock() { init(); if (ctx && ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {}); }
document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {}); });

export function setOptions(o) {
  opts = { ...opts, ...o };
  if (!ctx) return;
  musicBus.gain.setTargetAtTime(opts.music ? opts.musicVol ** 1.6 * 0.55 : 0, ctx.currentTime, 0.04);
  sfxBus.gain.setTargetAtTime(opts.sfx ? opts.sfxVol ** 1.6 * 1.1 : 0, ctx.currentTime, 0.02);
}

function tone(bus, type, f, t, len, vol, { to, cut, attack = 0.005 } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  if (cut) { const l = ctx.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = cut; o.connect(l); l.connect(g); } else o.connect(g);
  g.connect(bus); o.start(t); o.stop(t + len + 0.03);
}
function noise(bus, t, len, vol, { type = 'lowpass', f = 1000, to, q = 0.7, attack = 0.002 } = {}) {
  const s = ctx.createBufferSource(), l = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; l.type = type; l.Q.value = q; l.frequency.setValueAtTime(f, t);
  if (to) l.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(l); l.connect(g); g.connect(bus); s.start(t, Math.random()); s.stop(t + len + 0.03);
}

export function music(name, { quick = false } = {}) {
  wanted = name; fast = quick;
  if (!ctx || song === name) return;
  song = name; pos = 0; nextT = ctx.currentTime + 0.08;
}
export const hurry = on => { fast = on; };

function schedule() {
  if (!song || !ctx || ctx.state !== 'running') return;
  if (nextT < ctx.currentTime) nextT = ctx.currentTime + 0.05;
  const s = SONGS[song], len = 60 / (s.bpm * (fast ? 1.22 : 1)) / 2; // Achtel
  while (nextT < ctx.currentTime + 0.22) {
    const k = pos % 8, bar = Math.floor(pos / 8) % s.chords.length, t = nextT, chord = s.chords[bar].split(' ');
    const n = s.lead[pos % s.lead.length];
    if (n !== '.') { tone(duck, 'square', freq(n), t, len * 1.7, 0.13, { cut: 2400 }); tone(duck, 'triangle', freq(n), t, len * 2.2, 0.2); }
    if (s.bass[k] !== null) tone(duck, 'sawtooth', freq(chord[0] + '2') * 2 ** (s.bass[k] / 12), t, len * 1.1, 0.26, { cut: 520 });
    if (k % 2) chord.forEach(c => tone(duck, 'triangle', freq(c + '4'), t, len * 0.8, 0.06));
    if (s.kick[k] === '1') tone(duck, 'sine', 140, t, 0.16, 0.5, { to: 42 });
    if (s.snare[k] === '1') noise(duck, t, 0.13, 0.17, { type: 'bandpass', f: 1900 });
    noise(duck, t, 0.035, (k % 2 ? 0.075 : 0.045) * s.hat, { type: 'highpass', f: 7500 });
    nextT += len; pos++;
  }
}

const SFX = {
  drop: t => { tone(sfxBus, 'sine', 210, t, 0.12, 0.5, { to: 80 }); noise(sfxBus, t + 0.05, 0.4, 0.09, { type: 'highpass', f: 4200 }); },
  boom: (t, big = 0) => {
    noise(sfxBus, t, 0.95 + big * 0.3, 1, { f: 2600, to: 70 });
    tone(sfxBus, 'sine', 130, t, 0.6 + big * 0.2, 0.95, { to: 27 });
    tone(sfxBus, 'square', 85, t, 0.13, 0.25, { to: 38, cut: 800 });
    noise(sfxBus, t, 0.05, 0.6, { type: 'highpass', f: 2500 });
    duck.gain.cancelScheduledValues(t); duck.gain.setValueAtTime(0.35, t); duck.gain.linearRampToValueAtTime(1, t + 0.7);
  },
  crate: t => { for (let i = 0; i < 3; i++) noise(sfxBus, t + 0.05 + i * 0.045 + Math.random() * 0.02, 0.07, 0.3, { type: 'bandpass', f: 700 + Math.random() * 1100, q: 3 }); },
  item: t => ['E5', 'A5', 'C#6'].forEach((n, i) => tone(sfxBus, 'triangle', freq(n), t + i * 0.06, 0.18, 0.35)),
  shield: t => { tone(sfxBus, 'triangle', 1300, t, 0.35, 0.4, { to: 320 }); noise(sfxBus, t, 0.25, 0.22, { type: 'highpass', f: 5000 }); },
  dead: t => { tone(sfxBus, 'square', 620, t, 0.5, 0.2, { to: 90, cut: 1800 }); tone(sfxBus, 'sine', 200, t + 0.42, 0.22, 0.4, { to: 60 }); },
  warn: t => [0, 0.28].forEach(d => tone(sfxBus, 'triangle', 660, t + d, 0.22, 0.35, { to: 440 })),
  flood: t => { noise(sfxBus, t, 1.3, 0.55, { f: 300, to: 1500, attack: 0.3 }); for (let i = 0; i < 6; i++) tone(sfxBus, 'sine', 260 + Math.random() * 260, t + 0.2 + i * 0.13, 0.11, 0.2, { to: 720 }); },
  tick: t => tone(sfxBus, 'triangle', 523, t, 0.16, 0.4),
  go: t => { tone(sfxBus, 'triangle', 1046, t, 0.42, 0.42); tone(sfxBus, 'square', 784, t, 0.35, 0.1, { cut: 2500 }); },
  tap: t => tone(sfxBus, 'triangle', 700, t, 0.06, 0.22, { to: 950 }),
  win: t => ['G4', 'B4', 'D5', 'G5', 'D5', 'G5', 'B5'].forEach((n, i) => { tone(sfxBus, 'square', freq(n), t + i * 0.11, i > 5 ? 0.6 : 0.2, 0.16, { cut: 3000 }); tone(sfxBus, 'triangle', freq(n), t + i * 0.11, 0.3, 0.3); }),
  lose: t => ['E5', 'D5', 'Bb4', 'G4'].forEach((n, i) => tone(sfxBus, 'triangle', freq(n), t + i * 0.17, 0.3, 0.32)),
};
export function sfx(name, arg) { if (ctx && ctx.state === 'running' && opts.sfx) SFX[name](ctx.currentTime + 0.005, arg); }
export const audioState = () => ({ state: ctx?.state ?? 'none', song, pos, music: musicBus?.gain.value, sfx: sfxBus?.gain.value });

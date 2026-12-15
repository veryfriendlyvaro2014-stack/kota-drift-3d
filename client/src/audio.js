import { clamp } from './core/util.js';

let audio = null;
export function initAudio() {
  if (audio) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  const ctx = new AC(), master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
  const eg = ctx.createGain(); eg.gain.value = 0;
  const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; const o2 = ctx.createOscillator(); o2.type = 'square';
  o1.connect(f); o2.connect(f); f.connect(eg); eg.connect(master); o1.start(); o2.start();
  const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const noise = (type, freq, q) => { const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; const bf = ctx.createBiquadFilter(); bf.type = type; bf.frequency.value = freq; bf.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(bf); bf.connect(g); g.connect(master); s.start(); return g; };
  audio = { ctx, o1, o2, f, eg, skid: noise('bandpass', 1800, 1.2), wind: noise('lowpass', 500, 0.5), nb, master };
}
export function resumeAudio() {
  if (audio && audio.ctx.state === 'suspended') audio.ctx.resume();
}
// tone 0..3: knalpot aftermarket = lebih keras & lebih tinggi/garang
export function updateAudio(rpm, th, slip, speed, tone = 0) {
  if (!audio) return; const t = audio.ctx.currentTime, base = (38 + rpm * 150) * (1 + tone * 0.04);
  audio.o1.frequency.setTargetAtTime(base, t, 0.05); audio.o2.frequency.setTargetAtTime(base * 0.5, t, 0.05);
  audio.f.frequency.setTargetAtTime((500 + rpm * 1800 + th * 600) * (1 + tone * 0.28), t, 0.08);
  audio.eg.gain.setTargetAtTime(0.1 + th * 0.1 + tone * 0.03, t, 0.08);
  audio.skid.gain.setTargetAtTime(clamp(slip, 0, 1) * 0.22, t, 0.05);
  audio.wind.gain.setTargetAtTime(clamp(speed / 70, 0, 1) * 0.25, t, 0.1);
}
// letupan knalpot (backfire): semburan noise pendek + dentuman rendah
export function popSound(level = 1) {
  if (!audio) return; const c = audio.ctx, t = c.currentTime;
  for (let n = 0; n < 1 + level; n++) {
    const s = c.createBufferSource(); s.buffer = audio.nb; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 900; f.Q.value = 0.9;
    const g = c.createGain(), t0 = t + n * 0.07; g.gain.setValueAtTime(0.5, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
    s.connect(f); f.connect(g); g.connect(audio.master); s.start(t0, Math.random(), 0.12);
  }
  const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.18);
  const og = c.createGain(); og.gain.setValueAtTime(0.5, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.2); o.connect(og); og.connect(audio.master); o.start(t); o.stop(t + 0.22);
}
export function coinSound() {
  if (!audio) return; const c = audio.ctx, t = c.currentTime;
  for (const [f, d] of [[988, 0], [1319, 0.07]]) {
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f; const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.09, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.16);
    o.connect(g); g.connect(audio.master); o.start(t + d); o.stop(t + d + 0.18);
  }
}
export function impactSound(v) {
  if (!audio) return; const c = audio.ctx, s = c.createBufferSource(); s.buffer = audio.nb;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; const g = c.createGain(), t = c.currentTime;
  g.gain.setValueAtTime(clamp(v / 18, 0.1, 1) * 0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  s.connect(f); f.connect(g); g.connect(audio.master); s.start(t, Math.random(), 0.5);
}

// sirene polisi: dua nada bergantian ("wail"), keras menurut kedekatan polisi (0..1)
let siren = null;
export function sirenLevel(v) {
  if (!audio) return;
  if (!siren) {
    const c = audio.ctx, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = 'square'; f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.7; g.gain.value = 0;
    o.connect(f); f.connect(g); g.connect(audio.master); o.start(); siren = { o, g };
  }
  const t = audio.ctx.currentTime, ph = Math.floor(t * 2.2) % 2;
  siren.o.frequency.setTargetAtTime(ph ? 960 : 700, t, 0.03);
  siren.g.gain.setTargetAtTime(clamp(v, 0, 1) * 0.07, t, 0.15);
}

// ledakan mobil: dentuman rendah + semburan noise yang memudar; thud = tabrakan pintu garasi
export function explodeSound() {
  if (!audio) return; const c = audio.ctx, t = c.currentTime;
  const s = c.createBufferSource(); s.buffer = audio.nb; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(120, t + 1.4);
  const g = c.createGain(); g.gain.setValueAtTime(1.0, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.6); s.connect(f); f.connect(g); g.connect(audio.master); s.start(t, Math.random(), 1.7);
  const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(24, t + 0.9);
  const og = c.createGain(); og.gain.setValueAtTime(1.0, t); og.gain.exponentialRampToValueAtTime(0.001, t + 1.1); o.connect(og); og.connect(audio.master); o.start(t); o.stop(t + 1.2);
}
export function thudSound(power = 1) {
  if (!audio) return; const c = audio.ctx, t = c.currentTime;
  const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(110 + power * 20, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
  const g = c.createGain(); g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(g); g.connect(audio.master); o.start(t); o.stop(t + 0.32);
  const s = c.createBufferSource(); s.buffer = audio.nb; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 600; const ng = c.createGain(); ng.gain.setValueAtTime(0.5, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.2); s.connect(f); f.connect(ng); ng.connect(audio.master); s.start(t, Math.random(), 0.2);
}

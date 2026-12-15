// Perampok (dari server, id 240-244) dan status misi "Tangkap Perampok" di sisi klien. Server yang menentukan semuanya
// (kapan muncul, siapa yang menangkap); di sini hanya tampilan: manusia berjalan/berlari, HUD kemajuan, sinematik tangkapan.
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { on, serverNow } from '../net/client.js';
import { SnapBuffer } from '../net/interp.js';
import { say } from '../net/multiplayer.js';
import { createHuman, preloadHuman, faceYaw } from './human.js';
import { coinSound } from '../audio.js';
import { startCatch } from '../police/scenes.js';
import { INTERP_DELAY_MS } from '../../../shared/constants.js';
import { ROBBER } from '../../../shared/robber.js';

export const robber = { stage: null, n: 0, need: ROBBER.NEED };
const subs = [];
export const onRobberState = (fn) => subs.push(fn);
const fleet = new Map();   // id -> { human, buf, pose, seen }
const hud = $('robberHud');
preloadHuman();

export function setRobberState(st) {
  robber.stage = st?.stage || null; robber.n = st?.n || 0; robber.need = st?.need || ROBBER.NEED;
  renderHud(); subs.forEach((fn) => fn(robber));
}
export function renderHud() {
  const show = game.started && !game.cine && (robber.stage === 'active' || robber.stage === 'ready');
  hud.hidden = !show;
  if (!show) return;
  hud.querySelector('b').textContent = robber.stage === 'ready' ? `✅ ${robber.need}/${robber.need} perampok tertangkap` : `🕵️ Perampok tertangkap: ${robber.n}/${robber.need}`;
  hud.querySelector('small').textContent = robber.stage === 'ready' ? 'Temui polisi di dekat titik awal untuk mengambil hadiah.' : 'Cari perampok di jalanan kota, lalu tabrak untuk menangkapnya.';
}

on('car', (id, t, s) => {
  if (id < ROBBER.ID0 || id >= ROBBER.ID0 + ROBBER.MAX_ALIVE) return;
  let e = fleet.get(id);
  if (!e) { e = { human: null, buf: new SnapBuffer(), pose: {}, seen: 0 }; fleet.set(id, e); }
  e.buf.push(t, s); e.seen = performance.now();
});
on('robber', (m) => {
  switch (m.e) {
    case 'state': setRobberState(m); if (m.reward) { coinSound(); say(`🎉 Misi selesai! +${m.reward.toLocaleString('id-ID')} koin`); } break;
    case 'caught': setRobberState({ stage: m.ready ? 'ready' : 'active', n: m.n, need: m.need }); startCatch(m); break;
    case 'deny': say('Belum bisa sekarang.'); break;
  }
});
on('police', (m) => { if (m.e === 'robber-done') say(`🎖️ ${m.name} menyelesaikan misi Tangkap Perampok!`); });
on('disconnected', () => { for (const e of fleet.values()) e.human?.dispose(); fleet.clear(); });

export const robberList = () => [...fleet.values()].filter((e) => e.human).map((e) => e.human.root.position);   // (debug/uji)
let hudT = 0;
export function updateRobbers(dt) {
  hudT += dt; if (hudT > 0.5) { hudT = 0; renderHud(); }   // HUD ikut keadaan (mulai main / sinematik)
  const rt = serverNow() - INTERP_DELAY_MS, now = performance.now();
  for (const [id, e] of fleet) {
    if (now - e.seen > 1800) { e.human?.dispose(); fleet.delete(id); continue; }   // sudah hilang di server (tertangkap / habis waktu)
    const s = e.buf.sample(rt, e.pose); if (!s) continue;
    if (!e.human) { e.human = createHuman({ tint: 0x2c2c30, mask: true }); if (!e.human) continue; }
    const p = e.pose, sp = Math.hypot(s.vx, s.vz);
    e.human.root.position.set(p.x, 0, p.z);
    e.human.root.rotation.y = faceYaw(2 * Math.atan2(p.qy, p.qw));   // yaw dari quaternion pose (rotasi Y)
    e.human.play(sp > 5 ? 'sprint' : sp > 0.4 ? 'walk' : 'idle', 0.15, 1);
    e.human.update(dt);
  }
}

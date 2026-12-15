// Polisi di sisi klien: mobil polisi dari server (id 250-253), siapa yang sedang dikejar (terlihat SEMUA pemain), HUD, sirene.
// Keputusan (kapan dikejar/ditangkap) 100% di server (server/src/police.js); di sini hanya tampilan.
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { on, net, serverNow } from '../net/client.js';
import { RemoteCar } from '../car/remoteCar.js';
import { remotes, say, refreshRoster } from '../net/multiplayer.js';
import { chassis, placeCar } from '../car/localCar.js';
import { sirenLevel } from '../audio.js';
import { INTERP_DELAY_MS } from '../../../shared/constants.js';
import { POLICE, BRIDGE } from '../../../shared/bridge.js';
import { E } from '../../../shared/map.js';
import { startBusted, releaseBusted } from './busted.js';
import { startExit, startComplete } from './scenes.js';
import { onResume, onDoor } from './quest.js';

export const police = { chases: [], cars: [], me: false, nearest: Infinity, chasedIds: new Set() };
const fleet = new Map();   // id -> RemoteCar (polisi)
const bannerEl = $('policeBanner'), hudEl = $('chaseHud'), hudSub = $('chaseSub');

function applyState(m) {
  if (!m) return;
  police.chases = m.chases || []; police.cars = m.cars || [];
  police.chasedIds = new Set(police.chases.map((c) => c.id));
  police.me = police.chasedIds.has(net.id);
  const want = new Set(police.cars);
  for (const [id, c] of fleet) if (!want.has(id)) { c.dispose(); fleet.delete(id); }
  for (const id of want) if (!fleet.has(id)) fleet.set(id, new RemoteCar({ id, name: 'Polisi', color: 0, car: 'kota', police: true }));
  for (const r of remotes.values()) r.setWanted(police.chasedIds.has(r.id));
  render(); refreshRoster();
}

function render() {
  const others = police.chases.filter((c) => c.id !== net.id);
  bannerEl.hidden = !others.length;
  if (others.length) bannerEl.innerHTML = others.map((c) => `🚨 <b>${esc(c.name)}</b> sedang dikejar polisi (${c.n} mobil)`).join('<br>');
  hudEl.hidden = !police.me || game.cine === 'busted' || game.cine === 'scene';
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

on('welcome', (m) => applyState(m.police));
on('police', (m) => {
  switch (m.e) {
    case 'state': return applyState(m);
    case 'chase': return say(m.id === net.id ? '🚨 POLISI MENGEJARMU! Kabur atau berhenti.' : `🚨 ${m.name} mulai dikejar polisi!`);
    case 'escape': return say(m.id === net.id ? '✅ Kamu lolos dari polisi!' : `✅ ${m.name} berhasil kabur dari polisi`);
    case 'arrest': return say(`🚔 ${m.name} ditangkap polisi!`);
    case 'busted': return startBusted(m.ms, { mode: m.mode, fine: m.fine });
    case 'release': return releaseBusted(m);
    case 'resume': return onResume(m);
    case 'door': return onDoor(m);
    case 'exit': return startExit(m);
    case 'complete': return startComplete(m);
    case 'breakout': return say(`🔨 ${m.name} menjebol pintu garasi polisi!`);
    case 'won': return say(`🏁 ${m.name} lolos dari Pulau Polisi dan dapat Skin Polisi!`);
  }
});
on('car', (id, t, s) => { if (id >= POLICE.ID0) { const c = fleet.get(id); if (c) c.push(t, s); } });
on('disconnected', () => { for (const c of fleet.values()) c.dispose(); fleet.clear(); police.chases = []; police.cars = []; police.chasedIds.clear(); police.me = false; render(); });

// per frame (dipanggil dari main.js setelah updateNet)
let sirenT = 0;
export function updatePolice(dt) {
  const rt = serverNow() - INTERP_DELAY_MS, cp = chassis.position;
  let nearest = Infinity;
  for (const c of fleet.values()) {
    c.update(rt, dt);
    if (c.car.mesh.visible) nearest = Math.min(nearest, Math.hypot(c.position.x - cp.x, c.position.z - cp.z));
  }
  police.nearest = nearest;
  sirenLevel(game.started && nearest < 260 ? 1 - nearest / 260 : 0);
  if (police.me && game.cine !== 'busted' && game.cine !== 'scene') {
    sirenT += dt; if (sirenT > 0.25) { sirenT = 0; hudSub.textContent = Number.isFinite(nearest) ? `Polisi terdekat: ${Math.round(nearest)} m · berhenti = ditangkap` : 'Polisi mendekat…'; }
  }
  hudEl.hidden = !police.me || game.cine === 'busted' || game.cine === 'scene';
  // jatuh ke laut (jembatan/pulau): kembali ke gerbang kota; server mengizinkan lompatan ini hanya setelah benar-benar jatuh
  if (chassis.position.y < -13 && game.started) { placeCar(E - 14, BRIDGE.Z, 0); say('🌊 Kamu jatuh ke laut! Kembali ke gerbang kota.'); }
}
export const policeCars = () => [...fleet.values()].filter((c) => c.car.mesh.visible).map((c) => c.position);
export const isFleetId = (id) => id >= POLICE.ID0;

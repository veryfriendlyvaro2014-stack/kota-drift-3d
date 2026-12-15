// Misi "Kabur dari Pulau Polisi" di sisi klien: dikurung di garasi (tabrak pintu 5x, minimal 7 km/jam), kabur ke kota, selesai.
// Semua keputusan di server (server/src/room.js); di sini hanya tampilan, deteksi tabrakan pintu, dan petunjuk.
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { chassis, placeCar } from '../car/localCar.js';
import { sendJson } from '../net/client.js';
import { say } from '../net/multiplayer.js';
import { setJailDoor, doorBody, doorHit } from '../world/harbor.js';
import { thudSound } from '../audio.js';
import { QUEST } from '../../../shared/bridge.js';
import { addBustedEnd, addSceneEnd } from './hooks.js';

export const quest = { stage: null, hits: 0, need: QUEST.DOOR_HITS };
const el = $('questHud'), title = $('questTitle'), sub = $('questSub');

function render() {
  el.hidden = !quest.stage;
  if (quest.stage === 'jail') { title.textContent = '🔒 DIKURUNG DI POS POLISI'; sub.textContent = `Tabrak pintu garasi (${quest.hits}/${quest.need}) · minimal ${QUEST.DOOR_MIN_KMH} km/jam tiap tabrakan`; }
  else if (quest.stage === 'escape') { title.textContent = '🏃 KABUR KE KOTA!'; sub.textContent = 'Seberangi jembatan lewat gerbang sebelum polisi menangkapmu lagi (denda: setengah koin).'; }
}
export function enterJail() { quest.stage = 'jail'; quest.hits = 0; setJailDoor(true); render(); }
export function enterEscape() { quest.stage = 'escape'; setJailDoor(false); render(); }
export function clearQuest() { quest.stage = null; setJailDoor(false); render(); }

addBustedEnd((m) => { if (m && m.mode === 'jail') enterJail(); else clearQuest(); });
addSceneEnd((kind) => { if (kind === 'exit') enterEscape(); else if (kind === 'complete') clearQuest(); });

// masuk lagi saat misi berjalan: server menaruh kita di tahap terakhir
export function onResume(m) {
  quest.need = m.need || QUEST.DOOR_HITS;
  placeCar(m.x, m.z, m.yaw || 0);
  if (m.stage === 'jail') { enterJail(); say('🔒 Kamu masih dikurung di Pos Polisi. Jebol pintu garasi!'); } else { enterEscape(); say('🏃 Lanjutkan kabur ke kota!'); }
}
export function onDoor(m) { quest.hits = m.hits; quest.need = m.need || quest.need; render(); say(`🔨 Pintu retak! ${m.hits}/${m.need}`); }

// tabrakan dengan pintu garasi: dihitung bila kecepatan benturan >= 7 km/jam (server memeriksa lagi)
let lastLocal = 0;
chassis.addEventListener('collide', (e) => {
  if (quest.stage !== 'jail' || e.body !== doorBody) return;
  const now = performance.now(); if (now - lastLocal < 500) return;
  lastLocal = now;
  const kmh = Math.abs(e.contact.getImpactVelocityAlongNormal()) * 3.6;
  if (kmh < QUEST.DOOR_MIN_KMH) { say(`Terlalu pelan! Tabrak pintu minimal ${QUEST.DOOR_MIN_KMH} km/jam.`); return; }
  doorHit(); thudSound(kmh / 30); game.shake = Math.min(1, kmh / 40);
  sendJson({ t: 'police', e: 'door-hit', kmh: Math.round(kmh) });
});

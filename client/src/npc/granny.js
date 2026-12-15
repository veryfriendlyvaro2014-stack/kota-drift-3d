// Misi "Nenek & Kucing" di sisi klien: nenek (NPC pemberi misi), kucing (hiasan milik pemain bermisi), HUD petunjuk, dialog.
// Server yang memutuskan semuanya (terima misi, kucing ditemukan/bangun, selesai + hadiah mobil); di sini hanya tampilan.
import * as THREE from 'three';
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { scene } from '../core/renderer.js';
import { chassis, state } from '../car/localCar.js';
import { on, sendJson } from '../net/client.js';
import { say } from '../net/multiplayer.js';
import { typing } from '../input.js';
import { preloadHuman, makeGranny, makeCat } from './human.js';
import { startWake, startFinal } from '../police/scenes.js';
import { GRANNY, nearGranny, grannyDist } from '../../../shared/granny.js';

// stage: undefined = belum terbuka (misi polisi/perampok belum selesai), null = terbuka tapi belum diterima, 'search' | 'chase' | 'done'
export const granny = { stage: undefined };
const subs = [];
export const onGrannyState = (fn) => subs.push(fn);

const hud = $('grannyHud'), prompt = $('grannyPrompt'), box = $('grannyBox'), txt = $('grannyText'), btns = $('grannyBtns');
let open = false;
preloadHuman('genfemale'); preloadHuman('cat');

/* ---------------- penampilan ---------------- */
const ringMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12 });
const ring = new THREE.Mesh(new THREE.RingGeometry(GRANNY.TALK_DIST - 0.5, GRANNY.TALK_DIST, 48).rotateX(-Math.PI / 2), ringMat);
ring.position.set(GRANNY.NPC.x, 0.06, GRANNY.NPC.z); ring.visible = false; scene.add(ring);

// tulisan "Zzz" di atas kucing yang tidur
function zzzSprite() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d'); g.font = 'bold 44px sans-serif'; g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 6; g.textAlign = 'center';
  g.strokeText('Z z z', 64, 46); g.fillText('Z z z', 64, 46);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  s.scale.set(0.9, 0.45, 1); return s;
}

/* ---------------- kucing (di kota saat 'search', di Pos Polisi saat 'chase') ---------------- */
const catE = { h: null, z: null, mode: 'sleep', t: 0, pos: new THREE.Vector3(), home: new THREE.Vector3(), dir: new THREE.Vector3(), at: null };
const ry = (dx, dz) => Math.atan2(dx, dz);   // model menghadap +Z
// titik kucing untuk peta mini (null bila misi tidak sedang mencari kucing)
export const catTarget = () => (game.started ? catSpot() : null);
function catSpot() { return granny.stage === 'search' ? GRANNY.CAT1 : granny.stage === 'chase' ? GRANNY.CAT2 : null; }

function updateCat(dt) {
  const spot = catSpot();
  const wanted = !!spot && game.started && !game.cine && grannyDist(chassis.position.x, chassis.position.z, spot) < 220;
  if (!wanted) { if (catE.h) catE.h.root.visible = false; return; }
  if (!catE.h) {
    catE.h = makeCat(); if (!catE.h) return;
    catE.z = zzzSprite(); scene.add(catE.z);
  }
  const h = catE.h;
  if (catE.at !== spot) { catE.at = spot; catE.mode = 'sleep'; catE.home.set(spot.x, 0, spot.z); catE.pos.copy(catE.home); }
  h.root.visible = true;
  const px = chassis.position.x, pz = chassis.position.z;
  catE.t += dt;
  if (catE.mode === 'flee') {          // kabur dari mobil yang terlalu cepat
    catE.pos.addScaledVector(catE.dir, 6.5 * dt); h.root.rotation.y = ry(catE.dir.x, catE.dir.z); h.play('run');
    if (catE.t > 2.2) { catE.mode = 'wait'; catE.t = 0; h.root.visible = false; }
  } else if (catE.mode === 'wait') {   // bersembunyi sebentar lalu kembali
    h.root.visible = false;
    if (catE.t > 4) { catE.mode = 'back'; catE.t = 0; }
  } else if (catE.mode === 'back') {
    const d = catE.home.clone().sub(catE.pos), L = d.length();
    if (L < 0.4) { catE.mode = 'sleep'; catE.t = 0; catE.pos.copy(catE.home); }
    else { d.multiplyScalar(1 / L); catE.pos.addScaledVector(d, 2.2 * dt); h.root.rotation.y = ry(d.x, d.z); h.play('walk'); }
  } else {                              // tidur (kucing menghadap mobil saat diam)
    h.play('idle'); h.root.rotation.y = ry(px - catE.pos.x, pz - catE.pos.z) + 0.6;
  }
  h.root.position.set(catE.pos.x, 0, catE.pos.z);
  const asleep = catE.mode === 'sleep';
  catE.z.visible = asleep && h.root.visible;
  if (asleep) catE.z.position.set(catE.pos.x, 0.95 + 0.08 * Math.sin(performance.now() / 500), catE.pos.z);
  h.update(dt);
}
export function spookCat() {
  if (!catE.h || catE.mode !== 'sleep') return;
  catE.dir.set(catE.pos.x - chassis.position.x, 0, catE.pos.z - chassis.position.z);
  if (catE.dir.lengthSq() < 1e-6) catE.dir.set(0, 0, 1);
  catE.dir.normalize(); catE.mode = 'flee'; catE.t = 0;
}

/* ---------------- HUD petunjuk ---------------- */
const NAMES = ['utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut'];
// utara = -Z, timur = +X (jembatan & Pulau Polisi ada di timur kota)
const compass = (dx, dz) => NAMES[Math.round((((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360) / 45) % 8];
const round = (d) => (d < 60 ? Math.max(10, Math.round(d / 10) * 10) : Math.round(d / 50) * 50);
let hudKey = '';
function renderHud() {
  const stage = granny.stage;
  const show = game.started && !game.cine && (stage === 'search' || stage === 'chase');
  if (!show) { if (!hud.hidden) hud.hidden = true; return; }
  const kmh = Math.round(state.speed * 3.6), px = chassis.position.x, pz = chassis.position.z;
  let title, sub, bad = false;
  if (stage === 'search') {
    const d = grannyDist(px, pz, GRANNY.CAT1);
    if (d <= GRANNY.SPOT_DIST) {
      bad = kmh >= GRANNY.SLOW_KMH;
      title = bad ? `🐈 Terlalu cepat! ${kmh} km/jam` : `🐈 Kucing di dekat! Pelan terus…`;
      sub = `Kurangi kecepatan di bawah ${GRANNY.SLOW_KMH} km/jam supaya kucing tidak ketahuan, lalu dekati.`;
    } else { title = '🐈 Cari kucing nenek'; sub = `Dia tidur di pinggir jalan, ±${round(d)} m ke arah ${compass(GRANNY.CAT1.x - px, GRANNY.CAT1.z - pz)}.`; }
  } else {
    const d = grannyDist(px, pz, GRANNY.CAT2);
    title = '🐈 Kucing kabur! Cari lagi'; sub = `Dia main di gedung Pos Polisi, Pulau Polisi, ±${round(d)} m ke arah ${compass(GRANNY.CAT2.x - px, GRANNY.CAT2.z - pz)}.`;
  }
  const key = title + sub + bad;
  if (key !== hudKey) { hudKey = key; hud.querySelector('b').textContent = title; hud.querySelector('small').textContent = sub; hud.classList.toggle('bad', bad); }
  if (hud.hidden) hud.hidden = false;
}

/* ---------------- dialog ---------------- */
function render() {
  btns.replaceChildren();
  const add = (label, fn, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.className = cls; b.addEventListener('click', fn); btns.appendChild(b); };
  const s = granny.stage;
  if (s === null) {
    txt.innerHTML = `Aduh, tolong aku, Nak! <b>Kucingku hilang</b>. Biasanya dia tidur di pinggir jalan di <b>barat laut kota</b>. Dia penakut: <b>dekati pelan-pelan, di bawah ${GRANNY.SLOW_KMH} km/jam</b>, ya. Mau membantu nenek?`;
    add('Terima misi', () => sendJson({ t: 'granny', e: 'accept' }), 'ok'); add('Nanti', close);
  } else if (s === 'search') {
    txt.innerHTML = `Kucingku belum ketemu, Nak. Cari di pinggir jalan di barat laut kota, dan ingat: <b>di bawah ${GRANNY.SLOW_KMH} km/jam</b> saat mendekat supaya dia tidak kabur.`;
    add('Siap!', close, 'ok');
  } else if (s === 'chase') {
    txt.innerHTML = 'Kucingku kabur lagi? Dia suka main di <b>gedung Pos Polisi di Pulau Polisi</b>. Coba cari di sana, ya!';
    add('Siap!', close, 'ok');
  } else { txt.innerHTML = 'Terima kasih banyak, Nak. Kucingku sudah pulang dengan selamat!'; add('Sama-sama', close, 'ok'); }
}
function show(on) {
  open = on; box.hidden = !on; game.frozen = on ? true : game.frozen && false;
  if (on) { for (const k in window.__g?.keys || {}) window.__g.keys[k] = false; render(); }
}
const close = () => show(false);

addEventListener('keydown', (e) => {
  if (typing(e)) return;
  if (e.code === 'Escape' && open) { close(); return; }
  if (e.code === 'KeyE' && !open && !prompt.hidden) show(true);
});

/* ---------------- state & pesan server ---------------- */
function setState(stage) { granny.stage = stage || null; subs.forEach((fn) => fn(granny)); if (open) render(); }
on('granny', (m) => {
  switch (m.e) {
    case 'state': setState(m.stage); break;
    case 'spot': say(`🐾 Kucing terlihat! Pelan-pelan, di bawah ${m.slow || GRANNY.SLOW_KMH} km/jam.`); break;
    case 'spook': spookCat(); say('😾 Kucing kaget dan kabur karena kamu terlalu cepat! Tunggu sebentar, lalu dekati lebih pelan.'); break;
    case 'found': setState('chase'); startWake(m); break;
    case 'done': setState('done'); startFinal(m); break;
    case 'deny': say('Belum bisa sekarang.'); break;
  }
});
on('police', (m) => { if (m.e === 'granny-done') say(`🐈 ${m.name} menyelesaikan misi Nenek & Kucing!`); });
on('disconnected', () => { if (open) close(); granny.stage = undefined; });

let human = null;
export function updateGranny(dt) {
  const vis = granny.stage !== undefined && game.started;
  ring.visible = vis;
  if (vis && !human) {
    human = makeGranny();
    if (human) { human.root.position.set(GRANNY.NPC.x, 0, GRANNY.NPC.z); human.root.rotation.y = ry(-Math.cos(GRANNY.NPC.yaw), Math.sin(GRANNY.NPC.yaw)); human.play('idle'); }
  }
  if (human) { human.root.visible = vis; if (vis) human.update(dt); }
  if (vis) ringMat.opacity = 0.5 + 0.35 * Math.sin(performance.now() / 380);
  const near = vis && !open && !game.menu && !game.cine && !game.raceActive && nearGranny(chassis.position.x, chassis.position.z) && state.speed * 3.6 < 30;
  prompt.hidden = !near;
  if (open && (!vis || game.cine || !nearGranny(chassis.position.x, chassis.position.z, 3))) close();
  updateCat(dt);
  renderHud();
}

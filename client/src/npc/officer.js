// NPC polisi pemberi misi "Tangkap Perampok": berdiri di tepi jalan dekat titik spawn, hanya terlihat oleh pemain yang sudah menyelesaikan
// misi polisi (punya Skin Polisi). Tekan E di dekatnya untuk bicara. Server memeriksa ulang syarat (jarak, misi polisi selesai).
import * as THREE from 'three';
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { scene } from '../core/renderer.js';
import { chassis, state } from '../car/localCar.js';
import { garage } from '../shop/shop.js';
import { sendJson } from '../net/client.js';
import { typing } from '../input.js';
import { createHuman, faceYaw } from './human.js';
import { robber, onRobberState } from './robbers.js';
import { ROBBER, nearNpc } from '../../../shared/robber.js';

const prompt = $('npcPrompt'), box = $('npcBox'), txt = $('npcText'), btns = $('npcBtns');
let human = null, open = false;
const ringMat = new THREE.MeshBasicMaterial({ color: 0x2bd4ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12 });
const ring = new THREE.Mesh(new THREE.RingGeometry(ROBBER.TALK_DIST - 0.5, ROBBER.TALK_DIST, 48).rotateX(-Math.PI / 2), ringMat);
ring.position.set(ROBBER.NPC.x, 0.06, ROBBER.NPC.z); ring.visible = false; scene.add(ring);

const visible = () => garage.skins.includes('police');   // hanya yang sudah menyelesaikan misi polisi

function render() {
  const money = ROBBER.REWARD_COINS.toLocaleString('id-ID');
  btns.replaceChildren();
  const add = (label, fn, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.className = cls; b.addEventListener('click', fn); btns.appendChild(b); };
  if (robber.stage === null) {
    txt.innerHTML = `Halo! Kota ini dihantui <b>perampok</b> yang berkeliaran di jalanan. Aku butuh bantuanmu: <b>tangkap minimal ${ROBBER.NEED} perampok</b> dengan menabraknya. Kalau berhasil, ada hadiah <b>${money} koin</b>. Mau bantu?`;
    add('Terima misi', () => sendJson({ t: 'robber', e: 'accept' }), 'ok'); add('Nanti', close);
  } else if (robber.stage === 'active') {
    txt.innerHTML = `Sudah <b>${robber.n}/${robber.need}</b> perampok tertangkap. Terus cari di jalanan kota, ya. Mereka kabur kalau kamu mendekat!`;
    add('Siap!', close, 'ok');
  } else if (robber.stage === 'ready') {
    txt.innerHTML = `Kerja bagus! Kamu menangkap <b>${robber.need} perampok</b>. Ini hadiahmu: <b>${money} koin</b>.`;
    add('Ambil hadiah', () => sendJson({ t: 'robber', e: 'claim' }), 'ok');
  } else { txt.innerHTML = 'Terima kasih atas bantuanmu. Kota jadi jauh lebih aman!'; add('Sama-sama', close, 'ok'); }
}
function show(on) {
  open = on; box.hidden = !on; game.frozen = on ? true : game.frozen && false;
  if (on) { for (const k in window.__g?.keys || {}) window.__g.keys[k] = false; render(); }
}
const close = () => show(false);
onRobberState(() => { if (open) render(); });

addEventListener('keydown', (e) => {
  if (typing(e)) return;
  if (e.code === 'Escape' && open) { close(); return; }
  if (e.code === 'KeyE' && !open && !prompt.hidden) show(true);
});

export function updateOfficer(dt) {
  const vis = visible() && game.started;
  ring.visible = vis;
  if (vis && !human) {
    human = createHuman();
    if (human) { human.root.position.set(ROBBER.NPC.x, 0, ROBBER.NPC.z); human.root.rotation.y = faceYaw(ROBBER.NPC.yaw); human.play('idle'); }
  }
  if (human) { human.root.visible = vis; if (vis) human.update(dt); }
  if (vis) ringMat.opacity = 0.5 + 0.35 * Math.sin(performance.now() / 380);
  const near = vis && !open && !game.menu && !game.cine && !game.raceActive && nearNpc(chassis.position.x, chassis.position.z) && state.speed * 3.6 < 30;
  prompt.hidden = !near;
  if (open && (!vis || game.cine || !nearNpc(chassis.position.x, chassis.position.z, 3))) close();   // menjauh / sinematik: tutup dialog
}

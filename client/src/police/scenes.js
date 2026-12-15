// Dua sinematik misi: (1) keluar garasi setelah pintu jebol, (2) MISSION COMPLETE (kabur di jembatan, slow-motion, polisi meledak).
// Murni skrip kamera + kendaraan visual; keputusan game ada di server (pesan 'exit' / 'complete').
import * as THREE from 'three';
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { chassis, car, placeCar } from '../car/localCar.js';
import { createCarVisual, disposeCarVisual, updateSiren } from '../car/carModel.js';
import { poseWheels } from '../car/remoteCar.js';
import { setJailDoor, breakDoor, doorIsSolid } from '../world/harbor.js';
import { explode, updateExplosion, clearExplosion } from '../fx/explosion.js';
import { sirenLevel, thudSound } from '../audio.js';
import { BRIDGE, STATION, QUEST } from '../../../shared/bridge.js';
import { setServerSave } from '../shop/shop.js';
import { onSceneEnd } from './hooks.js';

const html = document.documentElement;
const S = { kind: null, t: 0, rt: 0, curve: null, L: 0, s: 0, v: 0, spin: 0, yaw: 0, cops: [], m: null, scale: 1, slowAt: -1, exploded: false, camFix: null, textOn: false, fade: false, timer: 0 };
const Yax = new THREE.Vector3(0, 1, 0), Zax = new THREE.Vector3(0, 0, 1), spinQ = new THREE.Quaternion();
const P0 = { p: new THREE.Vector3(), t: new THREE.Vector3(), yaw: 0 }, P1 = { p: new THREE.Vector3(), t: new THREE.Vector3(), yaw: 0 };
const yawOf = (dx, dz) => Math.atan2(dz, -dx);
const curveOf = (pts) => new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0.47, z)), false, 'centripetal');

function pathPose(s, lat, out) {
  const u = Math.min(1, Math.max(0, s / S.L));
  S.curve.getPointAt(u, out.p); S.curve.getTangentAt(u, out.t);
  out.p.x += -out.t.z * lat; out.p.z += out.t.x * lat;
  out.yaw = yawOf(out.t.x, out.t.z);
  return out;
}
function place(vis, pose, steer, spin) {
  vis.mesh.position.copy(pose.p); vis.mesh.quaternion.setFromAxisAngle(Yax, pose.yaw); vis.mesh.updateMatrixWorld();
  poseWheels(vis, vis.mesh, steer, spinQ.setFromAxisAngle(Zax, spin));
}
const newCop = () => createCarVisual(0xffffff, { headlights: false, modelKey: 'police' });
export const sceneActive = () => !!S.kind;

function begin(kind, ms) {
  S.kind = kind; S.t = 0; S.rt = 0; S.s = 0; S.v = 0; S.spin = 0; S.yaw = 0; S.scale = 1; S.slowAt = -1; S.exploded = false; S.camFix = null; S.textOn = false; S.fade = false;
  game.cine = 'scene'; game.frozen = true; game.scripted = true; html.classList.add('cinematic');
  clearTimeout(S.timer); S.timer = setTimeout(() => end(), ms + 4000);   // jaga-jaga
}
function end() {
  if (!S.kind) return;
  clearTimeout(S.timer);
  const kind = S.kind, m = S.m; S.kind = null;
  for (const c of S.cops) disposeCarVisual(c);
  S.cops = []; clearExplosion(); sirenLevel(0);
  game.scripted = false; game.frozen = false; game.cine = null; html.classList.remove('cinematic');
  $('missionText').classList.remove('on'); $('fade').classList.remove('on');
  if (kind === 'exit') { setJailDoor(false); if (m) placeCar(m.x, m.z, m.yaw || 0); }
  if (kind === 'complete' && m && m.save) setServerSave(m.save);
  onSceneEnd(kind, m);
}

/* ---------------- 1. keluar garasi ---------------- */
export function startExit(m) {
  if (S.kind) return;
  S.m = m; begin('exit', m.ms || QUEST.EXIT_MS);
  const X = STATION.X, Z = BRIDGE.Z;
  S.curve = curveOf([[X, -14], [X, 2], [X, 16], [X - 3, 25], [X - 12, 31], [m.x, m.z]]); S.L = S.curve.getLength();
  breakDoor(); thudSound(2); game.shake = 1;
}
function updateExit(dt, camera) {
  const t = S.t;
  S.v = Math.min(14, 1.2 + 6 * t); S.s = Math.min(S.L, S.s + S.v * dt); S.spin += (S.v * dt) / 0.38;
  pathPose(S.s, 0, P0);
  const dy = Math.atan2(Math.sin(P0.yaw - S.yaw), Math.cos(P0.yaw - S.yaw)); S.yaw = P0.yaw;
  place(car, P0, Math.max(-0.5, Math.min(0.5, (dy / Math.max(dt, 1e-3)) * 0.1)), S.spin);
  const X = STATION.X, pc = P0.p;
  if (t < 2.3) { camera.position.set(X + 3.4, 2.7, -17); camera.lookAt(X, 1.6, 12); camera.fov = 58; }
  else if (t < 4.4) { camera.position.set(X - 12, 1.3, 37); camera.lookAt(pc.x, pc.y + 1, pc.z); camera.fov = 48; }
  else { camera.position.set(pc.x - P0.t.z * 9 - P0.t.x * 6, 2.2, pc.z + P0.t.x * 9 - P0.t.z * 6); camera.lookAt(pc.x, pc.y + 0.8, pc.z); camera.fov = 46; }
  camera.updateProjectionMatrix();
  if (S.s >= S.L - 0.05 && t > 4.5) end();
}

/* ---------------- 2. MISSION COMPLETE ---------------- */
export function startComplete(m) {
  if (S.kind) return;
  S.m = m; begin('complete', m.ms || QUEST.COMPLETE_MS);
  const Z = BRIDGE.Z;
  S.curve = curveOf([[660, Z], [600, Z], [540, Z], [480, Z], [430, Z], [392, Z], [366, Z], [346, Z], [326, Z], [300, Z]]); S.L = S.curve.getLength();
  S.cops = [newCop(), newCop(), newCop()];
  S.v = 44; S.slowS = S.L - 96;   // mulai slow-motion ~96 m sebelum ujung jalur (setelah melewati gerbang)
  // teks hadiah
  const reward = $('missionReward');
  reward.innerHTML = m.first && m.reward ? `<span>🪙 +${m.reward.toLocaleString('id-ID')} koin</span><span>🚓 Skin Polisi terbuka</span>` : '';
  $('fade').classList.add('on'); setTimeout(() => $('fade').classList.remove('on'), 60);
  S.m.cops = S.cops;
}
const COP = [{ off: -15, lat: 0 }, { off: -28, lat: 3.2 }, { off: -42, lat: -3.2 }];
function updateComplete(rdt, camera) {
  const slow = S.slowAt >= 0;
  // skala waktu: normal, lalu meluncur ke 0,2 saat slow-motion
  S.scale += ((slow ? 0.2 : 1) - S.scale) * Math.min(1, rdt * 9);
  const dt = rdt * S.scale;
  S.t += dt; S.rt += rdt;
  if (!slow && S.s >= S.slowS) S.slowAt = S.rt;
  S.v = slow ? Math.max(12, S.v - 40 * rdt) : S.v;
  S.s = Math.min(S.L, S.s + S.v * dt); S.spin += (S.v * dt) / 0.38;
  pathPose(S.s, 0, P0);
  place(car, P0, 0, S.spin);
  S.cops.forEach((c, i) => {
    if (!c.mesh.visible) return;
    updateSiren(c, S.rt + i * 0.3);
    const o = COP[i];
    pathPose(Math.max(0, S.s + o.off), o.lat, P1); place(c, P1, 0, S.spin);
  });
  sirenLevel(0.8);
  // ledakan: polisi paling dekat di belakang, 0,9 dtk (waktu nyata) setelah slow-motion dimulai
  if (slow && !S.exploded && S.rt - S.slowAt > 0.9) {
    S.exploded = true; const c = S.cops[0]; pathPose(Math.max(0, S.s + COP[0].off), 0, P1);
    explode(P1.p, P1.t.clone().multiplyScalar(-S.v)); c.mesh.visible = false; c.wheels.forEach((w) => (w.visible = false)); game.shake = 1;
  }
  updateExplosion(dt);
  if (S.exploded && !S.textOn && S.rt - S.slowAt > 2.4) { S.textOn = true; $('missionText').classList.add('on'); }
  if (S.rt > (S.m.ms || QUEST.COMPLETE_MS) / 1000 - 1.0 && !S.fade) { S.fade = true; $('fade').classList.add('on'); }
  // kamera
  const pc = P0.p, tx = P0.t.x, tz = P0.t.z, prog = S.s / S.slowS;
  if (slow) {
    // kamera di depan mobil, rendah, menghadap ke belakang: mobil di latar depan, ledakan polisi di belakangnya
    if (!S.camFix) { S.camFix = new THREE.Vector3(pc.x + tx * 19 - tz * 3.8, 1.15, pc.z + tz * 19 + tx * 3.8); }
    camera.position.copy(S.camFix); pathPose(Math.max(0, S.s + COP[0].off), 0, P1);
    camera.lookAt((P1.p.x * 0.7 + pc.x * 0.3), 1.6, (P1.p.z * 0.7 + pc.z * 0.3)); camera.fov = 58;
  } else if (prog < 0.38) { camera.position.set(pc.x - tz * 10 - tx * 3, pc.y + 2.4, pc.z + tx * 10 - tz * 3); camera.lookAt(pc.x, pc.y + 0.9, pc.z); camera.fov = 48; }
  else if (prog < 0.72) { camera.position.set(pc.x + tx * 6 - tz * 6.5, 1.1, pc.z + tz * 6 + tx * 6.5); camera.lookAt(pc.x - tx * 4, pc.y + 1, pc.z - tz * 4); camera.fov = 52; }
  else { camera.position.set(pc.x - tx * 20, 15, pc.z - tz * 20); camera.lookAt(pc.x + tx * 8, pc.y + 0.5, pc.z + tz * 8); camera.fov = 54; }
  camera.updateProjectionMatrix();
  if (S.rt > (S.m.ms || QUEST.COMPLETE_MS) / 1000) end();
}

export function updateScene(dt, camera) {
  if (!S.kind) return;
  if (S.kind === 'exit') { S.t += dt; updateExit(dt, camera); }
  else updateComplete(dt, camera);
}

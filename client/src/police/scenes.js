// Dua sinematik misi: (1) keluar garasi setelah pintu jebol, (2) MISSION COMPLETE (kabur di jembatan, slow-motion, polisi meledak).
// Murni skrip kamera + kendaraan visual; keputusan game ada di server (pesan 'exit' / 'complete').
import * as THREE from 'three';
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { chassis, car, placeCar, fwdW } from '../car/localCar.js';
import { createHuman, faceYaw, makeGranny, makeCat } from '../npc/human.js';
import { createCarVisual, disposeCarVisual, updateSiren } from '../car/carModel.js';
import { poseWheels } from '../car/remoteCar.js';
import { setJailDoor, breakDoor, doorIsSolid } from '../world/harbor.js';
import { explode, updateExplosion, clearExplosion } from '../fx/explosion.js';
import { sirenLevel, thudSound } from '../audio.js';
import { BRIDGE, STATION, QUEST } from '../../../shared/bridge.js';
import { ROBBER } from '../../../shared/robber.js';
import { GRANNY } from '../../../shared/granny.js';
import { CAR_BY_ID } from '../../../shared/cars.js';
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
  if (S.cat) { S.cat.dispose(); S.cat = null; } if (S.gran) { S.gran.dispose(); S.gran = null; } 
  $('subtitle').classList.remove('on');
  if (S.rob) { S.rob.dispose(); S.rob = null; } if (S.off) { S.off.dispose(); S.off = null; } if (S.pc) { disposeCarVisual(S.pc); S.pc = null; }
  game.scripted = false; game.frozen = false; game.cine = null; html.classList.remove('cinematic');
  $('missionText').classList.remove('on'); $('fade').classList.remove('on');
  if (kind === 'exit') { setJailDoor(false); if (m) placeCar(m.x, m.z, m.yaw || 0); }
  if (kind === 'complete' && m && m.save) setServerSave(m.save);
  if (kind === 'final' && m && m.save) setServerSave(m.save);   // mobil hadiah masuk garasi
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

/* ---------------- 3. perampok tertangkap ---------------- */
// Mobil menabrak perampok (slow-motion, terpental) -> mobil polisi datang -> petugas membangunkan & menggiring perampok ke mobil -> pergi.
const CATCH_MS = 9500;
export function startCatch(m) {
  if (S.kind) return;
  const rob = createHuman({ model: 'prisoner' }), off = createHuman();
  if (!rob || !off) { rob?.dispose(); off?.dispose(); return; }   // model manusia belum termuat: lewati sinematik
  S.m = m; begin('catch', CATCH_MS);
  game.scripted = false;   // mobil pemain tetap mengikuti fisika (berhenti di tempat tabrakan)
  const d = new THREE.Vector3(fwdW.x, 0, fwdW.z).normalize(); if (!Number.isFinite(d.x) || d.lengthSq() < 0.5) d.set(-1, 0, 0);
  chassis.velocity.set(0, 0, 0); chassis.angularVelocity.set(0, 0, 0);
  S.rob = rob; S.off = off; S.pc = newCop(); S.d = d; S.perp = new THREE.Vector3(-d.z, 0, d.x); S.R0 = new THREE.Vector3(m.x, 0, m.z);
  S.landed = false; S.rt = 0; S.t = 0; S.scale = 0.3; S.cur = new THREE.Vector3(m.x, 0, m.z);
  rob.root.position.copy(S.R0); rob.play('sprint'); off.root.visible = false;
  S.carA = S.R0.clone().addScaledVector(d, -58).addScaledVector(S.perp, 9);
  S.carB = S.R0.clone().addScaledVector(S.perp, 7.5).addScaledVector(d, -4);
  const h = $('missionText'); h.querySelector('h1').textContent = 'PERAMPOK TERTANGKAP!';
  $('missionSub').textContent = m.ready ? `${m.n}/${m.need} — temui polisi untuk hadiahmu!` : `${m.n}/${m.need} perampok`;
  $('missionReward').innerHTML = '';
  S.textOn = false;
}
const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
function updateCatch(rdt, camera) {
  S.rt += rdt;
  const rt = S.rt, g = 16, landT = 0.9;
  S.scale += ((rt < 2.6 ? 0.3 : 1) - S.scale) * Math.min(1, rdt * 6);
  S.t += rdt * S.scale; const t = S.t;
  const { rob, off, pc, d, perp, R0 } = S;
  sirenLevel(rt > 2.4 ? 0.7 : 0);
  // perampok: terpental ke depan searah mobil, jatuh, lalu terkapar -> bangun
  if (rt < 5.2) {
    const tt = Math.min(t, landT), y = Math.max(0, 0.9 + 6.4 * tt - 0.5 * g * tt * tt);
    S.cur.copy(R0).addScaledVector(d, 7.5 * tt); rob.root.position.set(S.cur.x, y, S.cur.z);
    const face = faceYaw(Math.atan2(d.z, -d.x));
    if (t < landT) { rob.root.rotation.set(t * 7.5, face, 0, 'YXZ'); rob.play('jump'); }
    else { rob.root.rotation.set(-Math.PI / 2, face, 0, 'YXZ'); rob.root.position.y = 0.22; rob.play('idle'); if (!S.landed) { S.landed = true; game.shake = 0.6; } }
  } else if (rt < 6.0) {
    const k = ease((rt - 5.2) / 0.8); rob.root.rotation.set(-Math.PI / 2 * (1 - k), rob.root.rotation.y, 0, 'YXZ'); rob.root.position.y = 0.22 * (1 - k); rob.play('idle');
  }
  // mobil polisi: datang dari belakang (2,6-4,4 dtk), pergi (7,6 dtk ke atas)
  const dirA = S.carB.clone().sub(S.carA).setY(0).normalize(), yawA = Math.atan2(dirA.z, -dirA.x);
  let carPos;
  if (rt < 4.4) carPos = S.carA.clone().lerp(S.carB, ease((rt - 2.6) / 1.8));
  else if (rt < 7.6) carPos = S.carB.clone();
  else carPos = S.carB.clone().addScaledVector(dirA, 0.5 * 9 * (rt - 7.6) ** 2);
  P0.p.copy(carPos).setY(0.47); P0.yaw = yawA;
  pc.mesh.visible = rt >= 2.6; pc.wheels.forEach((w) => (w.visible = rt >= 2.6));
  S.spin += (rt < 4.4 ? 12 : rt > 7.6 ? 10 : 0) * rdt;
  place(pc, P0, 0, S.spin); updateSiren(pc, rt);
  // petugas: turun dari mobil (4,4), berjalan ke perampok, lalu menggiring perampok ke mobil
  const door = P0.p.clone().addScaledVector(perp, -1.9).addScaledVector(d, 0.6).setY(0);
  const spot = S.cur.clone().addScaledVector(perp, 1.3).setY(0);
  if (rt >= 4.4 && rt < 7.6) {
    off.root.visible = true;
    let pos, moving = true;
    if (rt < 5.2) pos = door.clone().lerp(spot, ease((rt - 4.4) / 0.8));
    else if (rt < 6.0) { pos = spot; moving = false; }
    else pos = spot.clone().lerp(door, ease((rt - 6.0) / 1.5));
    const to = rt < 5.2 ? spot : rt < 6.0 ? S.cur : door;
    off.root.position.copy(pos); off.root.rotation.y = faceYaw(Math.atan2(to.z - pos.z, -(to.x - pos.x)));
    off.play(moving ? 'walk' : 'idle', 0.15, 1.2);
    if (rt >= 6.0) {   // perampok mengikuti petugas
      const rp = S.cur.clone().lerp(door, ease((rt - 6.1) / 1.5));
      rob.root.position.set(rp.x, 0, rp.z); rob.root.rotation.y = faceYaw(Math.atan2(door.z - rp.z, -(door.x - rp.x))); rob.play('walk', 0.15, 1.2);
      if (rt > 7.5) rob.root.visible = false;
    }
    if (rt > 7.55) off.root.visible = false;
  } else if (rt >= 7.6) { off.root.visible = false; rob.root.visible = false; }
  rob.update(rdt * (rt < 2.6 ? S.scale : 1)); if (off.root.visible) off.update(rdt);
  if (!S.textOn && rt > 2.9) { S.textOn = true; $('missionText').classList.add('on'); }
  if (rt > CATCH_MS / 1000 - 0.9 && !S.fade) { S.fade = true; $('fade').classList.add('on'); }
  // kamera
  const rp = rob.root.position;
  if (rt < 2.6) { camera.position.set(rp.x + perp.x * 8 - d.x * 2, 1.5, rp.z + perp.z * 8 - d.z * 2); camera.lookAt(rp.x, Math.max(0.8, rp.y), rp.z); camera.fov = 46; }
  else if (rt < 5.2) { const mx = (rp.x + carPos.x) / 2, mz = (rp.z + carPos.z) / 2; camera.position.set(mx - perp.x * 11 + d.x * 8, 3.2, mz - perp.z * 11 + d.z * 8); camera.lookAt(mx, 1.0, mz); camera.fov = 52; }
  else { const mx = (rp.x + carPos.x) / 2, mz = (rp.z + carPos.z) / 2; camera.position.set(mx - perp.x * 8 - d.x * 5, 1.9, mz - perp.z * 8 - d.z * 5); camera.lookAt(mx, 1.1, mz); camera.fov = 48; }
  camera.updateProjectionMatrix();
  if (rt > CATCH_MS / 1000) end();
}

/* ---------------- 4. kucing nenek bangun & kabur ---------------- */
const rotY = (dx, dz) => Math.atan2(dx, dz);   // model menghadap +Z
export function startWake(m) {
  if (S.kind) return;
  const cat = makeCat();
  if (!cat) return;   // model belum termuat: lewati sinematik (server tetap mencatat tahapnya)
  const ms = (m && m.ms) || GRANNY.WAKE_MS;
  S.m = m; begin('wake', ms); S.ms = ms; S.rt = 0;
  chassis.velocity.set(0, 0, 0); chassis.angularVelocity.set(0, 0, 0);
  const home = new THREE.Vector3(GRANNY.CAT1.x, 0, GRANNY.CAT1.z);
  const u = new THREE.Vector3(chassis.position.x - home.x, 0, chassis.position.z - home.z); if (u.lengthSq() < 1) u.set(1, 0, 0); u.normalize();
  S.cat = cat; S.home = home; S.u = u; S.side = new THREE.Vector3(-u.z, 0, u.x); S.cpos = home.clone();
  cat.root.position.copy(home); cat.root.rotation.y = rotY(u.x, u.z) + 0.5; cat.play('idle');
  $('missionText').querySelector('h1').textContent = 'KUCING KABUR!';
  $('missionSub').textContent = 'Cari lagi — dia biasa main di gedung Pos Polisi, Pulau Polisi.'; $('missionReward').innerHTML = '';
  S.textOn = false; S.vel = 0;
}
function updateWake(rdt, camera) {
  S.rt += rdt; const rt = S.rt, { cat, home, u, side } = S;
  // 0-2,3 tidur | 2,3-3,2 terbangun & melompat kaget | 3,2+ lari menjauh dari mobil
  if (rt < 2.3) { cat.play('idle'); cat.root.position.copy(home); }
  else if (rt < 3.2) {
    const k = (rt - 2.3) / 0.9; cat.root.position.set(home.x, Math.sin(k * Math.PI) * 0.55, home.z);
    cat.root.rotation.y = rotY(u.x, u.z) + (1 - k) * 0.5; cat.play('jump_start', 0.1);
  } else {
    S.vel = Math.min(9.5, S.vel + rdt * 11);
    S.cpos.addScaledVector(u, -S.vel * rdt);
    if (rt < 3.25) S.cpos.copy(home);
    cat.root.position.set(S.cpos.x, 0, S.cpos.z); cat.root.rotation.y = rotY(-u.x, -u.z); cat.play('run', 0.1, 1.2);
  }
  if (rt > 7.2) cat.root.visible = false;
  cat.update(rdt);
  if (!S.textOn && rt > 3.4) { S.textOn = true; $('missionText').classList.add('on'); }
  if (rt > S.ms / 1000 - 0.9 && !S.fade) { S.fade = true; $('fade').classList.add('on'); }
  // kamera: dekat kucing dari sisi mobil, lalu mengikuti kucing berlari
  const c = cat.root.position;
  if (rt < 3.2) { camera.position.set(home.x + u.x * (4.6 - rt * 0.3) + side.x * 1.6, 0.95, home.z + u.z * (4.6 - rt * 0.3) + side.z * 1.6); camera.lookAt(c.x, 0.4 + Math.min(0.4, c.y), c.z); camera.fov = 42; }
  else { camera.position.set(c.x + u.x * 5 + side.x * 2.6, 1.5, c.z + u.z * 5 + side.z * 2.6); camera.lookAt(c.x - u.x * 2, 0.5, c.z - u.z * 2); camera.fov = 50; }
  camera.updateProjectionMatrix();
  if (rt > S.ms / 1000) end();
}

/* ---------------- 5. nenek mengejar kucing + hadiah mobil ---------------- */
// Kucing di depan Pos Polisi terkejut & kabur; nenek berlari mengejarnya, lalu kembali dan berterima kasih lewat tulisan; mobil F40 didapat.
export function startFinal(m) {
  if (S.kind) return;
  const cat = makeCat(), gran = makeGranny();
  if (!cat || !gran) { cat?.dispose(); gran?.dispose(); if (m && m.save) setServerSave(m.save); return; }
  const ms = (m && m.ms) || GRANNY.FINAL_MS;
  S.m = m; begin('final', ms); S.ms = ms; S.rt = 0;
  chassis.velocity.set(0, 0, 0); chassis.angularVelocity.set(0, 0, 0);
  const home = new THREE.Vector3(GRANNY.CAT2.x, 0, GRANNY.CAT2.z);
  const carP = new THREE.Vector3(chassis.position.x, 0, chassis.position.z);
  const v = carP.clone().sub(home); if (v.lengthSq() < 4) v.set(0, 0, 4);
  S.cat = cat; S.gran = gran; S.home = home; S.carP = carP; S.vc = v.clone().normalize();
  S.dir = new THREE.Vector3(1, 0, 0);                                   // kucing kabur menyusuri depan gedung ke timur
  S.gStart = home.clone().add(new THREE.Vector3(-26, 0, 9));             // nenek datang berlari dari barat
  S.gMeet = home.clone().add(new THREE.Vector3(-2.2, 0, 1.2));
  const f = new THREE.Vector3(fwdW.x, 0, fwdW.z); if (!Number.isFinite(f.x) || f.lengthSq() < 0.5) f.set(-1, 0, 0); f.normalize();
  S.f = f; S.side = new THREE.Vector3(-f.z, 0, f.x);
  S.gBack = carP.clone().addScaledVector(f, 8.5).addScaledVector(S.side, 4.2).setY(0);   // berdiri di depan mobil, di luar sorot lampu (malam), menghadap mobil
  S.gFar = home.clone().addScaledVector(S.dir, 34);
  cat.root.position.copy(home); cat.play('idle'); gran.root.position.copy(S.gStart); gran.play('sprint');
  $('missionText').querySelector('h1').textContent = 'MOBIL BARU!';
  $('missionSub').textContent = `${(CAR_BY_ID[(m && m.car) || GRANNY.REWARD_CAR] || { name: 'Ferrari F40' }).name} sudah ada di garasimu`; $('missionReward').innerHTML = '';
  const sub = $('subtitle'); sub.querySelector('b').textContent = '👵 Nenek';
  sub.querySelector('span').textContent = '“Makasi ya untuk balas budi ini, sudah ku siapkan mobil baru gratis untuk mu”';
  S.textOn = false; S.subOn = false; S.vel = 0; S.cpos = home.clone(); S.gpos = S.gStart.clone();
}
function updateFinal(rdt, camera) {
  S.rt += rdt; const rt = S.rt, { cat, gran, home } = S;
  const lerpP = (a, b, k) => a.clone().lerp(b, Math.min(1, Math.max(0, k)));
  // 0-3,0: nenek berlari mendekati kucing | 3,0-8,2: kucing kabur ke timur, nenek mengejar | 8,2-11,4: nenek kembali jalan ke mobil | 11,4+: bicara
  if (rt < 3.0) {
    S.gpos = lerpP(S.gStart, S.gMeet, ease(rt / 3.0)); gran.root.position.copy(S.gpos); gran.root.rotation.y = rotY(S.gMeet.x - S.gStart.x, S.gMeet.z - S.gStart.z); gran.play('sprint', 0.15, 0.9);
    S.cpos.copy(home); cat.root.position.copy(home); cat.root.rotation.y = rotY(S.gStart.x - home.x, S.gStart.z - home.z); cat.play(rt > 2.0 ? 'jump_start' : 'idle', 0.1);
  } else if (rt < 8.2) {
    const k = rt - 3.0; S.vel = Math.min(9.5, S.vel + rdt * 14);
    S.cpos.addScaledVector(S.dir, S.vel * rdt); cat.root.position.set(S.cpos.x, 0, S.cpos.z); cat.root.rotation.y = rotY(S.dir.x, S.dir.z); cat.play('run', 0.1, 1.2);
    const gp = S.gpos.clone(); const to = S.cpos.clone().sub(gp), L = to.length();
    if (L > 4) { to.multiplyScalar(1 / L); gp.addScaledVector(to, Math.min(6.8, 2 + k * 3) * rdt); S.gpos.copy(gp); }
    gran.root.position.copy(S.gpos); gran.root.rotation.y = rotY(S.dir.x, S.dir.z); gran.play('sprint', 0.15, 0.85);
    if (S.cpos.x > S.gFar.x) { cat.root.visible = false; }
  } else if (rt < 11.4) {
    cat.root.visible = false;
    const k = (rt - 8.2) / 3.2; if (rt < 8.25) S.gBack0 = S.gpos.clone();
    S.gpos = lerpP(S.gBack0 || S.gpos, S.gBack, ease(k)); gran.root.position.copy(S.gpos);
    gran.root.rotation.y = rotY(S.gBack.x - (S.gBack0 || S.gpos).x, S.gBack.z - (S.gBack0 || S.gpos).z); gran.play(k < 0.95 ? 'walk' : 'idle', 0.2, 0.7);
  } else {
    gran.root.position.copy(S.gBack); gran.root.rotation.y = rotY(S.carP.x - S.gBack.x, S.carP.z - S.gBack.z); gran.play('idle', 0.3);
    if (!S.subOn) { S.subOn = true; $('subtitle').classList.add('on'); }
  }
  if (!S.textOn && rt > 14.2) { S.textOn = true; $('missionText').classList.add('on'); }
  if (rt > S.ms / 1000 - 1.0 && !S.fade) { S.fade = true; $('fade').classList.add('on'); }
  cat.update(rdt); gran.update(rdt);
  // kamera
  const gp = gran.root.position, cp = cat.root.position;
  if (rt < 3.0) { camera.position.set(home.x - 3.5, 1.3, home.z + 9); camera.lookAt((home.x + gp.x) / 2 + 1, 0.8, (home.z + gp.z) / 2); camera.fov = 46; }
  else if (rt < 8.2) { camera.position.set((cp.x + gp.x) / 2 - 4, 1.6, (cp.z + gp.z) / 2 + 12); camera.lookAt((cp.x + gp.x) / 2 + 2, 0.9, (cp.z + gp.z) / 2); camera.fov = 52; }
  else if (rt < 11.4) { camera.position.set(S.carP.x + S.f.x * 3.2 - S.side.x * 1.2, 1.6, S.carP.z + S.f.z * 3.2 - S.side.z * 1.2); camera.lookAt(gp.x, 1.0, gp.z); camera.fov = 50; }
  else { camera.position.set(S.carP.x + S.f.x * 3.2 - S.side.x * 1.2, 1.5, S.carP.z + S.f.z * 3.2 - S.side.z * 1.2); camera.lookAt(gp.x, 1.0, gp.z); camera.fov = 40; }
  camera.updateProjectionMatrix();
  if (rt > S.ms / 1000) end();
}

export function updateScene(dt, camera) {
  if (!S.kind) return;
  if (S.kind === 'wake') { updateWake(dt, camera); return; }
  if (S.kind === 'final') { updateFinal(dt, camera); return; }
  if (S.kind === 'exit') { S.t += dt; updateExit(dt, camera); }
  else if (S.kind === 'catch') updateCatch(dt, camera);
  else updateComplete(dt, camera);
}

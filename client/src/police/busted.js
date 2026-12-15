// Sinematik penangkapan (hanya di layar pemain yang ditangkap): polisi mengepung mobil, lalu konvoi (polisi di depan & belakang, mobil pemain
// di tengah) melaju lewat jembatan ke Pos Polisi dan masuk ke garasi. Server yang menentukan kapan selesai (pesan 'release' + izin teleport).
import * as THREE from 'three';
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { chassis, car, placeCar, fwdW } from '../car/localCar.js';
import { createCarVisual, disposeCarVisual, updateSiren } from '../car/carModel.js';
import { poseWheels } from '../car/remoteCar.js';
import { setStationDoor } from '../world/harbor.js';
import { sirenLevel } from '../audio.js';
import { BRIDGE, ISLAND, STATION, QUEST } from '../../../shared/bridge.js';
import { onBustedEnd } from './hooks.js';

const B = { mode: 'jail', fine: 0, aEnd: 5, active: false, t: 0, cops: [], curve: null, L: 0, s: 0, v: 0, spin: 0, yaw: 0, shot: 0, holdT: 0, fade: false, timer: 0, camFix: null, ms: 0 };
const html = document.documentElement;
const tmp = new THREE.Vector3(), tmpB = new THREE.Vector3(), q = new THREE.Quaternion(), qa = new THREE.Quaternion(), spinQ = new THREE.Quaternion(), Zax = new THREE.Vector3(0, 0, 1), Yax = new THREE.Vector3(0, 1, 0);
const COP_OFF = [{ off: 15, lat: 0, cap: 8 }, { off: 30, lat: 0, cap: 0 }, { off: -11, lat: 3.2, cap: 28 }, { off: -11, lat: -3.2, cap: 28 }];   // jarak di sepanjang jalur (m), geser samping, berhenti x m sebelum ujung
const PLAYER_CAP = 16;
const yawOf = (dx, dz) => Math.atan2(dz, -dx);

function newCop() { const c = createCarVisual(0xffffff, { headlights: false, modelKey: 'police' }); return c; }

// opts.mode: 'jail' (ke garasi pos polisi lalu dikurung) | 'escort' (diantar kembali ke kota; opts.fine = denda koin bila tertangkap saat kabur)
export function startBusted(ms, opts = {}) {
  if (B.active) return;
  B.mode = opts.mode === 'escort' ? 'escort' : 'jail'; B.fine = opts.fine || 0; B.aEnd = B.mode === 'jail' ? 5 : 3.4;
  B.active = true; B.t = 0; B.ms = ms; B.shot = 0; B.s = 0; B.v = 0; B.holdT = 0; B.fade = false; B.camFix = null;
  game.cine = 'busted'; game.frozen = true; html.classList.add('cinematic');
  B.cops = [0, 1, 2, 3].map(newCop);
  // formasi pengepungan di sekitar mobil pemain (koordinat lokal mobil: depan = -X)
  const form = [[-7.5, 1.6, 0.5], [-6.0, -4.2, -0.7], [7.2, 2.6, Math.PI - 0.4], [6.4, -3.6, Math.PI + 0.5]];
  car.mesh.updateMatrixWorld();
  B.cops.forEach((c, i) => {
    const [lx, lz, ry] = form[i];
    c.mesh.position.copy(car.mesh.localToWorld(tmp.set(lx, 0, lz))); c.mesh.position.y = chassis.position.y;
    c.mesh.quaternion.copy(car.mesh.quaternion).multiply(qa.setFromAxisAngle(Yax, ry)); c.mesh.updateMatrixWorld();
    poseWheels(c, c.mesh, 0, spinQ.identity());
  });
  // jalur konvoi: dari jembatan (x=690) ke pos polisi dan masuk garasi
  const X = STATION.X, Z = BRIDGE.Z;
  const pts = B.mode === 'jail'
    ? [[690, Z], [740, Z], [790, Z], [830, Z], [X - 14, Z], [X - 6, Z - 5], [X, Z - 13], [X, Z - 26], [X, Z - 44]]
    : [[560, Z], [520, Z], [480, Z], [440, Z], [404, Z], [372, Z], [352, Z], [QUEST.CITY.x - 14, Z], [QUEST.CITY.x - 30, Z]];   // diantar ke barat: dari jembatan ke dalam gerbang kota
  B.curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0.47, z)), false, 'centripetal');
  B.L = B.curve.getLength();
  const h = $('bustedText').querySelector('h1'), p = $('bustedText').querySelector('p');
  if (B.mode === 'jail') { h.textContent = 'DITANGKAP!'; p.textContent = 'Mobilmu dibawa ke Pos Polisi…'; }
  else if (B.fine > 0) { h.textContent = 'DITANGKAP LAGI!'; p.textContent = `Denda: setengah koinmu disita (−${B.fine.toLocaleString('id-ID')} koin). Kamu diantar kembali ke kota.`; }
  else { h.textContent = 'DITANGKAP!'; p.textContent = 'Kamu diantar kembali ke kota.'; }
  $('bustedText').classList.add('on');
  $('fade').classList.remove('on');
  clearTimeout(B.timer); B.timer = setTimeout(() => endBusted(), ms + 5000);   // jaga-jaga bila 'release' tidak sampai
}

// pose kendaraan di jalur pada jarak s (m), geser samping lat; kembalikan yaw
function pathPose(s, lat, out) {
  const u = Math.min(1, Math.max(0, s / B.L));
  B.curve.getPointAt(u, out.p); B.curve.getTangentAt(u, out.t);
  out.p.x += -out.t.z * lat; out.p.z += out.t.x * lat;   // tegak lurus tangen
  out.yaw = yawOf(out.t.x, out.t.z);
  return out;
}
const P0 = { p: new THREE.Vector3(), t: new THREE.Vector3(), yaw: 0 }, P1 = { p: new THREE.Vector3(), t: new THREE.Vector3(), yaw: 0 };

function place(vis, pose, steer, spin) {
  vis.mesh.position.copy(pose.p); vis.mesh.quaternion.setFromAxisAngle(Yax, pose.yaw); vis.mesh.updateMatrixWorld();
  poseWheels(vis, vis.mesh, steer, spinQ.setFromAxisAngle(Zax, spin));
}

export function updateBusted(dt, camera) {
  if (!B.active) return;
  B.t += dt;
  const T = B.t;
  for (const [i, c] of B.cops.entries()) updateSiren(c, T + i * 0.3);
  sirenLevel(0.8);
  if (T < B.aEnd) {                                // babak A: dikepung di tempat
    const a = 0.4 + T * 0.35, r = 9.5 - T * 0.5, cp = chassis.position;
    camera.position.set(cp.x + Math.cos(a + 1) * r, cp.y + 1.7 + Math.sin(T) * 0.2, cp.z + Math.sin(a + 1) * r);
    camera.lookAt(cp.x, cp.y + 0.7, cp.z); camera.fov = 52; camera.updateProjectionMatrix();
    if (T > B.aEnd - 0.8 && !B.fade) { B.fade = true; $('fade').classList.add('on'); }
    return;
  }
  if (B.shot === 0) {                              // pindah ke jembatan: layar hitam sebentar lalu pasang konvoi
    B.shot = 1; $('bustedText').classList.remove('on'); game.scripted = true;
    car.mesh.visible = true; B.s = 0; B.v = 18; B.yaw = 0;
    setTimeout(() => $('fade').classList.remove('on'), 120);
  }
  // babak B: konvoi
  const Lp = B.L - PLAYER_CAP;
  B.v = Math.min(26, 3 + Math.sqrt(2 * 9 * Math.max(0, Lp - B.s)));
  if (B.s >= Lp - 0.15) { B.v = 0; B.s = Lp; }
  B.s = Math.min(Lp, B.s + B.v * dt); B.spin += (B.v * dt) / 0.38;
  if (B.mode === 'jail') setStationDoor(B.s > B.L - 100);
  pathPose(B.s, 0, P0);
  const dyaw = Math.atan2(Math.sin(P0.yaw - B.yaw), Math.cos(P0.yaw - B.yaw)); B.yaw = P0.yaw;
  const steer = Math.max(-0.5, Math.min(0.5, (dyaw / Math.max(dt, 1e-3)) * 0.1));
  place(car, P0, steer, B.spin);
  B.cops.forEach((c, i) => {
    const o = COP_OFF[i]; pathPose(Math.min(Math.max(0, B.s + o.off), B.L - o.cap), o.lat, P1);
    place(c, P1, steer, B.spin);
  });
  // kamera: 4 bidikan menurut kemajuan konvoi
  const prog = B.s / Lp;
  const shot = prog < 0.24 ? 1 : prog < 0.5 ? 2 : prog < 0.8 ? 3 : 4;
  if (shot !== B.shot) { B.shot = shot; B.camFix = null; }
  const pc = P0.p, tx = P0.t.x, tz = P0.t.z;
  if (shot === 1) {          // di samping jembatan, ikut melaju
    camera.position.set(pc.x - tz * 10 - tx * 4, pc.y + 2.4, pc.z + tx * 10 - tz * 4); camera.lookAt(pc.x, pc.y + 0.9, pc.z); camera.fov = 46;
  } else if (shot === 2) {   // rendah di depan, mobil melintas
    if (!B.camFix) { pathPose(B.s + 42, 0, P1); B.camFix = new THREE.Vector3(P1.p.x - P1.t.z * 7, 1.1, P1.p.z + P1.t.x * 7); }
    camera.position.copy(B.camFix); camera.lookAt(pc.x, pc.y + 1.1, pc.z); camera.fov = 40;
  } else if (shot === 3) {   // dari atas, membuntuti
    camera.position.set(pc.x - tx * 20, 17, pc.z - tz * 20); camera.lookAt(pc.x + tx * 8, pc.y + 0.5, pc.z + tz * 8); camera.fov = 52;
  } else if (B.mode === 'jail') {   // di depan pos polisi: konvoi masuk garasi
    camera.position.set(STATION.X + 20, 2.2, BRIDGE.Z + 20); camera.lookAt(STATION.X, 3, STATION.Z + 12); camera.fov = 56;
  } else {                   // gerbang kota: mobil diturunkan di dalam gerbang
    camera.position.set(QUEST.CITY.x + 24, 2.2, BRIDGE.Z + 17); camera.lookAt(QUEST.CITY.x - 4, 1.4, BRIDGE.Z); camera.fov = 54;
  }
  camera.updateProjectionMatrix();
  if (B.s >= Lp - 0.2) { B.holdT += dt; if (B.holdT > 1.3 && !B.fade) { B.fade = true; $('fade').classList.add('on'); } }
}

// selesai: server melepas pemain di depan Pos Polisi (teleport diizinkan)
export function releaseBusted(m) { endBusted(m); }
function endBusted(m = null) {
  if (!B.active) return;
  clearTimeout(B.timer);
  B.active = false;
  for (const c of B.cops) disposeCarVisual(c);
  B.cops = [];
  game.scripted = false; game.frozen = false; game.cine = null; html.classList.remove('cinematic');
  sirenLevel(0);
  if (m && Number.isFinite(m.x)) placeCar(m.x, m.z, m.yaw || 0);
  onBustedEnd(m);
  $('bustedText').classList.remove('on');
  setTimeout(() => $('fade').classList.remove('on'), 150);
}
export const isBusted = () => B.active;

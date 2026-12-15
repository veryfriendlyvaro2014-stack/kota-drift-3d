import { $ } from './core/util.js';
import { adaptQuality } from './core/renderer.js';
import { blocksInfo } from './world/city.js';
import { WALL } from './world/layout.js';
import { RACE } from '../../shared/race.js';
import { chassis, fwdW, state } from './car/localCar.js';
import { remotes } from './net/multiplayer.js';
import { colorHex } from './car/remoteCar.js';
import { BRIDGE, ISLAND, STATION } from '../../shared/bridge.js';
import { police, policeCars } from './police/police.js';
import { catTarget } from './npc/granny.js';

const mini = $('mini'), mctx = mini.getContext('2d'), elSpeed = $('speed'), elGear = $('gear'), elBar = $('barfill'), elFps = $('fps');
export function drawMini() {
  const S = 170, sc = 0.34, cp = chassis.position, c = mctx;
  c.clearRect(0, 0, S, S); c.save(); c.beginPath(); c.arc(S / 2, S / 2, S / 2, 0, 7); c.clip();
  c.fillStyle = '#10161d'; c.fillRect(0, 0, S, S);
  c.translate(S / 2, S / 2 + 18); c.rotate(-Math.PI / 2 - Math.atan2(fwdW.z, fwdW.x)); c.scale(sc, sc); c.translate(-cp.x, -cp.z);
  c.fillStyle = '#2b3b2a';
  for (const b of blocksInfo) { if (b.type === 'park') { c.fillStyle = '#2f5a2e'; c.fillRect(b.cx - 21, b.cz - 21, 42, 42); } }
  for (const b of blocksInfo) {
    c.fillStyle = b.type === 'shop' ? '#2bd4ff' : b.type === 'garage' ? '#ff9a2b' : '#4b5663';
    for (const [x, z, w, d] of b.lots) c.fillRect(x - w / 2, z - d / 2, w, d);
  }
  c.strokeStyle = '#8791a0'; c.lineWidth = 2 / sc;
  c.strokeRect(-WALL, -WALL, WALL * 2, WALL * 2);
  // lintasan balapan: garis kuning, titik hijau = start, merah = finish
  c.strokeStyle = '#ffd23d'; c.lineWidth = 3 / sc; c.beginPath(); c.moveTo(RACE.START_X, RACE.TRACK_Z); c.lineTo(RACE.FINISH_X, RACE.TRACK_Z); c.stroke();
  c.fillStyle = '#3ddc84'; c.beginPath(); c.arc(RACE.START_X, RACE.TRACK_Z, 6 / sc, 0, 7); c.fill();
  c.fillStyle = '#ff4d3d'; c.beginPath(); c.arc(RACE.FINISH_X, RACE.TRACK_Z, 6 / sc, 0, 7); c.fill();
  c.lineWidth = 2 / sc; c.strokeStyle = '#8791a0';
  // jembatan & Pulau Polisi
  c.fillStyle = '#3a4656'; c.fillRect(BRIDGE.X0, BRIDGE.Z - 9, BRIDGE.X1 - BRIDGE.X0, 18);
  c.fillStyle = '#2f5a6e'; c.fillRect(ISLAND.X0, ISLAND.Z0, ISLAND.X1 - ISLAND.X0, ISLAND.Z1 - ISLAND.Z0);
  c.fillStyle = '#3b82f6'; c.fillRect(STATION.X - STATION.W / 2, STATION.Z - STATION.D / 2, STATION.W, STATION.D);
  // pemain lain
  c.lineWidth = 1.5 / sc; c.strokeStyle = '#05070b';
  for (const r of remotes.values()) {
    if (!r.car.mesh.visible) continue;
    const p = r.position;
    c.fillStyle = colorHex(r.color); c.beginPath(); c.arc(p.x, p.z, 5 / sc, 0, 7); c.fill(); c.stroke();
    if (police.chasedIds.has(r.id)) { c.strokeStyle = '#ff2a2a'; c.lineWidth = 3 / sc; c.beginPath(); c.arc(p.x, p.z, 9 / sc, 0, 7); c.stroke(); c.lineWidth = 1.5 / sc; c.strokeStyle = '#05070b'; }
  }
  for (const pc of policeCars()) {   // mobil polisi: titik biru-merah berkedip
    const blink = Math.floor(performance.now() / 250) % 2;
    c.fillStyle = blink ? '#ff3030' : '#3a6bff'; c.beginPath(); c.arc(pc.x, pc.z, 6 / sc, 0, 7); c.fill(); c.stroke();
  }
  c.restore();
  // kucing nenek (misi Nenek & Kucing): penanda oranye berdenyut; di luar jangkauan peta = panah di tepi
  const cat = catTarget();
  if (cat) {
    const th = -Math.PI / 2 - Math.atan2(fwdW.z, fwdW.x), dx = cat.x - cp.x, dz = cat.z - cp.z;
    let sx = (dx * Math.cos(th) - dz * Math.sin(th)) * sc, sy = (dx * Math.sin(th) + dz * Math.cos(th)) * sc;
    const L = Math.hypot(sx, sy), R = 70, far = L > R;
    if (far) { sx *= R / L; sy *= R / L; }
    const px = S / 2 + sx, py = S / 2 + 18 + sy, pulse = 1 + 0.25 * Math.sin(performance.now() / 260);
    c.save();
    if (far) { c.translate(px, py); c.rotate(Math.atan2(sy, sx)); c.fillStyle = '#ffb347'; c.strokeStyle = '#05070b'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(11, 0); c.lineTo(2, -6); c.lineTo(2, 6); c.closePath(); c.fill(); c.stroke(); c.rotate(-Math.atan2(sy, sx)); c.translate(-px, -py); }
    c.fillStyle = 'rgba(255,179,71,.35)'; c.beginPath(); c.arc(px - (far ? sx * 0.12 : 0), py - (far ? sy * 0.12 : 0), 11 * pulse, 0, 7); c.fill();
    c.fillStyle = '#ffb347'; c.strokeStyle = '#05070b'; c.lineWidth = 1.5; c.beginPath(); c.arc(px - (far ? sx * 0.12 : 0), py - (far ? sy * 0.12 : 0), 8, 0, 7); c.fill(); c.stroke();
    c.font = '12px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('🐈', px - (far ? sx * 0.12 : 0), py - (far ? sy * 0.12 : 0) + 1);
    c.restore();
  }
  c.save(); c.translate(S / 2, S / 2 + 18); c.fillStyle = '#ff4d3d'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(0, 3); c.lineTo(-6, 7); c.closePath(); c.fill(); c.restore();
}

let frames = 0, fpsT = 0, qT = 0, qN = 0;
export function hud(dt) {
  const kmh = Math.round(state.speed * 3.6);
  elSpeed.textContent = kmh; elGear.textContent = state.gear; elBar.style.width = Math.min(100, (state.speed / 85) * 100) + '%';
  frames++; fpsT += dt; qT += dt; qN++;
  if (fpsT >= 0.5) { elFps.textContent = Math.round(frames / fpsT) + ' fps'; frames = 0; fpsT = 0; }
  if (qT >= 2.5) { adaptQuality(qT / qN); qT = 0; qN = 0; }
}

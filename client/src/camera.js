import * as THREE from 'three';
import { camera, canvas } from './core/renderer.js';
import { view } from './core/viewport.js';
import { toViewDelta } from '../../shared/viewport.js';
import { clamp, lerp, damp, rr } from './core/util.js';
import { game } from './core/game.js';
import { keys } from './input.js';
import { chassis, fwdW, state, car } from './car/localCar.js';
import { updateIntro, cine } from './cine.js';
import { updateBusted } from './police/busted.js';
import { updateScene } from './police/scenes.js';

const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
let orbit = 0, menuOrbit = 0, wasMenu = false, offsetOn = false;
const shift = { x: 0, y: 0 };
// di toko/bengkel: seret dengan mouse/jari untuk memutar mobil
canvas.addEventListener('pointermove', (e) => { if (game.menu && e.buttons) menuOrbit -= toViewDelta(view.rotated, e.movementX, e.movementY).x * 0.008; });   // saat tampilan diputar, sumbu seret ikut diputar

// mobil digeser ke samping layar supaya tidak tertutup panel toko
function menuCamera(dt, cp) {
  if (!wasMenu) { wasMenu = true; menuOrbit = Math.atan2(fwdW.z, fwdW.x) + Math.PI + 0.6; }   // mulai dari belakang-samping (knalpot terlihat)
  menuOrbit += dt * 0.25;
  const r = 7.6, k = 1 - Math.exp(-6 * dt);
  camera.position.x += (cp.x + Math.cos(menuOrbit) * r - camera.position.x) * k;
  camera.position.y += (cp.y + 2.5 - camera.position.y) * k;
  camera.position.z += (cp.z + Math.sin(menuOrbit) * r - camera.position.z) * k;
  camera.lookAt(cp.x, cp.y + 0.45, cp.z);
  camera.fov = damp(camera.fov, 44, 6, dt);
}
function applyShift(dt) {
  const wide = view.w >= 700, on = !!game.menu, lobby = !game.started;
  if (game.cine) {   // intro: tanpa pergeseran; layar login: mobil di sisi kanan (lebar) atau di atas panel (sempit)
    const ax = game.cine === 'auth' && wide ? -view.w * 0.2 : 0, ay = game.cine === 'auth' && !wide ? view.h * 0.2 : 0;
    shift.x = damp(shift.x, ax, 6, dt); shift.y = damp(shift.y, ay, 6, dt);
    if (Math.abs(shift.x) > 0.5 || shift.y > 0.5) { camera.setViewOffset(view.w, view.h, shift.x, shift.y, view.w, view.h); offsetOn = true; }
    else if (offsetOn) { camera.clearViewOffset(); offsetOn = false; }
    return;
  }   // panel toko di kanan: HP mendatar (panel 48% lebar) menggeser mobil lebih jauh
  shift.x = damp(shift.x, on && wide ? view.w * (view.short ? 0.22 : 0.15) : 0, 6, dt); shift.y = damp(shift.y, lobby ? view.h * 0.23 : on && !wide ? view.h * 0.2 : 0, 6, dt);   // lobi: mobil naik ke ruang kosong di atas panel garasi
  if (shift.x > 0.5 || shift.y > 0.5) { camera.setViewOffset(view.w, view.h, shift.x, shift.y, view.w, view.h); offsetOn = true; }
  else if (offsetOn) { camera.clearViewOffset(); offsetOn = false; }
}

export function updateCamera(dt) {
  const cp = chassis.position;
  applyShift(dt);
  if (game.cine === 'busted') { updateBusted(dt, camera); return; }
  if (game.cine === 'scene') { updateScene(dt, camera); return; }
  if (game.cine === 'intro') { updateIntro(dt, camera, cp, Math.atan2(fwdW.z, fwdW.x)); return; }
  if (game.cine === 'auth') {   // mobil berputar pelan di sebelah panel login
    orbit += dt * 0.28; camera.position.set(cp.x + Math.cos(orbit) * 9.2, cp.y + 2.0, cp.z + Math.sin(orbit) * 9.2);
    camera.lookAt(cp.x, cp.y + 0.55, cp.z); camera.fov = 40; camera.updateProjectionMatrix(); return;
  }
  if (game.menu) { menuCamera(dt, cp); camera.updateProjectionMatrix(); return; }
  wasMenu = false;
  if (!game.started) { // orbit menu
    orbit += dt * 0.22; tmpA.set(cp.x + Math.cos(orbit) * 13.5, cp.y + 3.2, cp.z + Math.sin(orbit) * 13.5);   // display mobil di lobi: berputar pelan
    camera.position.copy(tmpA); camera.lookAt(cp.x, cp.y + 0.45, cp.z); camera.fov = 44; camera.updateProjectionMatrix(); return;
  }
  const fx = fwdW.x, fz = fwdW.z, fl = Math.hypot(fx, fz) || 1, hx = fx / fl, hz = fz / fl;
  if (game.camMode === 2) {
    car.mesh.localToWorld(tmpA.set(0.15, 0.95, 0)); car.mesh.localToWorld(tmpB.set(-25, 0.7, 0));
    camera.position.copy(tmpA); camera.lookAt(tmpB);
  } else {
    const dist = game.camMode === 0 ? 8.2 : 14, h = game.camMode === 0 ? 3.0 : 6.2;
    // arah kamera: gabungan heading & arah gerak biar halus saat drift
    const vl = Math.hypot(chassis.velocity.x, chassis.velocity.z);
    let dx = hx, dz = hz;
    if (vl > 8 && state.fs > 0) { dx = lerp(hx, chassis.velocity.x / vl, 0.35); dz = lerp(hz, chassis.velocity.z / vl, 0.35); const n = Math.hypot(dx, dz); dx /= n; dz /= n; }
    camPos.set(cp.x - dx * dist, cp.y + h, cp.z - dz * dist);
    if (camPos.y < 1) camPos.y = 1;
    camera.position.x = damp(camera.position.x, camPos.x, 7, dt); camera.position.y = damp(camera.position.y, camPos.y, 6, dt); camera.position.z = damp(camera.position.z, camPos.z, 7, dt);
    camLook.set(cp.x + dx * 4, cp.y + 1.1, cp.z + dz * 4); camera.lookAt(camLook);
  }
  game.shake = damp(game.shake, 0, 5, dt);
  const sh = game.shake * 0.35 + clamp((state.speed - 45) / 60, 0, 1) * 0.04;
  if (sh > 0.002) { camera.position.x += rr(-sh, sh); camera.position.y += rr(-sh, sh); camera.position.z += rr(-sh, sh); }
  const fov = 62 + clamp(state.speed / 80, 0, 1) * 22 + (keys.ShiftLeft ? 6 : 0);
  camera.fov = damp(camera.fov, fov, 4, dt); camera.updateProjectionMatrix();
}

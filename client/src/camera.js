import * as THREE from 'three';
import { camera } from './core/renderer.js';
import { clamp, lerp, damp, rr } from './core/util.js';
import { game } from './core/game.js';
import { keys } from './input.js';
import { chassis, fwdW, state, car } from './car/localCar.js';

const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
let orbit = 0;
export function updateCamera(dt) {
  const cp = chassis.position;
  if (!game.started) { // orbit menu
    orbit += dt * 0.12; tmpA.set(cp.x + Math.cos(orbit) * 9, cp.y + 2.6, cp.z + Math.sin(orbit) * 9);
    camera.position.copy(tmpA); camera.lookAt(cp.x, cp.y + 0.6, cp.z); camera.fov = 52; camera.updateProjectionMatrix(); return;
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

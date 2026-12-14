import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { clamp, lerp, damp } from '../core/util.js';
import { game } from '../core/game.js';
import { world, carMat, GROUP } from '../world/physics.js';
import { keys, touch } from '../input.js';
import { updateAudio, impactSound, popSound } from '../audio.js';
import { emitCarFx, newFxTimers } from '../fx/carFx.js';
import { createCarVisual } from './carModel.js';
import { SIM_MAX_SPEED, downforceAt, gripFromDown, inducedDrag } from '../../../shared/shop.js';

const FWD_SIGN = -1;           // depan model = -X, gaya maju = negatif

export const chassis = new CANNON.Body({ mass: 600, material: carMat });
chassis.addShape(new CANNON.Box(new CANNON.Vec3(2.05, 0.25, 0.93)), new CANNON.Vec3(0, 0.08, 0));
chassis.addShape(new CANNON.Box(new CANNON.Vec3(0.75, 0.32, 0.75)), new CANNON.Vec3(0.4, 0.65, 0));
chassis.position.set(45, 1.2, 30);
chassis.angularDamping = 0.35; chassis.linearDamping = 0.01; chassis.allowSleep = false;
chassis.collisionFilterGroup = GROUP.CAR; chassis.collisionFilterMask = GROUP.STATIC | GROUP.PROP | GROUP.REMOTE;
export const vehicle = new CANNON.RaycastVehicle({ chassisBody: chassis });
const WO = {
  radius: 0.38, directionLocal: new CANNON.Vec3(0, -1, 0), axleLocal: new CANNON.Vec3(0, 0, 1),
  suspensionStiffness: 38, suspensionRestLength: 0.32, maxSuspensionTravel: 0.32, maxSuspensionForce: 100000,
  dampingRelaxation: 2.6, dampingCompression: 4.6, frictionSlip: 1.8, rollInfluence: 0.012,
  customSlidingRotationalSpeed: -30, useCustomSlidingRotationalSpeed: true,
};
[[-1.35, 0.92], [-1.35, -0.92], [1.35, 0.92], [1.35, -0.92]].forEach(([x, z]) => vehicle.addWheel({ ...WO, chassisConnectionPointLocal: new CANNON.Vec3(x, 0.15, z) }));
vehicle.addToWorld(world);
export const car = createCarVisual();
chassis.addEventListener('collide', (e) => {
  const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
  if (v > 2.5) { impactSound(v); game.shake = Math.min(1, v / 14); }
});

/* ====================== simulasi mobil ====================== */
const ENGINE = 2200, BRAKE = 70, GEAR_MAX = [16, 28, 40, 52, 66, 85];
// pengaruh part dari toko (shared/shop.js computeStats); netral = mobil standar
export const tune = { power: 1, accel: 1, drag: 1, down: 1, thrust: 0, flame: 0, tone: 0, grip: 1, steer: 1, downF: 0.5, downR: 0.5 };   // grip/steer dari mobil yang dipilih (shared/cars.js)
export const setTune = (s) => Object.assign(tune, s);
let demoT = 0, demoPrev = false;   // saat berada di menu toko/bengkel: peragakan asap & api knalpot
let steer = 0, flipT = 0;
export const fwdW = new CANNON.Vec3();
const rightW = new CANNON.Vec3(), upW = new CANNON.Vec3();
export const state = { speed: 0, fs: 0, th: 0, brk: false, gear: 'N', rpm: 0.2 };
function gearInfo(sp) {
  sp /= Math.sqrt((tune.power + tune.thrust / 4400) / tune.drag);   // mobil lebih kencang: rentang gigi ikut melebar
  let g = 0; while (g < GEAR_MAX.length - 1 && sp > GEAR_MAX[g]) g++;
  const lo = g ? GEAR_MAX[g - 1] * 0.62 : 0; return { g: g + 1, rpm: 0.2 + 0.8 * clamp((sp - lo) / (GEAR_MAX[g] - lo), 0, 1) };
}
export function resetCar() {
  chassis.quaternion.vmult(new CANNON.Vec3(-1, 0, 0), fwdW);
  const th = Math.atan2(fwdW.z, -fwdW.x);
  chassis.position.y = Math.max(chassis.position.y, 0) + 1.5;
  chassis.quaternion.setFromEuler(0, th, 0); chassis.velocity.setZero(); chassis.angularVelocity.setZero(); flipT = 0; resetFlag = true;
}
// pindahkan mobil ke titik spawn menghadap yaw (radian)
export function placeCar(x, z, yaw) {
  chassis.position.set(x, 1.2, z); chassis.quaternion.setFromEuler(0, yaw, 0);
  chassis.velocity.setZero(); chassis.angularVelocity.setZero(); flipT = 0; resetFlag = true;
}
let resetFlag = false;
// Gaya hambatan udara, downforce, dan dorongan roket (Knalpot Tank) harus diterapkan di SETIAP sub-langkah fisika.
// Gaya yang dipasang sekali per frame hanya berlaku di sub-langkah pertama (gaya dihapus tiap langkah), padahal
// pada kecepatan tinggi langkah fisika diperkecil (lihat main.js), sehingga gaya akan berkurang berkali lipat.
const aero = { th: false, boost: false };
const FWD_LOCAL = new CANNON.Vec3(-1, 0, 0), thrustDir = new CANNON.Vec3();
const AXLE_F = new CANNON.Vec3(-1.35, 0, 0), AXLE_R = new CANNON.Vec3(1.35, 0, 0), relF = new CANNON.Vec3(), relR = new CANNON.Vec3();
world.addEventListener('preStep', () => {
  const v = chassis.velocity, sp = v.length();
  if (sp > SIM_MAX_SPEED) v.scale(SIM_MAX_SPEED / sp, v);   // batas keras 1080 km/jam: fisika stabil & di bawah batas validasi server
  const speed = Math.min(sp, SIM_MAX_SPEED);
  const dk = 0.9 * tune.drag * inducedDrag(tune);   // downforce besar -> hambatan sedikit lebih besar
  tmpV.set(-v.x * speed * dk, 0, -v.z * speed * dk); chassis.applyForce(tmpV);
  // downforce ditekan di titik sumbu depan & belakang (bukan di pusat) supaya keseimbangan part terasa di kemudi
  const df = downforceAt(speed, tune);
  chassis.quaternion.vmult(AXLE_F, relF); chassis.quaternion.vmult(AXLE_R, relR);
  tmpV.set(0, -df.front, 0); chassis.applyForce(tmpV, relF);
  tmpV.set(0, -df.rear, 0); chassis.applyForce(tmpV, relR);
  if (aero.th && tune.thrust > 0) {   // dorongan langsung ke arah depan mobil (tidak lewat ban, jadi tidak ada wheelspin)
    chassis.quaternion.vmult(FWD_LOCAL, thrustDir);
    const k = tune.thrust * (aero.boost ? 1.2 : 1);
    tmpV.set(thrustDir.x * k, thrustDir.y * k, thrustDir.z * k); chassis.applyForce(tmpV);
  }
});
const tmpV = new CANNON.Vec3(), exPos = new CANNON.Vec3(), exWorld = new CANNON.Vec3();
const fxTimers = newFxTimers();
const fx = { tips: null, flame: 0, onPop: () => popSound(tune.flame), th: false, br: false, hb: false, boost: false, steer: 0, slip: 0, speed: 0, vx: 0, vz: 0, fx: 0, fz: 0, rear: [null, null], exhaust: (x, y, z) => chassis.pointToWorldFrame(exPos.set(x, y, z), exWorld) };
export function drive(dt) {
  const menu = !!game.menu;   // di toko/bengkel: mobil diam (tidak menerima input)
  const hold = menu || game.frozen;   // ditahan juga saat hitung mundur balapan
  const th = !hold && (keys.KeyW || keys.ArrowUp || touch.up), br = !hold && (keys.KeyS || keys.ArrowDown || touch.down);
  const L = !hold && (keys.KeyA || keys.ArrowLeft || touch.left), R = !hold && (keys.KeyD || keys.ArrowRight || touch.right);
  const hb = !hold && keys.Space, boost = !hold && (keys.ShiftLeft || keys.ShiftRight);
  const v = chassis.velocity, speed = v.length();
  chassis.quaternion.vmult(new CANNON.Vec3(-1, 0, 0), fwdW); chassis.quaternion.vmult(new CANNON.Vec3(0, 0, -1), rightW); chassis.quaternion.vmult(new CANNON.Vec3(0, 1, 0), upW);
  const fs = v.dot(fwdW), vlat = v.dot(rightW);
  // kemudi bergantung kecepatan
  // kemudi menyempit sesuai kecepatan; di atas 55 m/s makin diredam supaya mobil tidak lepas kendali di ratusan km/jam
  const maxS = lerp(0.58, 0.17, clamp(speed / 55, 0, 1)) / (1 + (Math.max(0, speed - 55) / 90) ** 2) * (1 + (tune.steer - 1) * 0.6), tgt = ((L ? 1 : 0) - (R ? 1 : 0)) * maxS;
  steer = damp(steer, tgt, (tgt ? 7 : 11) * tune.steer, dt);   // mobil lebih akurat: kemudi lebih responsif
  vehicle.setSteeringValue(steer, 0); vehicle.setSteeringValue(steer, 1);
  let eng = 0, brk = 0;
  const eMul = tune.power * (1 + (tune.accel - 1) * clamp(1 - speed / 45, 0, 1));   // gearbox: akselerasi terasa di kecepatan rendah
  if (th) { if (fs < -1.5) brk = BRAKE; else eng = FWD_SIGN * ENGINE * eMul * (boost ? 1.7 : 1); }
  if (br) { if (fs > 1.5) brk = BRAKE; else if (fs > -22) eng = -FWD_SIGN * ENGINE * 0.6; }
  if (!th && !br) brk = hold ? BRAKE : 6;
  vehicle.applyEngineForce(0, 0); vehicle.applyEngineForce(0, 1); vehicle.applyEngineForce(eng, 2); vehicle.applyEngineForce(eng, 3);
  vehicle.setBrake(brk * 0.6, 0); vehicle.setBrake(brk * 0.6, 1);
  const rb = hb ? BRAKE * 1.8 : brk * 0.4; vehicle.setBrake(rb, 2); vehicle.setBrake(rb, 3);
  // cengkeraman naik dengan downforce NYATA di tiap sumbu (0 saat pelan, besar saat ngebut)
  const df = downforceAt(speed, tune), gripF = gripFromDown(df.front) * tune.grip, gripR = gripFromDown(df.rear) * tune.grip;
  const rg = (hb ? 0.65 : 1.7) * gripR; vehicle.wheelInfos[2].frictionSlip = vehicle.wheelInfos[3].frictionSlip = rg;
  vehicle.wheelInfos[0].frictionSlip = vehicle.wheelInfos[1].frictionSlip = 2.0 * gripF;
  // hambatan udara & downforce
  aero.th = !!th && !hold; aero.boost = !!boost;   // gaya hambat/downforce/dorongan diterapkan di preStep (tiap sub-langkah)
  // auto reset kalau terbalik
  flipT = upW.y < 0.25 && speed < 4 ? flipT + dt : 0; if (flipT > 2.5) resetCar();
  // status HUD
  const gi = gearInfo(Math.abs(fs));
  state.speed = speed; state.fs = fs; state.th = th ? 1 : 0; state.brk = !!br || !!hb;
  state.gear = fs < -0.8 ? 'R' : speed < 0.6 && !th ? 'N' : String(gi.g); state.rpm = gi.rpm;
  const slip = clamp((Math.abs(vlat) - 2) / 8, 0, 1) + (hb && speed > 6 ? 0.6 : 0);
  // asap & jejak ban
  for (const i of [2, 3]) { const w = vehicle.wheelInfos[i]; fx.rear[i - 2] = w.isInContact ? w.raycastResult.hitPointWorld : null; }
  fx.th = !!th; fx.br = !!br; fx.hb = !!hb; fx.boost = !!boost; fx.steer = steer; fx.slip = slip; fx.speed = speed;
  fx.tips = car.tips; fx.flame = tune.flame;
  if (menu) {   // peragaan: gas + nitro 0,9 dtk tiap 2,8 dtk, diakhiri letupan
    demoT += dt; const on = demoT % 2.8 < 0.9;
    if (demoPrev && !on) fxTimers.pop = 0.32;
    demoPrev = on; fx.th = on; fx.boost = on; fx.speed = on ? 12 : 0;
  }
  fx.vx = v.x; fx.vz = v.z; fx.fx = fwdW.x; fx.fz = fwdW.z;
  emitCarFx(fxTimers, fx, dt);
  updateAudio(state.rpm, hold ? 0 : state.th, slip, speed, tune.tone);
}

const wheelO = new THREE.Vector3();
export function syncLocalCar() {
  if (game.scripted) return;   // sinematik penangkapan menggerakkan mobil lewat skrip
  car.mesh.position.copy(chassis.position); car.mesh.quaternion.copy(chassis.quaternion);
  for (let i = 0; i < 4; i++) {
    vehicle.updateWheelTransform(i); const t = vehicle.wheelInfos[i].worldTransform, w = car.wheels[i];
    w.position.copy(t.position); w.quaternion.copy(t.quaternion);
    // model 3D: roda ditaruh di lubang rodanya sendiri (jarak sumbu roda & ukuran ban beda dengan fisika)
    if (car.wheelOff) w.position.add(wheelO.copy(car.wheelOff[i]).applyQuaternion(car.mesh.quaternion));
  }
  car.tailMat.emissiveIntensity = state.brk ? 4.5 : car.tailBase;
}

// state yang dikirim ke server (lihat shared/protocol.js)
export function getNetState(out) {
  const p = chassis.position, q = chassis.quaternion, v = chassis.velocity;
  out.th = fx.th; out.br = fx.br; out.hb = fx.hb; out.boost = fx.boost;
  out.rl = !!fx.rear[0]; out.rr = !!fx.rear[1]; out.reset = resetFlag; resetFlag = false;
  out.x = p.x; out.y = p.y; out.z = p.z; out.qx = q.x; out.qy = q.y; out.qz = q.z; out.qw = q.w;
  out.vx = v.x; out.vy = v.y; out.vz = v.z; out.steer = steer; out.slip = fx.slip;
  return out;
}

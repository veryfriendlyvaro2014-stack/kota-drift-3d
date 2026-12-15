import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { scene, camera } from '../core/renderer.js';
import { clamp, Y, Zax } from '../core/util.js';
import { world, GROUP } from '../world/physics.js';
import { emitCarFx, newFxTimers } from '../fx/carFx.js';
import { SnapBuffer } from '../net/interp.js';
import { createCarVisual, disposeCarVisual, updateSiren, setSkin, updateSkin } from './carModel.js';
import { CAR_COLORS } from '../../../shared/constants.js';

// posisi roda relatif chassis: [x, z, depan?]; y kira-kira posisi diam suspensi
const WHEELS = [[-1.35, 0.92, true], [-1.35, -0.92, true], [1.35, 0.92, false], [1.35, -0.92, false]];
const WHEEL_Y = -0.2, WHEEL_R = 0.38;

const tmpQ = new THREE.Quaternion(), steerQ = new THREE.Quaternion(), spinQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3(), fwd = new THREE.Vector3(), exOut = new THREE.Vector3();
const rearL = new THREE.Vector3(), rearR = new THREE.Vector3();

export const colorHex = (i) => '#' + CAR_COLORS[i % CAR_COLORS.length].toString(16).padStart(6, '0');

export function nameSprite(name, color, wanted = false) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = '600 30px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  const w = Math.min(244, ctx.measureText(name).width + 46);
  ctx.fillStyle = wanted ? 'rgba(150,10,20,.85)' : 'rgba(12,16,24,.62)'; ctx.beginPath(); ctx.roundRect(128 - w / 2, 10, w, 44, 22); ctx.fill();
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(128 - w / 2 + 22, 32, 8, 0, 7); ctx.fill();
  ctx.fillStyle = '#f4f6fa'; ctx.textBaseline = 'middle'; ctx.fillText(wanted ? `🚨 ${name}` : name, 128 - w / 2 + 38, 33, w - 46);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, fog: false, depthWrite: false }));
  s.scale.set(4, 1, 1); s.renderOrder = 10;
  return s;
}

// pasang 4 roda visual pada mobil yang badannya `m` (Object3D): belok depan, putar (spinQ); dipakai mobil remote, polisi, dan sinematik
export function poseWheels(car, m, steer, spinQ) {
  WHEELS.forEach(([x, z, front], i) => {
    const w = car.wheels[i], o = car.wheelOff?.[i];
    w.position.copy(m.localToWorld(o ? tmpV.set(x + o.x, WHEEL_Y + o.y, z + o.z) : tmpV.set(x, WHEEL_Y, z)));
    steerQ.setFromAxisAngle(Y, front ? steer : 0);
    w.quaternion.copy(m.quaternion).multiply(tmpQ.copy(steerQ).multiply(spinQ));
  });
}

export class RemoteCar {
  // police: mobil polisi dari server (id 250+): model polisi, tanpa label nama
  constructor({ id, name, color, car, skin = null, police = false }) {
    this.id = id; this.name = name; this.color = color; this.police = police; this.wanted = false;
    this.car = createCarVisual(CAR_COLORS[(color || 0) % CAR_COLORS.length], { headlights: false, carId: car, modelKey: police ? 'police' : null });
    if (skin) setSkin(this.car, skin);   // skin polisi pemain lain
    this.car.mesh.visible = false; this.car.wheels.forEach((w) => (w.visible = false));
    // body kinematik: mobil lokal bisa menabraknya, tapi ia tidak menggeser props
    this.body = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC });
    this.body.addShape(new CANNON.Box(new CANNON.Vec3(2.05, 0.25, 0.93)), new CANNON.Vec3(0, 0.08, 0));
    this.body.addShape(new CANNON.Box(new CANNON.Vec3(0.75, 0.32, 0.75)), new CANNON.Vec3(0.4, 0.65, 0));
    this.body.collisionFilterGroup = GROUP.REMOTE; this.body.collisionFilterMask = GROUP.CAR;
    this.body.allowSleep = false; this.body.position.set(0, -50, 0);
    world.addBody(this.body);
    this.label = nameSprite(name || '', colorHex(color || 0)); this.label.visible = false; this.label.userData.on = !police; if (!police) scene.add(this.label);
    this.buf = new SnapBuffer();
    this.pose = {}; this.spin = 0; this.fxT = newFxTimers();
    this.fx = { th: false, hb: false, boost: false, steer: 0, slip: 0, speed: 0, vx: 0, vz: 0, fx: 0, fz: 0, rear: [null, null], exhaust: (x, y, z) => this.car.mesh.localToWorld(exOut.set(x, y, z)) };
  }

  push(t, s) { this.buf.push(t, s); }

  get position() { return this.car.mesh.position; }

  update(rt, dt) {
    const s = this.buf.sample(rt, this.pose);
    if (!s) return;
    const p = this.pose, m = this.car.mesh;
    if (!m.visible) { m.visible = true; this.car.wheels.forEach((w) => (w.visible = true)); this.label.visible = !this.police; }
    m.position.set(p.x, p.y, p.z); m.quaternion.set(p.qx, p.qy, p.qz, p.qw); m.updateMatrixWorld();

    // body fisika mengikuti pose; kecepatan diisi supaya tabrakan terasa wajar
    this.body.position.set(p.x, p.y, p.z); this.body.quaternion.set(p.qx, p.qy, p.qz, p.qw);
    this.body.velocity.set(s.vx, s.vy, s.vz);

    // roda: belok dari steer, putar dari kecepatan maju (depan model = -X)
    fwd.set(-1, 0, 0).applyQuaternion(m.quaternion);
    const fs = s.vx * fwd.x + s.vy * fwd.y + s.vz * fwd.z;
    this.spin += (fs * dt) / this.car.wheelR;
    spinQ.setFromAxisAngle(Zax, this.spin);
    poseWheels(this.car, m, s.steer, spinQ);

    this.car.tailMat.emissiveIntensity = s.br || s.hb ? 4.5 : this.car.tailBase;
    if (this.police) updateSiren(this.car, performance.now() / 1000 + this.id * 0.37);
    else updateSkin(this.car, performance.now() / 1000 + this.id * 0.21);

    const f = this.fx;
    f.th = s.th; f.hb = s.hb; f.boost = s.boost; f.steer = s.steer; f.slip = s.slip;
    f.speed = Math.hypot(s.vx, s.vy, s.vz); f.vx = s.vx; f.vz = s.vz; f.fx = fwd.x; f.fz = fwd.z;
    f.rear[0] = s.rl ? m.localToWorld(rearL.set(1.35, WHEEL_Y - WHEEL_R, 0.92)) : null;
    f.rear[1] = s.rr ? m.localToWorld(rearR.set(1.35, WHEEL_Y - WHEEL_R, -0.92)) : null;
    emitCarFx(this.fxT, f, dt);

    // label nama memudar bila jauh
    if (this.police) return;
    this.label.position.set(p.x, p.y + 2.3, p.z);
    this.label.material.opacity = clamp(1 - (camera.position.distanceTo(m.position) - 70) / 50, 0, 1);
  }

  // tandai/lepas tanda "dikejar polisi" pada label nama (🚨, merah)
  setWanted(on) {
    if (this.police || on === this.wanted) return;
    this.wanted = on;
    scene.remove(this.label); this.label.material.map.dispose(); this.label.material.dispose();
    const vis = this.label.visible;
    this.label = nameSprite(this.name, colorHex(this.color), on); this.label.visible = vis; scene.add(this.label);
  }

  dispose() {
    world.removeBody(this.body);
    disposeCarVisual(this.car);
    if (!this.police) scene.remove(this.label);
    this.label.material.map.dispose(); this.label.material.dispose();
  }
}

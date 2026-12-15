// Ledakan mobil untuk sinematik: bola api, gelombang kejut, kilatan cahaya, serpihan, dan asap hitam. Semua objek dibuat di awal
// (termasuk PointLight) supaya tidak ada rekompilasi shader tepat saat meledak.
import * as THREE from 'three';
import { scene } from '../core/renderer.js';
import { spawnPuff } from './particles.js';
import { explodeSound } from '../audio.js';

const light = new THREE.PointLight(0xff8a3a, 0, 90, 2); scene.add(light);
const fireMat = (hex) => new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
const balls = [fireMat(0xff5a14), fireMat(0xffb347), fireMat(0xfff1c2)].map((m, i) => { const b = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), m); b.visible = false; b.userData.k = 1 - i * 0.28; scene.add(b); return b; });
const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2), fireMat(0xffd9a0)); ring.visible = false; scene.add(ring);
const debrisMat = [new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.8 }), new THREE.MeshStandardMaterial({ color: 0xcfcfcf, roughness: 0.6 }), new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff4400, emissiveIntensity: 1.5 })];
const debris = Array.from({ length: 22 }, (_, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.25 + (i % 5) * 0.12, 0.12 + (i % 3) * 0.08, 0.3 + (i % 4) * 0.1), debrisMat[i % 3]); m.visible = false; m.castShadow = true; scene.add(m); return { m, v: new THREE.Vector3(), w: new THREE.Vector3() }; });
const st = { on: false, t: 0, p: new THREE.Vector3() };

export function explode(pos, vel = null) {
  st.on = true; st.t = 0; st.p.copy(pos); explodeSound();
  for (const b of balls) { b.visible = true; b.position.copy(pos); b.position.y += 0.8; }
  ring.visible = true; ring.position.set(pos.x, 0.15, pos.z);
  for (const d of debris) {
    d.m.visible = true; d.m.position.copy(pos); d.m.position.y += 0.7;
    d.v.set((Math.random() - 0.5) * 16 + (vel ? vel.x * 0.5 : 0), 6 + Math.random() * 11, (Math.random() - 0.5) * 16 + (vel ? vel.z * 0.5 : 0));
    d.w.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
  }
}
export function updateExplosion(dt) {
  if (!st.on) return;
  st.t += dt; const t = st.t;
  for (const b of balls) { const k = b.userData.k, s = (0.6 + t * 9) * (0.5 + k * 0.7) * (t < 0.9 ? 1 : 0.0001 + Math.max(0, 1 - (t - 0.9) * 3)); b.scale.setScalar(Math.max(0.01, s)); b.material.opacity = Math.max(0, 1 - t / 0.95) * 0.9 * k; b.visible = b.material.opacity > 0.01; }
  const rs = 1 + t * 34; ring.scale.set(rs, 1, rs); ring.material.opacity = Math.max(0, 0.8 - t * 1.4); ring.visible = ring.material.opacity > 0.01;
  light.position.set(st.p.x, st.p.y + 3, st.p.z); light.intensity = 4200 * Math.exp(-t * 3.4);
  for (const d of debris) { if (!d.m.visible) continue; d.v.y -= 20 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt; if (d.m.position.y < 0.1) { d.m.position.y = 0.1; d.v.set(0, 0, 0); d.w.set(0, 0, 0); } }
  if (t < 2.2) for (let i = 0; i < 3; i++) spawnPuff(st.p.x + (Math.random() - 0.5) * 2.2, st.p.y + 0.6 + Math.random() * 1.5, st.p.z + (Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 3, 2 + Math.random() * 3.5, (Math.random() - 0.5) * 3, 1.6 + Math.random() * 1.8, 2.6 + Math.random() * 1.4, 0.18, 2.4, 0.7, 1.4, 0.6);
  if (t > 6) { st.on = false; light.intensity = 0; for (const d of debris) d.m.visible = false; }
}
export const explosionActive = () => st.on;
export function clearExplosion() { st.on = false; light.intensity = 0; for (const b of balls) b.visible = false; ring.visible = false; for (const d of debris) d.m.visible = false; }

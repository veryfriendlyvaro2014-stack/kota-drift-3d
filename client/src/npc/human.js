// Manusia animasi (model "Male Officer", J-Toastie, CC BY 3.0): NPC polisi pemberi misi dan perampok (diwarnai gelap + topeng).
// Satu file glb dimuat sekali; tiap karakter = klon (SkeletonUtils) dengan mixer sendiri.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { scene } from '../core/renderer.js';
import { logWarn } from '../core/errorlog.js';

const HEIGHT = 1.8;
let gltf = null, loading = null;
export function preloadHuman() {
  if (!loading) loading = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/officer.glb`).then((g) => { gltf = g; return g; }).catch((e) => { loading = null; logWarn('npc', 'model manusia gagal dimuat', { data: { err: String(e?.message || e) } }); });
  return loading;
}
export const humanReady = () => !!gltf;
// yaw game (depan = (-cos, sin)) -> rotasi Y model (depan +Z)
export const faceYaw = (yaw) => Math.atan2(-Math.cos(yaw), Math.sin(yaw));

// tint: warna pengali tekstur seragam (hex) atau null; mask: topeng hitam di kepala. Mengembalikan null bila model belum termuat.
export function createHuman({ tint = null, mask = false, parent = scene } = {}) {
  if (!gltf) { preloadHuman(); return null; }
  const model = SkeletonUtils.clone(gltf.scene);
  const mats = [];
  model.traverse((o) => {
    if (o.isMesh || o.isSkinnedMesh) {
      o.castShadow = true; o.frustumCulled = false;
      const clone = (m) => { const c = m.clone(); if (tint !== null) c.color.setHex(tint); mats.push(c); return c; };
      o.material = Array.isArray(o.material) ? o.material.map(clone) : clone(o.material);
    }
  });
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model), k = HEIGHT / Math.max(0.01, box.max.y - box.min.y);
  const root = new THREE.Group(), holder = new THREE.Group();
  holder.add(model); holder.scale.setScalar(k); holder.position.y = -box.min.y * k;
  root.add(holder); parent.add(root);
  const mixer = new THREE.AnimationMixer(model), act = {};
  for (const clip of gltf.animations) { const key = clip.name.split('|').pop().toLowerCase(); act[key] = mixer.clipAction(clip); }
  let cur = null;
  let head = null; model.traverse((o) => { if (o.isBone && o.name === 'Head') head = o; });
  let maskMesh = null;
  if (mask && head) { maskMesh = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.3, 0.28), new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.9 })); root.add(maskMesh); mats.push(maskMesh.material); }
  const v = new THREE.Vector3();
  const h = {
    root, mixer, act,
    play(name, fade = 0.2, speed = 1) {
      const a = act[name]; if (!a) return;
      if (a === cur) { a.timeScale = speed; return; }
      a.reset().setEffectiveTimeScale(speed).setEffectiveWeight(1).fadeIn(fade).play(); if (cur) cur.fadeOut(fade); cur = a;
    },
    update(dt) {
      mixer.update(dt);
      if (maskMesh) { root.updateMatrixWorld(true); head.getWorldPosition(v); root.worldToLocal(v); maskMesh.position.set(v.x, v.y + 0.02, v.z); }
    },
    dispose() { parent.remove(root); mixer.stopAllAction(); for (const m of mats) m.dispose(); },
  };
  h.play('idle', 0);
  return h;
}

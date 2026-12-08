import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { $ } from './util.js';
import { view, onViewChange } from './viewport.js';

export const canvas = $('c');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
export const maxPR = Math.min(window.devicePixelRatio || 1, 1.75);
export const quality = { pr: maxPR };
renderer.setPixelRatio(quality.pr);
renderer.setSize(view.w, view.h, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.6;

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(62, view.w / view.h, 0.5, 3000);
camera.position.set(60, 6, 40);

const rt = new THREE.WebGLRenderTarget(view.w * quality.pr, view.h * quality.pr, { type: THREE.HalfFloatType, samples: 4 });
export const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(quality.pr);
composer.setSize(view.w, view.h);
composer.addPass(new RenderPass(scene, camera));
export const bloom = new UnrealBloomPass(new THREE.Vector2(view.w, view.h), 0.5, 0.65, 0.88);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const resizeHooks = [];
export const onResize = (fn) => resizeHooks.push(fn);
export function applyResize() {
  const pr = quality.pr;
  renderer.setPixelRatio(pr);
  renderer.setSize(view.w, view.h, false);
  composer.setPixelRatio(pr);
  composer.setSize(view.w, view.h);
  camera.aspect = view.w / view.h;
  camera.updateProjectionMatrix();
  for (const fn of resizeHooks) fn();
}
onViewChange(applyResize);   // viewport.js mengukur ulang (termasuk putaran HP) lalu memanggil ini

// kualitas adaptif: turunkan resolusi bila rata-rata frame terlalu lambat
export function adaptQuality(avg) {
  if (avg > 1 / 40 && quality.pr > 0.7) { quality.pr = Math.max(0.7, quality.pr - 0.15); applyResize(); }
  else if (avg < 1 / 57 && quality.pr < maxPR) { quality.pr = Math.min(maxPR, quality.pr + 0.1); applyResize(); }
}

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { scene, camera, renderer, bloom } from '../core/renderer.js';
import { $, rr } from '../core/util.js';

export const sky = new Sky(); sky.scale.setScalar(2000); scene.add(sky);
const envScene = new THREE.Scene();
const skyEnv = new Sky(); skyEnv.scale.setScalar(2000); envScene.add(skyEnv);
const envGround = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x333333 }));
envGround.position.y = -4; envScene.add(envGround);
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null;

export const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); scene.add(hemi);
export const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera; sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 1; sc.far = 500;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06;
scene.add(sun); scene.add(sun.target);
const lightDir = new THREE.Vector3(0.5, 0.8, 0.3);

// bintang
const starGeo = new THREE.BufferGeometry();
{
  const n = 1800, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3(rr(-1, 1), rr(0.05, 1), rr(-1, 1)).normalize().multiplyScalar(1400);
    p.set([v.x, v.y, v.z], i * 3);
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
}
const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
const stars = new THREE.Points(starGeo, starMat); stars.frustumCulled = false; scene.add(stars);

export const PRESETS = [
  { name: 'Sore', elev: 5, az: 215, turb: 9, ray: 2.2, mie: 0.006, mieG: 0.88, lightCol: 0xffa25e, lightI: 4.4, lElev: 13, lAz: 215, hemiSky: 0xffb98a, hemiGnd: 0x3a2c28, hemiI: 0.9, fog: 0xdfa57c, fogD: 0.0017, exp: 0.62, env: 0.8, lamp: 0.25, win: 0.4, head: 0.3, stars: 0, bloom: 0.5, eg: 0x2a2018 },
  { name: 'Siang', elev: 52, az: 160, turb: 5, ray: 1.2, mie: 0.004, mieG: 0.8, lightCol: 0xfff4e0, lightI: 4.6, lElev: 52, lAz: 160, hemiSky: 0xbfd8ff, hemiGnd: 0x5a5648, hemiI: 1.1, fog: 0xb6d1ee, fogD: 0.0012, exp: 0.5, env: 1, lamp: 0, win: 0, head: 0, stars: 0, bloom: 0.22, eg: 0x555048 },
  { name: 'Malam', elev: -8, az: 215, turb: 2, ray: 0.2, mie: 0.001, mieG: 0.7, lightCol: 0x86a2ff, lightI: 1.0, lElev: 38, lAz: 120, hemiSky: 0x2a3b6a, hemiGnd: 0x0b0d14, hemiI: 0.6, fog: 0x0a1226, fogD: 0.0022, exp: 0.9, env: 0.4, lamp: 1.7, win: 0.9, head: 1, stars: 1, bloom: 0.38, eg: 0x05060a },
];
export const timeOfDay = { idx: 0, get preset() { return PRESETS[this.idx]; } };

// modul lain (lampu jalan, jendela, mobil, asap) mendaftar di sini supaya ikut berubah
const presetHooks = [];
export const onPreset = (fn) => presetHooks.push(fn);

const sunVec = new THREE.Vector3();
export function applyPreset(i) {
  timeOfDay.idx = i; const p = PRESETS[i];
  sunVec.setFromSphericalCoords(1, Math.PI / 2 - THREE.MathUtils.degToRad(p.elev), THREE.MathUtils.degToRad(p.az));
  for (const s of [sky, skyEnv]) {
    const u = s.material.uniforms;
    u.turbidity.value = p.turb; u.rayleigh.value = p.ray; u.mieCoefficient.value = p.mie; u.mieDirectionalG.value = p.mieG;
    u.sunPosition.value.copy(sunVec);
  }
  envGround.material.color.setHex(p.eg);
  lightDir.setFromSphericalCoords(1, Math.PI / 2 - THREE.MathUtils.degToRad(p.lElev), THREE.MathUtils.degToRad(p.lAz));
  sun.color.setHex(p.lightCol); sun.intensity = p.lightI;
  hemi.color.setHex(p.hemiSky); hemi.groundColor.setHex(p.hemiGnd); hemi.intensity = p.hemiI;
  scene.fog = new THREE.FogExp2(p.fog, p.fogD);
  renderer.toneMappingExposure = p.exp;
  scene.environmentIntensity = p.env;
  bloom.strength = p.bloom;
  starMat.opacity = p.stars;
  for (const fn of presetHooks) fn(p, i);
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0, 1, 3000);
  scene.environment = envRT.texture;
  $('mode').textContent = p.name;
}

// matahari/bayangan mengikuti mobil, langit & bintang mengikuti kamera
export function updateSky(cp) {
  sun.target.position.set(Math.round(cp.x), 0, Math.round(cp.z));
  sun.position.copy(sun.target.position).addScaledVector(lightDir, 220);
  stars.position.copy(camera.position);
  sky.position.copy(camera.position);
}

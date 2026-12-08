import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { scene, camera, renderer, bloom } from '../core/renderer.js';
import { $, rr } from '../core/util.js';
import { cycleState, fmtLeft, PHASES } from '../../../shared/daycycle.js';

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
  { name: 'Pagi', elev: 13, az: 100, turb: 6, ray: 2.0, mie: 0.005, mieG: 0.85, lightCol: 0xffd9b0, lightI: 3.9, lElev: 15, lAz: 100, hemiSky: 0xbcd0f0, hemiGnd: 0x4a4238, hemiI: 1.0, fog: 0xcfd9e6, fogD: 0.0016, exp: 0.58, env: 0.85, lamp: 0.05, win: 0.12, head: 0.1, stars: 0, bloom: 0.34, eg: 0x3a3530, tint: 0.8 },
  { name: 'Siang', elev: 52, az: 160, turb: 5, ray: 1.2, mie: 0.004, mieG: 0.8, lightCol: 0xfff4e0, lightI: 4.6, lElev: 52, lAz: 160, hemiSky: 0xbfd8ff, hemiGnd: 0x5a5648, hemiI: 1.1, fog: 0xb6d1ee, fogD: 0.0012, exp: 0.5, env: 1, lamp: 0, win: 0, head: 0, stars: 0, bloom: 0.22, eg: 0x555048, tint: 0.9 },
  { name: 'Malam', elev: -8, az: 215, turb: 2, ray: 0.2, mie: 0.001, mieG: 0.7, lightCol: 0x86a2ff, lightI: 1.0, lElev: 38, lAz: 120, hemiSky: 0x2a3b6a, hemiGnd: 0x0b0d14, hemiI: 0.6, fog: 0x0a1226, fogD: 0.0022, exp: 0.9, env: 0.4, lamp: 1.7, win: 0.9, head: 1, stars: 1, bloom: 0.38, eg: 0x05060a, tint: 0.28 },
];
// parameter yang di-interpolasi saat peralihan antar fase
const NUM_KEYS = ['elev', 'az', 'turb', 'ray', 'mie', 'mieG', 'lightI', 'lElev', 'lAz', 'hemiI', 'fogD', 'exp', 'env', 'lamp', 'win', 'head', 'stars', 'bloom', 'tint'];
const COL_KEYS = ['lightCol', 'hemiSky', 'hemiGnd', 'fog', 'eg'];
const cA = new THREE.Color(), cB = new THREE.Color();
function blendPresets(a, b, t) {
  t = t * t * (3 - 2 * t);   // smoothstep
  const o = { name: t < 0.5 ? a.name : b.name };
  for (const k of NUM_KEYS) o[k] = a[k] + (b[k] - a[k]) * t;
  for (const k of COL_KEYS) o[k] = cA.setHex(a[k]).lerp(cB.setHex(b[k]), t).getHex();
  return o;
}
// preset yang sedang berlaku (sudah termasuk campuran saat peralihan); dipakai modul lain saat dibuat
export const timeOfDay = { idx: 0, current: PRESETS[0], get preset() { return this.current; } };

// modul lain (lampu jalan, jendela, mobil, asap) mendaftar di sini supaya ikut berubah
const presetHooks = [];
export const onPreset = (fn) => presetHooks.push(fn);

const sunVec = new THREE.Vector3();
let lastEnvAt = 0;
function applyParams(p, regenEnv) {
  timeOfDay.current = p;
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
  if (scene.fog) { scene.fog.color.setHex(p.fog); scene.fog.density = p.fogD; } else scene.fog = new THREE.FogExp2(p.fog, p.fogD);
  renderer.toneMappingExposure = p.exp;
  scene.environmentIntensity = p.env;
  bloom.strength = p.bloom;
  starMat.opacity = p.stars;
  for (const fn of presetHooks) fn(p);
  if (regenEnv) {   // peta pantulan mahal: hanya dibuat ulang saat perlu, bukan tiap frame
    if (envRT) envRT.dispose();
    envRT = pmrem.fromScene(envScene, 0, 1, 3000);
    scene.environment = envRT.texture;
    lastEnvAt = performance.now();
  }
}

const ICONS = ['\u{1F305}', '☀️', '\u{1F319}'];   // pagi, siang, malam
const clockTime = $('clockTime'), clockIcon = $('clockIcon'), clockInfo = $('clockInfo');

// Dipanggil tiap frame. Waktu dari jam dinding (shared/daycycle.js) supaya semua pemain sinkron.
let lastKey = '', lastClock = '', lastLeft = '';
export function updateTimeOfDay(nowMs = Date.now()) {
  const c = cycleState(nowMs / 1000);
  const key = c.blend > 0 ? 'blend' : 'fase' + c.idx;
  if (c.blend > 0) {
    applyParams(blendPresets(PRESETS[c.idx], PRESETS[c.next], c.blend), performance.now() - lastEnvAt > 2000);
    timeOfDay.idx = c.blend > 0.5 ? c.next : c.idx;
  } else if (key !== lastKey) {   // fase stabil: langit hanya diterapkan sekali saat fase dimulai
    applyParams(PRESETS[c.idx], true);
    timeOfDay.idx = c.idx;
  }
  lastKey = key;
  // jam di pojok kanan bawah (DOM hanya disentuh bila teks berubah)
  if (c.clock !== lastClock) { clockTime.textContent = c.clock; clockIcon.textContent = ICONS[c.blend > 0.5 ? c.next : c.idx]; lastClock = c.clock; }
  const left = fmtLeft(c.left);
  if (left !== lastLeft) { clockInfo.textContent = `${PHASES[c.idx]} · berganti ${left}`; lastLeft = left; }
}

// matahari/bayangan mengikuti mobil, langit & bintang mengikuti kamera
export function updateSky(cp) {
  sun.target.position.set(Math.round(cp.x), 0, Math.round(cp.z));
  sun.position.copy(sun.target.position).addScaledVector(lightDir, 220);
  stars.position.copy(camera.position);
  sky.position.copy(camera.position);
}

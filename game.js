import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ====================== util ====================== */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt));
let seed = 20240607;
const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + (b - a) * rnd();
const Y = new THREE.Vector3(0, 1, 0), Zax = new THREE.Vector3(0, 0, 1);

/* ====================== renderer / scene ====================== */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const maxPR = Math.min(window.devicePixelRatio || 1, 1.75);
let pr = maxPR;
renderer.setPixelRatio(pr);
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.6;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 3000);
camera.position.set(60, 6, 40);

const rt = new THREE.WebGLRenderTarget(innerWidth * pr, innerHeight * pr, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(pr);
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.65, 0.88);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function applyResize() {
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(pr);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (smokeMat) smokeMat.uniforms.uScale.value = innerHeight * pr * 0.5;
}
addEventListener('resize', applyResize);

/* ====================== sky / light ====================== */
const sky = new Sky(); sky.scale.setScalar(2000); scene.add(sky);
const envScene = new THREE.Scene();
const skyEnv = new Sky(); skyEnv.scale.setScalar(2000); envScene.add(skyEnv);
const envGround = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x333333 }));
envGround.position.y = -4; envScene.add(envGround);
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null;

const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 3);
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

const PRESETS = [
  { name: 'Sore', elev: 5, az: 215, turb: 9, ray: 2.2, mie: 0.006, mieG: 0.88, lightCol: 0xffa25e, lightI: 4.4, lElev: 13, lAz: 215, hemiSky: 0xffb98a, hemiGnd: 0x3a2c28, hemiI: 0.9, fog: 0xdfa57c, fogD: 0.0017, exp: 0.62, env: 0.8, lamp: 0.25, win: 0.4, head: 0.3, stars: 0, bloom: 0.5, eg: 0x2a2018 },
  { name: 'Siang', elev: 52, az: 160, turb: 5, ray: 1.2, mie: 0.004, mieG: 0.8, lightCol: 0xfff4e0, lightI: 4.6, lElev: 52, lAz: 160, hemiSky: 0xbfd8ff, hemiGnd: 0x5a5648, hemiI: 1.1, fog: 0xb6d1ee, fogD: 0.0012, exp: 0.5, env: 1, lamp: 0, win: 0, head: 0, stars: 0, bloom: 0.22, eg: 0x555048 },
  { name: 'Malam', elev: -8, az: 215, turb: 2, ray: 0.2, mie: 0.001, mieG: 0.7, lightCol: 0x86a2ff, lightI: 1.0, lElev: 38, lAz: 120, hemiSky: 0x2a3b6a, hemiGnd: 0x0b0d14, hemiI: 0.6, fog: 0x0a1226, fogD: 0.0022, exp: 0.9, env: 0.4, lamp: 1.7, win: 0.9, head: 1, stars: 1, bloom: 0.38, eg: 0x05060a },
];
let presetIdx = 0;
const lamps = { bulbMat: null, poolMat: null }, winMats = [], headLights = [], tailMat = { m: null };
const sunVec = new THREE.Vector3();
function applyPreset(i) {
  presetIdx = i; const p = PRESETS[i];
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
  if (lamps.bulbMat) { lamps.bulbMat.emissiveIntensity = p.lamp * 3; lamps.poolMat.opacity = Math.min(0.55, p.lamp * 0.28); }
  winMats.forEach((m) => (m.emissiveIntensity = p.win));
  headLights.forEach((l) => (l.intensity = 2200 * p.head));
  if (tailMat.m) tailMat.base = 0.5 + p.lamp * 0.4;
  if (smokeMat) smokeMat.uniforms.uTint.value.setScalar(i === 2 ? 0.28 : i === 0 ? 0.7 : 0.9);
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0, 1, 3000);
  scene.environment = envRT.texture;
  $('mode').textContent = p.name;
}

/* ====================== textures ====================== */
const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
function canvasTex(w, h, draw, repeat = [1, 1], srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function speckle(ctx, w, h, n, lo, hi, a, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = Math.floor(rr(lo, hi));
    ctx.fillStyle = `rgba(${v},${v},${v},${a})`;
    ctx.fillRect(rnd() * w, rnd() * h, size * rr(0.5, 1.5), size * rr(0.5, 1.5));
  }
}
const E = 3.5 * 60 + 9;       // setengah lebar kota
const P = 60, RW = 18;        // periode blok, lebar jalan
const asphaltTex = canvasTex(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#303236'; ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, 14000, 20, 90, 0.35, 2); speckle(ctx, w, h, 2500, 90, 140, 0.25, 1.5);
  ctx.strokeStyle = 'rgba(10,10,12,.55)'; ctx.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) { ctx.beginPath(); let x = rnd() * w, y = rnd() * h; ctx.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rr(-30, 30); y += rr(-30, 30); ctx.lineTo(x, y); } ctx.stroke(); }
  // jejak ban halus
  ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.fillRect(w * 0.22, 0, w * 0.1, h); ctx.fillRect(w * 0.68, 0, w * 0.1, h);
}, [2 * E / 14, RW / 14]);
const concreteTex = canvasTex(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#8c8e8e'; ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, 9000, 90, 190, 0.25, 2);
  ctx.strokeStyle = 'rgba(40,40,40,.5)'; ctx.lineWidth = 3; ctx.strokeRect(0, 0, w, h); ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
}, [7, 7]);
const grassTex = (rep) => canvasTex(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#4b6c34'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 16000; i++) { ctx.fillStyle = `rgba(${Math.floor(rr(40, 90))},${Math.floor(rr(90, 150))},${Math.floor(rr(30, 60))},.35)`; ctx.fillRect(rnd() * w, rnd() * h, 2, rr(2, 5)); }
}, rep);
const woodTex = canvasTex(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#9a6b3c'; ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 32) { ctx.fillStyle = `rgba(60,35,15,${rr(.1, .3)})`; ctx.fillRect(0, y, w, 3); }
  speckle(ctx, w, h, 2500, 40, 120, 0.15, 2);
  ctx.strokeStyle = '#5a3a1c'; ctx.lineWidth = 12; ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.beginPath(); ctx.moveTo(6, 6); ctx.lineTo(w - 6, h - 6); ctx.moveTo(w - 6, 6); ctx.lineTo(6, h - 6); ctx.lineWidth = 8; ctx.stroke();
});
const radialTex = canvasTex(128, 128, (ctx, w, h) => {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}, [1, 1]);
radialTex.wrapS = radialTex.wrapT = THREE.ClampToEdgeWrapping;

/* fasad gedung: tekstur 16m x 24m (8 kolom x 8 baris) */
const PALS = [
  { wall: '#b9b2a6', win: '#2c3b4c', rough: 0.85, metal: 0.0 },
  { wall: '#7d8084', win: '#1c2733', rough: 0.8, metal: 0.05 },
  { wall: '#8d5a45', win: '#26303a', rough: 0.9, metal: 0.0 },
  { wall: '#2f4a66', win: '#6fa0c8', rough: 0.22, metal: 0.55, glass: true },
  { wall: '#cfc5ad', win: '#33414f', rough: 0.85, metal: 0.0 },
];
const facade = PALS.map((pal) => {
  const lit = [], W = 256, H = 384;
  const color = canvasTex(W, H, (ctx) => {
    ctx.fillStyle = pal.wall; ctx.fillRect(0, 0, W, H); speckle(ctx, W, H, 2500, 60, 200, 0.12, 2);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const x = c * 32, y = r * 48, on = rnd() < 0.38; lit.push([x, y, on]);
      if (pal.glass) {
        const g = ctx.createLinearGradient(x, y, x + 32, y + 48); g.addColorStop(0, '#9cc4e6'); g.addColorStop(1, '#3d6a92');
        ctx.fillStyle = g; ctx.fillRect(x + 1, y + 2, 30, 44);
      } else {
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(x + 4, y + 7, 24, 34);
        ctx.fillStyle = on ? '#ffe2a8' : pal.win; ctx.fillRect(x + 5, y + 8, 22, 32);
        ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(x + 5, y + 8, 22, 3);
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,.18)'; for (let r = 0; r < 8; r++) ctx.fillRect(0, r * 48, W, 2);
  });
  const emi = canvasTex(W, H, (ctx) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    for (const [x, y, on] of lit) if (on) { ctx.fillStyle = rnd() < 0.75 ? '#ffc772' : '#9fd0ff'; ctx.fillRect(x + 5, y + 8, 22, 32); }
  });
  const mat = new THREE.MeshStandardMaterial({ map: color, emissiveMap: emi, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: pal.rough, metalness: pal.metal });
  winMats.push(mat);
  return mat;
});
const roofMat = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.95 });

/* ====================== physics world ====================== */
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -12, 0) });
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true;
world.defaultContactMaterial.friction = 0.12;
world.defaultContactMaterial.restitution = 0.15;
const propMat = new CANNON.Material('prop');
world.addContactMaterial(new CANNON.ContactMaterial(propMat, propMat, { friction: 0.4, restitution: 0.2 }));
function staticBox(x, y, z, hx, hy, hz, quat) {
  const b = new CANNON.Body({ mass: 0 });
  b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
  b.position.set(x, y, z);
  if (quat) b.quaternion.set(quat.x, quat.y, quat.z, quat.w);
  world.addBody(b); return b;
}

staticBox(0, -5, 0, 1500, 5, 1500); // tanah (box, bukan Plane: raycast roda mengabaikan Plane)

/* ====================== kota ====================== */
const worldGroup = new THREE.Group(); scene.add(worldGroup);
const SLAB = 0.12;
const blocksInfo = [];   // untuk minimap
const lampPos = [], treePos = [];

// tanah luar
{
  const g = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: grassTex([380, 380]), roughness: 1 }));
  g.position.y = -0.03; g.receiveShadow = true; worldGroup.add(g);
}
// jalan
const roadMatX = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.92 });
const roadMatZ = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const roadGeo = new THREE.PlaneGeometry(2 * E, RW).rotateX(-Math.PI / 2);
for (let k = -4; k <= 3; k++) {
  const c = (k + 0.5) * P;
  const mx = new THREE.Mesh(roadGeo, roadMatX); mx.position.set(0, 0.012, c); mx.receiveShadow = true; worldGroup.add(mx);
  const mz = new THREE.Mesh(roadGeo, roadMatZ); mz.rotation.y = Math.PI / 2; mz.position.set(c, 0.016, 0); mz.receiveShadow = true; worldGroup.add(mz);
}
// marka jalan (instanced)
{
  const marks = [];   // [x,z,rotY,sx,sz]
  const cs = []; for (let k = -4; k <= 3; k++) cs.push((k + 0.5) * P);
  for (const c of cs) for (let m = 0; m < cs.length - 1; m++) {
    const a = cs[m] + 14.5, b = cs[m + 1] - 14.5, mid = (a + b) / 2, len = b - a;
    for (let t = a + 2; t < b - 2; t += 7) { marks.push([t, c, 0, 3, 0.22]); marks.push([c, t, Math.PI / 2, 3, 0.22]); }
    for (const s of [-1, 1]) { marks.push([mid, c + s * (RW / 2 - 0.7), 0, len, 0.16]); marks.push([c + s * (RW / 2 - 0.7), mid, Math.PI / 2, len, 0.16]); }
  }
  for (const cx of cs) for (const cz of cs) for (let i = -4; i <= 4; i++) {
    const o = i * 1.9;
    marks.push([cx - 12, cz + o, 0, 3.4, 0.9]); marks.push([cx + 12, cz + o, 0, 3.4, 0.9]);
    marks.push([cx + o, cz - 12, Math.PI / 2, 3.4, 0.9]); marks.push([cx + o, cz + 12, Math.PI / 2, 3.4, 0.9]);
  }
  const mm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.02, 1), new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), marks.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pp = new THREE.Vector3(), ss = new THREE.Vector3();
  marks.forEach(([x, z, ry, sx, sz], i) => {
    q.setFromAxisAngle(Y, ry); pp.set(x, 0.045, z); ss.set(sx, 1, sz); mm.setMatrixAt(i, m4.compose(pp, q, ss));
  });
  mm.receiveShadow = true; worldGroup.add(mm);
}

const slabMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.9 });
const parkMat = new THREE.MeshStandardMaterial({ map: grassTex([6, 6]), roughness: 1 });
const slabGeo = new THREE.BoxGeometry(42, SLAB, 42);

function addBuilding(cx, cz, w, d, h, mat) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv, ox = rnd(), oy = Math.floor(rnd() * 8) / 8;
  for (let f = 0; f < 6; f++) {
    if (f === 2 || f === 3) continue;
    const su = (f < 2 ? d : w) / 16, sv = h / 24;
    for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * su + ox, uv.getY(i) * sv + oy); }
  }
  const mesh = new THREE.Mesh(geo, [mat, mat, roofMat, roofMat, mat, mat]);
  mesh.position.set(cx, SLAB + h / 2, cz); mesh.castShadow = mesh.receiveShadow = true; worldGroup.add(mesh);
  staticBox(cx, SLAB + h / 2, cz, w / 2, h / 2, d / 2);
  if (h > 38) { // setback + antena
    const h2 = h * 0.22, up = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, h2, d * 0.62), mat);
    const g2 = up.geometry, uv2 = g2.attributes.uv;
    for (let f = 0; f < 6; f++) { if (f === 2 || f === 3) continue; for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv2.setXY(i, uv2.getX(i) * 0.6 + ox, uv2.getY(i) * 0.25 + oy); } }
    up.material = [mat, mat, roofMat, roofMat, mat, mat];
    up.position.set(cx, SLAB + h + h2 / 2, cz); up.castShadow = true; worldGroup.add(up);
    if (h > 55) {
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 14, 6), new THREE.MeshStandardMaterial({ color: 0x555555 }));
      ant.position.set(cx, SLAB + h + h2 + 7, cz); worldGroup.add(ant);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff1111, emissiveIntensity: 6 }));
      bulb.position.set(cx, SLAB + h + h2 + 14, cz); worldGroup.add(bulb);
    }
  } else {
    const ac = new THREE.Mesh(new THREE.BoxGeometry(rr(2, 4), 1.2, rr(2, 4)), new THREE.MeshStandardMaterial({ color: 0x70747a, roughness: 0.7, metalness: 0.4 }));
    ac.position.set(cx + rr(-w / 4, w / 4), SLAB + h + 0.6, cz + rr(-d / 4, d / 4)); ac.castShadow = true; worldGroup.add(ac);
  }
}

for (let bx = -3; bx <= 3; bx++) for (let bz = -3; bz <= 3; bz++) {
  const cx = bx * P, cz = bz * P, plaza = bx === 0 && bz === 0, park = !plaza && rnd() < 0.15;
  const slab = new THREE.Mesh(slabGeo, park ? parkMat : slabMat);
  slab.position.set(cx, SLAB / 2, cz); slab.receiveShadow = true; worldGroup.add(slab);
  staticBox(cx, SLAB / 2, cz, 21, SLAB / 2, 21);
  const info = { cx, cz, type: plaza ? 'plaza' : park ? 'park' : 'city', lots: [] };
  if (!plaza && !park) {
    const nx = rnd() < 0.5 ? 1 : 2, nz = rnd() < 0.5 ? 1 : 2, gap = 2;
    const lw = (36 - gap * (nx - 1)) / nx, ld = (36 - gap * (nz - 1)) / nz;
    const dist = Math.hypot(bx, bz), base = lerp(72, 16, clamp(dist / 4.3, 0, 1));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const w = lw * rr(0.78, 1), d = ld * rr(0.78, 1), h = clamp(base * rr(0.35, 1.1) + rr(6, 14), 10, 88);
      const x = cx - 18 + i * (lw + gap) + lw / 2, z = cz - 18 + j * (ld + gap) + ld / 2;
      addBuilding(x, z, w, d, h, facade[Math.floor(rnd() * PALS.length)]);
      info.lots.push([x, z, w, d]);
    }
  }
  if (park) for (let n = 0; n < 20; n++) treePos.push([cx + rr(-17, 17), cz + rr(-17, 17), true]);
  // lampu & pohon di trotoar
  for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) {
    if (sx === 0 && sz === 0) continue;
    if (Math.abs(sx) + Math.abs(sz) === 2 || rnd() < 0.9) lampPos.push([cx + sx * 19.6, cz + sz * 19.6]);
  }
  if (!plaza) for (const s of [-1, 1]) { treePos.push([cx + s * 19.6, cz - 10, true]); treePos.push([cx + s * 19.6, cz + 10, true]); treePos.push([cx - 10, cz + s * 19.6, true]); treePos.push([cx + 10, cz + s * 19.6, true]); }
  blocksInfo.push(info);
}
// hutan di luar tembok
for (let i = 0; i < 520; i++) {
  const a = rnd() * Math.PI * 2, r = rr(285, 520);
  treePos.push([Math.cos(a) * r, Math.sin(a) * r, false]);
}
// tembok batas
{
  const L = 262, wallMat = new THREE.MeshStandardMaterial({ color: 0x5b5e63, roughness: 0.9 });
  for (const [x, z, sx, sz] of [[0, L, L, 1], [0, -L, L, 1], [L, 0, 1, L], [-L, 0, 1, L]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx * 2, 6, sz * 2), wallMat); m.position.set(x, 3, z); m.castShadow = m.receiveShadow = true; worldGroup.add(m);
    staticBox(x, 3, z, sx, 3, sz);
  }
}
// bukit di kejauhan
{
  const hm = new THREE.MeshStandardMaterial({ color: 0x3b4d3c, roughness: 1, flatShading: true });
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + rnd() * 0.2, r = rr(780, 980), s = rr(160, 330);
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 1), hm);
    m.scale.y = rr(0.35, 0.7); m.position.set(Math.cos(a) * r, -s * 0.18, Math.sin(a) * r); m.rotation.y = rnd() * 6; worldGroup.add(m);
  }
}

/* lampu jalan, pohon (instanced) */
{
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5, metalness: 0.6 });
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.16, 7.2, 8).translate(0, 3.6, 0), poleMat, lampPos.length);
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.34, 10, 8).translate(0, 7.25, 0), lamps.bulbMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: 1 }), lampPos.length);
  lamps.poolMat = new THREE.MeshBasicMaterial({ map: radialTex, color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), lamps.poolMat, lampPos.length);
  const m4 = new THREE.Matrix4();
  lampPos.forEach(([x, z], i) => {
    m4.makeTranslation(x, SLAB, z); poles.setMatrixAt(i, m4); bulbs.setMatrixAt(i, m4);
    m4.compose(new THREE.Vector3(x, SLAB + 0.05, z), new THREE.Quaternion(), new THREE.Vector3(17, 1, 17)); pools.setMatrixAt(i, m4);
  });
  poles.castShadow = true; bulbs.frustumCulled = pools.frustumCulled = false;
  worldGroup.add(poles, bulbs, pools);

  const n = treePos.length, trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.26, 2.4, 7).translate(0, 1.2, 0), new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 1 }), n);
  const fm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
  const f1 = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.8, 1).scale(1, 1.25, 1).translate(0, 3.7, 0), fm, n);
  const f2 = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.25, 1).scale(1, 1.2, 1).translate(0, 5.3, 0), fm, n);
  const col = new THREE.Color(), q = new THREE.Quaternion();
  treePos.forEach(([x, z, near], i) => {
    const s = rr(0.8, 1.45), gy = near ? SLAB : 0;
    q.setFromAxisAngle(Y, rnd() * 6);
    m4.compose(new THREE.Vector3(x, gy, z), q, new THREE.Vector3(s, s, s));
    trunk.setMatrixAt(i, m4); f1.setMatrixAt(i, m4); f2.setMatrixAt(i, m4);
    col.setHSL(rr(0.22, 0.36), rr(0.45, 0.65), rr(0.2, 0.32)); if (rnd() < 0.08) col.setHSL(rr(0.05, 0.12), 0.7, 0.35);
    f1.setColorAt(i, col); f2.setColorAt(i, col);
    if (near) staticBox(x, SLAB + 1.8, z, 0.3, 1.8, 0.3);
  });
  trunk.castShadow = f1.castShadow = f2.castShadow = true; f1.receiveShadow = f2.receiveShadow = true;
  worldGroup.add(trunk, f1, f2);
}

/* ====================== ramp & properti dinamis ====================== */
const rampMat = new THREE.MeshStandardMaterial({ color: 0xd9822b, roughness: 0.55, metalness: 0.15 });
function addRamp(x, z, yaw, W = 7, L = 12, a = 0.3) {
  const t = 0.6, Lx = L * Math.cos(a), H = L * Math.sin(a);
  const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(Lx, 0); shape.lineTo(Lx, H); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: false }); geo.translate(-Lx / 2, 0, -W / 2);
  const mesh = new THREE.Mesh(geo, rampMat); mesh.position.set(x, SLAB, z); mesh.rotation.y = yaw; mesh.castShadow = mesh.receiveShadow = true; worldGroup.add(mesh);
  const lp = new THREE.Vector3(Math.sin(a) * t / 2, H / 2 - Math.cos(a) * t / 2, 0).applyAxisAngle(Y, yaw).add(mesh.position);
  const q = new THREE.Quaternion().setFromAxisAngle(Y, yaw).multiply(new THREE.Quaternion().setFromAxisAngle(Zax, a));
  staticBox(lp.x, lp.y, lp.z, L / 2, t / 2, W / 2, q);
}
const props = [];
function addProp(mesh, body) { mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh); body.allowSleep = true; body.sleepSpeedLimit = 0.25; body.sleepTimeLimit = 0.8; world.addBody(body); props.push({ mesh, body }); }
const crateGeo = new THREE.BoxGeometry(1, 1, 1), crateMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.85 });
const barrelGeo = new THREE.CylinderGeometry(0.4, 0.4, 1.0, 16);
const barrelMats = [0xc0392b, 0x2a6fb0, 0xd8a31a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.5 }));
const coneGeo = new THREE.ConeGeometry(0.28, 0.7, 12).translate(0, 0.35, 0), coneMat = new THREE.MeshStandardMaterial({ color: 0xff6a13, roughness: 0.5 });
function crate(x, y, z) { const b = new CANNON.Body({ mass: 14, material: propMat }); b.addShape(new CANNON.Box(new CANNON.Vec3(0.5, 0.5, 0.5))); b.position.set(x, y, z); addProp(new THREE.Mesh(crateGeo, crateMat), b); }
function barrel(x, y, z, m) { const b = new CANNON.Body({ mass: 10, material: propMat }); b.addShape(new CANNON.Box(new CANNON.Vec3(0.34, 0.5, 0.34))); b.position.set(x, y, z); addProp(new THREE.Mesh(barrelGeo, barrelMats[m % 3]), b); }
function cone(x, z) { const b = new CANNON.Body({ mass: 2.5, material: propMat }); b.addShape(new CANNON.Box(new CANNON.Vec3(0.22, 0.35, 0.22)), new CANNON.Vec3(0, 0.35 - 0.35, 0)); b.position.set(x, SLAB < 0.2 ? 0.36 : 0.36, z); const m = new THREE.Mesh(coneGeo, coneMat); m.position.y = -0.35; const g = new THREE.Group(); g.add(m); addProp(g, b); }

// plaza stunt di blok tengah
addRamp(-18, -8, 0, 7, 16, 0.19);
addRamp(18, 9, Math.PI, 7, 16, 0.19);
addRamp(-4, 14, -Math.PI / 2, 6, 8, 0.14);
for (let l = 0; l < 5; l++) for (let i = 0; i < 5 - l; i++) { const x = (i - (4 - l) / 2) * 1.04; crate(x, SLAB + 0.5 + l * 1.0, -16); crate(x, SLAB + 0.5 + l * 1.0, -17.05); }
for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) barrel(6 + c * 0.9, SLAB + 0.5 + r * 1.02, -5 + (r % 2) * 0.1, r + c);
for (let i = 0; i < 18; i++) cone(-14 + i * 1.6, 19.2);
// slalom di jalan awal
for (let i = 0; i < 16; i++) cone(18 - i * 9, 30 + (i % 2 ? 2.8 : -2.8));
for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) crate(-150 + i * 1.02, 0.5 + j * 1.0, 25 + (i % 2) * 0.05);

/* ====================== mobil ====================== */
const FWD_SIGN = -1;           // depan model = -X, gaya maju = negatif
function buildCar() {
  const g = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color: 0xc4101a, metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x080c10, metalness: 0.9, roughness: 0.05, clearcoat: 1 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.55, metalness: 0.3 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.18, metalness: 1 });
  const hl = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d4, emissiveIntensity: 2 });
  tailMat.m = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1a1a, emissiveIntensity: 1 }); tailMat.base = 0.7;
  const ext = (pts, depth, bev) => {
    const s = new THREE.Shape(); s.moveTo(...pts[0]); for (let i = 1; i < pts.length; i++) s.lineTo(...pts[i]); s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 5, curveSegments: 12 });
    geo.translate(0, 0, -depth / 2); return geo;
  };
  const body = new THREE.Mesh(ext([[-2.0, -0.3], [-2.03, 0.0], [-1.85, 0.17], [-1.2, 0.24], [-0.75, 0.3], [1.0, 0.33], [1.7, 0.3], [2.03, 0.22], [2.06, 0.0], [2.0, -0.3]], 1.7, 0.1), paint);
  const cabin = new THREE.Mesh(ext([[-0.85, 0.3], [-0.2, 0.78], [0.9, 0.8], [1.55, 0.34]], 1.38, 0.08), glass);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.07, 1.36), paint); roof.position.set(0.35, 0.89, 0);
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  body.castShadow = true; cabin.castShadow = true; g.add(body, cabin, roof);
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.1, 0.1, 0.38), hl, -2.12, 0.1, s * 0.62);
    add(new THREE.BoxGeometry(0.08, 0.13, 0.5), tailMat.m, 2.12, 0.17, s * 0.58);
    add(new THREE.BoxGeometry(0.16, 0.1, 0.2), paint, -0.75, 0.42, s * 0.98);
    add(new THREE.BoxGeometry(2.4, 0.08, 0.05), black, 0.0, -0.3, s * 0.97);
    add(new THREE.BoxGeometry(0.08, 0.34, 0.07), black, 1.95, 0.55, s * 0.55);
    add(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 10).rotateZ(Math.PI / 2), chrome, 2.12, -0.2, s * 0.5);
  }
  add(new THREE.BoxGeometry(0.06, 0.12, 0.8), black, -2.13, -0.03, 0);
  add(new THREE.BoxGeometry(0.45, 0.04, 1.9), black, -2.0, -0.31, 0);
  add(new THREE.BoxGeometry(0.5, 0.05, 1.7), black, 1.9, -0.31, 0);
  add(new THREE.BoxGeometry(0.55, 0.05, 1.9), black, 2.0, 0.76, 0);
  add(new THREE.BoxGeometry(2.0, 0.006, 0.2), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.3 }), -1.1, 0.305, 0);
  g.position.y = 0.15;
  return g;
}
function buildWheel() {
  const g = new THREE.Group(), r = 0.38;
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.3, 32).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.85 }));
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.31, 28).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xcfd4dc, roughness: 0.2, metalness: 1 }));
  const dark = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.315, 24).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, metalness: 0.6 }));
  g.add(tire, rim, dark);
  for (let i = 0; i < 5; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(r * 1.3, 0.07, 0.34), rim.material); s.rotation.z = (i * Math.PI) / 5; g.add(s);
  }
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return g;
}
const carMat = new CANNON.Material('car');
world.addContactMaterial(new CANNON.ContactMaterial(carMat, propMat, { friction: 0.25, restitution: 0.1 }));
const chassis = new CANNON.Body({ mass: 600, material: carMat });
chassis.addShape(new CANNON.Box(new CANNON.Vec3(2.05, 0.25, 0.93)), new CANNON.Vec3(0, 0.08, 0));
chassis.addShape(new CANNON.Box(new CANNON.Vec3(0.75, 0.32, 0.75)), new CANNON.Vec3(0.4, 0.65, 0));
chassis.position.set(45, 1.2, 30);
chassis.angularDamping = 0.35; chassis.linearDamping = 0.01; chassis.allowSleep = false;
const vehicle = new CANNON.RaycastVehicle({ chassisBody: chassis });
const WO = {
  radius: 0.38, directionLocal: new CANNON.Vec3(0, -1, 0), axleLocal: new CANNON.Vec3(0, 0, 1),
  suspensionStiffness: 38, suspensionRestLength: 0.32, maxSuspensionTravel: 0.32, maxSuspensionForce: 100000,
  dampingRelaxation: 2.6, dampingCompression: 4.6, frictionSlip: 1.8, rollInfluence: 0.012,
  customSlidingRotationalSpeed: -30, useCustomSlidingRotationalSpeed: true,
};
[[-1.35, 0.92], [-1.35, -0.92], [1.35, 0.92], [1.35, -0.92]].forEach(([x, z]) => vehicle.addWheel({ ...WO, chassisConnectionPointLocal: new CANNON.Vec3(x, 0.15, z) }));
vehicle.addToWorld(world);
const carMesh = new THREE.Group(); carMesh.add(buildCar()); scene.add(carMesh);
const wheelMeshes = [0, 1, 2, 3].map(() => { const w = buildWheel(); scene.add(w); return w; });
for (const s of [-1, 1]) { // lampu depan
  const sp = new THREE.SpotLight(0xfff0d0, 0, 140, 0.5, 0.6, 2); sp.position.set(-2.1, 0.25, s * 0.62);
  const tg = new THREE.Object3D(); tg.position.set(-30, -0.4, s * 0.5); carMesh.add(tg); sp.target = tg; carMesh.add(sp); headLights.push(sp);
}
chassis.addEventListener('collide', (e) => {
  const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
  if (v > 2.5) { impactSound(v); shake = Math.min(1, v / 14); }
});
let shake = 0;

/* ====================== partikel & skid ====================== */
// tekstur gumpalan asap (beberapa blob acak, tepi memudar)
const cloudTex = canvasTex(128, 128, (ctx, w, h) => {
  for (let i = 0; i < 26; i++) {
    const a = rnd() * 6.28, r = rnd() * w * 0.2, x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r, rad = rr(w * 0.12, w * 0.26);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, 'rgba(255,255,255,.34)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
  ctx.globalCompositeOperation = 'destination-in';
  const m = ctx.createRadialGradient(w / 2, h / 2, w * 0.1, w / 2, h / 2, w / 2); m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(0.7, 'rgba(0,0,0,.7)'); m.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = m; ctx.fillRect(0, 0, w, h);
}, [1, 1]);
cloudTex.wrapS = cloudTex.wrapT = THREE.ClampToEdgeWrapping;
const NP = 700, pPos = new Float32Array(NP * 3), pSize = new Float32Array(NP), pAlpha = new Float32Array(NP);
const pVel = new Float32Array(NP * 3), pLife = new Float32Array(NP), pMax = new Float32Array(NP);
const pRot = new Float32Array(NP), pRotV = new Float32Array(NP), pTone = new Float32Array(NP), pGrow = new Float32Array(NP), pA0 = new Float32Array(NP), pRise = new Float32Array(NP), pDrag = new Float32Array(NP);
const pGeo = new THREE.BufferGeometry();
const dyn = (arr, n) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
pGeo.setAttribute('position', dyn(pPos, 3)); pGeo.setAttribute('aSize', dyn(pSize, 1)); pGeo.setAttribute('aAlpha', dyn(pAlpha, 1));
pGeo.setAttribute('aRot', dyn(pRot, 1)); pGeo.setAttribute('aTone', dyn(pTone, 1));
const smokeMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uMap: { value: cloudTex }, uScale: { value: innerHeight * pr * 0.5 }, uTint: { value: new THREE.Color(0.7, 0.7, 0.7) } },
  vertexShader: 'attribute float aSize; attribute float aAlpha; attribute float aRot; attribute float aTone; varying float vA; varying float vR; varying float vT; uniform float uScale; void main(){ vA=aAlpha; vR=aRot; vT=aTone; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=aSize*uScale/max(-mv.z,0.1); gl_Position=projectionMatrix*mv; }',
  fragmentShader: 'uniform sampler2D uMap; uniform vec3 uTint; varying float vA; varying float vR; varying float vT; void main(){ vec2 c=gl_PointCoord-0.5; float s=sin(vR), co=cos(vR); c=vec2(co*c.x-s*c.y, s*c.x+co*c.y)+0.5; float a=texture2D(uMap,c).a; gl_FragColor=vec4(uTint*vT,a*vA); }',
});
const smoke = new THREE.Points(pGeo, smokeMat); smoke.frustumCulled = false; scene.add(smoke);
let pCursor = 0;
function puff(x, y, z, vx, vy, vz, size, life, tone, grow, alpha, rise, drag) {
  const i = pCursor; pCursor = (pCursor + 1) % NP;
  pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z; pVel[i * 3] = vx; pVel[i * 3 + 1] = vy; pVel[i * 3 + 2] = vz;
  pLife[i] = pMax[i] = life; pSize[i] = size; pTone[i] = tone; pGrow[i] = grow; pA0[i] = alpha; pRise[i] = rise; pDrag[i] = drag;
  pRot[i] = rnd() * 6.28; pRotV[i] = rr(-1.2, 1.2);
}
function spawnSmoke(p, vx, vz) { // asap ban (putih tebal)
  puff(p.x + rr(-0.15, 0.15), p.y + 0.15, p.z + rr(-0.15, 0.15), vx * 0.15 + rr(-1, 1), rr(0.5, 1.4), vz * 0.15 + rr(-1, 1), rr(0.9, 1.4), rr(1.1, 1.9), 0.95, 2.2, 0.42, 0.5, 1.3);
}
function spawnExhaust(p, bx, bz, vx, vz, power) { // asap knalpot (abu tipis, ikut terseret angin mobil)
  puff(p.x, p.y, p.z, bx * (1.4 + power * 2.2) + vx * 0.35 + rr(-0.25, 0.25), rr(0.15, 0.5) + power * 0.35, bz * (1.4 + power * 2.2) + vz * 0.35 + rr(-0.25, 0.25),
    rr(0.22, 0.34) * (1 + power * 0.7), rr(0.7, 1.2) + power * 0.7, lerp(0.55, 0.32, power), 1.5 + power * 1.6, 0.34 + power * 0.22, 0.55 + power * 0.25, 1.9);
}
const SK = 600, skidMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.3, 0.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 }), SK);
skidMesh.count = 0; skidMesh.frustumCulled = false; scene.add(skidMesh);
let skI = 0, skN = 0; const skM = new THREE.Matrix4(), skQ = new THREE.Quaternion(), skP = new THREE.Vector3(), skS = new THREE.Vector3(1, 1, 1);
function addSkid(p, dx, dz) {
  skQ.setFromAxisAngle(Y, Math.atan2(dx, dz)); skP.set(p.x, Math.max(p.y, 0) + 0.06, p.z);
  skidMesh.setMatrixAt(skI, skM.compose(skP, skQ, skS)); skI = (skI + 1) % SK; skN = Math.min(skN + 1, SK); skidMesh.count = skN; skidMesh.instanceMatrix.needsUpdate = true;
}

/* ====================== audio ====================== */
let audio = null;
function initAudio() {
  if (audio) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  const ctx = new AC(), master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
  const eg = ctx.createGain(); eg.gain.value = 0;
  const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; const o2 = ctx.createOscillator(); o2.type = 'square';
  o1.connect(f); o2.connect(f); f.connect(eg); eg.connect(master); o1.start(); o2.start();
  const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const noise = (type, freq, q) => { const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; const bf = ctx.createBiquadFilter(); bf.type = type; bf.frequency.value = freq; bf.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(bf); bf.connect(g); g.connect(master); s.start(); return g; };
  audio = { ctx, o1, o2, f, eg, skid: noise('bandpass', 1800, 1.2), wind: noise('lowpass', 500, 0.5), nb, master };
}
function updateAudio(rpm, th, slip, speed) {
  if (!audio) return; const t = audio.ctx.currentTime, base = 38 + rpm * 150;
  audio.o1.frequency.setTargetAtTime(base, t, 0.05); audio.o2.frequency.setTargetAtTime(base * 0.5, t, 0.05);
  audio.f.frequency.setTargetAtTime(500 + rpm * 1800 + th * 600, t, 0.08);
  audio.eg.gain.setTargetAtTime(0.1 + th * 0.1, t, 0.08);
  audio.skid.gain.setTargetAtTime(clamp(slip, 0, 1) * 0.22, t, 0.05);
  audio.wind.gain.setTargetAtTime(clamp(speed / 70, 0, 1) * 0.25, t, 0.1);
}
function impactSound(v) {
  if (!audio) return; const c = audio.ctx, s = c.createBufferSource(); s.buffer = audio.nb;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; const g = c.createGain(), t = c.currentTime;
  g.gain.setValueAtTime(clamp(v / 18, 0.1, 1) * 0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  s.connect(f); f.connect(g); g.connect(audio.master); s.start(t, Math.random(), 0.5);
}

/* ====================== input ====================== */
const keys = {}, touch = {};
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyR') resetCar();
  if (e.code === 'KeyC') camMode = (camMode + 1) % 3;
  if (e.code === 'KeyT') applyPreset((presetIdx + 1) % PRESETS.length);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
[['tl', 'left'], ['tr', 'right'], ['tg', 'up'], ['tb', 'down']].forEach(([id, k]) => {
  const el = $(id); const on = (v) => (e) => { touch[k] = v; e.preventDefault(); };
  el.addEventListener('pointerdown', on(true)); el.addEventListener('pointerup', on(false)); el.addEventListener('pointerleave', on(false)); el.addEventListener('pointercancel', on(false));
});

/* ====================== simulasi mobil ====================== */
const ENGINE = 2200, BRAKE = 70, GEAR_MAX = [16, 28, 40, 52, 66, 85];
let steer = 0, camMode = 0, flipT = 0, started = false;
const fwdW = new CANNON.Vec3(), rightW = new CANNON.Vec3(), upW = new CANNON.Vec3();
const state = { speed: 0, fs: 0, th: 0, brk: false, gear: 'N', rpm: 0.2 };
function gearInfo(sp) {
  let g = 0; while (g < GEAR_MAX.length - 1 && sp > GEAR_MAX[g]) g++;
  const lo = g ? GEAR_MAX[g - 1] * 0.62 : 0; return { g: g + 1, rpm: 0.2 + 0.8 * clamp((sp - lo) / (GEAR_MAX[g] - lo), 0, 1) };
}
function resetCar() {
  chassis.quaternion.vmult(new CANNON.Vec3(-1, 0, 0), fwdW);
  const th = Math.atan2(fwdW.z, -fwdW.x);
  chassis.position.y = Math.max(chassis.position.y, 0) + 1.5;
  chassis.quaternion.setFromEuler(0, th, 0); chassis.velocity.setZero(); chassis.angularVelocity.setZero(); flipT = 0;
}
const tmpV = new CANNON.Vec3(), exPos = new CANNON.Vec3(), exWorld = new CANNON.Vec3();
let skidT = 0, exAcc = 0;
function drive(dt) {
  const th = keys.KeyW || keys.ArrowUp || touch.up, br = keys.KeyS || keys.ArrowDown || touch.down;
  const L = keys.KeyA || keys.ArrowLeft || touch.left, R = keys.KeyD || keys.ArrowRight || touch.right;
  const hb = keys.Space, boost = keys.ShiftLeft || keys.ShiftRight;
  const v = chassis.velocity, speed = v.length();
  chassis.quaternion.vmult(new CANNON.Vec3(-1, 0, 0), fwdW); chassis.quaternion.vmult(new CANNON.Vec3(0, 0, -1), rightW); chassis.quaternion.vmult(new CANNON.Vec3(0, 1, 0), upW);
  const fs = v.dot(fwdW), vlat = v.dot(rightW);
  // kemudi bergantung kecepatan
  const maxS = lerp(0.58, 0.17, clamp(speed / 55, 0, 1)), tgt = ((L ? 1 : 0) - (R ? 1 : 0)) * maxS;
  steer = damp(steer, tgt, tgt ? 7 : 11, dt);
  vehicle.setSteeringValue(steer, 0); vehicle.setSteeringValue(steer, 1);
  let eng = 0, brk = 0;
  if (th) { if (fs < -1.5) brk = BRAKE; else eng = FWD_SIGN * ENGINE * (boost ? 1.7 : 1); }
  if (br) { if (fs > 1.5) brk = BRAKE; else if (fs > -22) eng = -FWD_SIGN * ENGINE * 0.6; }
  if (!th && !br) brk = 6;
  vehicle.applyEngineForce(0, 0); vehicle.applyEngineForce(0, 1); vehicle.applyEngineForce(eng, 2); vehicle.applyEngineForce(eng, 3);
  vehicle.setBrake(brk * 0.6, 0); vehicle.setBrake(brk * 0.6, 1);
  const rb = hb ? BRAKE * 1.8 : brk * 0.4; vehicle.setBrake(rb, 2); vehicle.setBrake(rb, 3);
  const rg = hb ? 0.65 : 1.7; vehicle.wheelInfos[2].frictionSlip = vehicle.wheelInfos[3].frictionSlip = rg;
  vehicle.wheelInfos[0].frictionSlip = vehicle.wheelInfos[1].frictionSlip = 2.0;
  // hambatan udara & downforce
  tmpV.set(-v.x * speed * 0.9, -speed * speed * 0.35, -v.z * speed * 0.9); chassis.applyForce(tmpV);
  // auto reset kalau terbalik
  flipT = upW.y < 0.25 && speed < 4 ? flipT + dt : 0; if (flipT > 2.5) resetCar();
  // status HUD
  const gi = gearInfo(Math.abs(fs));
  state.speed = speed; state.fs = fs; state.th = th ? 1 : 0; state.brk = !!br || !!hb;
  state.gear = fs < -0.8 ? 'R' : speed < 0.6 && !th ? 'N' : String(gi.g); state.rpm = gi.rpm;
  const slip = clamp((Math.abs(vlat) - 2) / 8, 0, 1) + (hb && speed > 6 ? 0.6 : 0);
  // asap & jejak ban
  skidT -= dt;
  if (skidT <= 0 && speed > 3 && (slip > 0.2 || (th && Math.abs(steer) > 0.2 && speed > 14))) {
    skidT = 0.035;
    for (const i of [2, 3]) { const w = vehicle.wheelInfos[i]; if (w.isInContact) { const p = w.raycastResult.hitPointWorld; if (slip > 0.2) addSkid(p, v.x, v.z); spawnSmoke(p, v.x, v.z); if (slip > 0.6) spawnSmoke(p, v.x, v.z); } }
  }
  // asap knalpot: tipis saat idle, makin tebal saat gas, belok, drift & nitro
  const turning = Math.abs(steer) > 0.1 || slip > 0.1;
  const power = clamp((th ? 0.35 : 0) + (turning && th ? 0.3 : 0) + clamp(slip, 0, 1) * 0.4 + (boost ? 0.35 : 0) + (hb && th ? 0.2 : 0), 0, 1);
  exAcc += dt * (9 + power * 95);
  while (exAcc >= 1) {
    exAcc -= 1;
    for (const z of [-0.5, 0.5]) { exPos.set(2.2, -0.05, z); chassis.pointToWorldFrame(exPos, exWorld); spawnExhaust(exWorld, -fwdW.x, -fwdW.z, v.x, v.z, power); }
  }
  updateAudio(state.rpm, state.th, slip, speed);
}
const tailBase = () => tailMat.base || 0.7;

/* ====================== kamera ====================== */
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
let camYaw = 0, orbit = 0;
function updateCamera(dt) {
  const cp = chassis.position;
  if (!started) { // orbit menu
    orbit += dt * 0.12; tmpA.set(cp.x + Math.cos(orbit) * 9, cp.y + 2.6, cp.z + Math.sin(orbit) * 9);
    camera.position.copy(tmpA); camera.lookAt(cp.x, cp.y + 0.6, cp.z); camera.fov = 52; camera.updateProjectionMatrix(); return;
  }
  const fx = fwdW.x, fz = fwdW.z, fl = Math.hypot(fx, fz) || 1, hx = fx / fl, hz = fz / fl;
  if (camMode === 2) {
    carMesh.localToWorld(tmpA.set(0.15, 0.95, 0)); carMesh.localToWorld(tmpB.set(-25, 0.7, 0));
    camera.position.copy(tmpA); camera.lookAt(tmpB);
  } else {
    const dist = camMode === 0 ? 8.2 : 14, h = camMode === 0 ? 3.0 : 6.2, sp = state.speed;
    // arah kamera: gabungan heading & arah gerak biar halus saat drift
    const vl = Math.hypot(chassis.velocity.x, chassis.velocity.z);
    let dx = hx, dz = hz;
    if (vl > 8 && state.fs > 0) { dx = lerp(hx, chassis.velocity.x / vl, 0.35); dz = lerp(hz, chassis.velocity.z / vl, 0.35); const n = Math.hypot(dx, dz); dx /= n; dz /= n; }
    camPos.set(cp.x - dx * dist, cp.y + h, cp.z - dz * dist);
    if (camPos.y < 1) camPos.y = 1;
    camera.position.x = damp(camera.position.x, camPos.x, 7, dt); camera.position.y = damp(camera.position.y, camPos.y, 6, dt); camera.position.z = damp(camera.position.z, camPos.z, 7, dt);
    camLook.set(cp.x + dx * 4, cp.y + 1.1, cp.z + dz * 4); camera.lookAt(camLook);
  }
  shake = damp(shake, 0, 5, dt);
  const sh = shake * 0.35 + clamp((state.speed - 45) / 60, 0, 1) * 0.04;
  if (sh > 0.002) { camera.position.x += rr(-sh, sh); camera.position.y += rr(-sh, sh); camera.position.z += rr(-sh, sh); }
  const fov = 62 + clamp(state.speed / 80, 0, 1) * 22 + (keys.ShiftLeft ? 6 : 0);
  camera.fov = damp(camera.fov, fov, 4, dt); camera.updateProjectionMatrix();
}

/* ====================== minimap & HUD ====================== */
const mini = $('mini'), mctx = mini.getContext('2d'), elSpeed = $('speed'), elGear = $('gear'), elBar = $('barfill'), elFps = $('fps');
function drawMini() {
  const S = 170, sc = 0.34, cp = chassis.position, c = mctx;
  c.clearRect(0, 0, S, S); c.save(); c.beginPath(); c.arc(S / 2, S / 2, S / 2, 0, 7); c.clip();
  c.fillStyle = '#10161d'; c.fillRect(0, 0, S, S);
  c.translate(S / 2, S / 2 + 18); c.rotate(-Math.PI / 2 - Math.atan2(fwdW.z, fwdW.x)); c.scale(sc, sc); c.translate(-cp.x, -cp.z);
  c.fillStyle = '#2b3b2a';
  for (const b of blocksInfo) { if (b.type === 'park') { c.fillStyle = '#2f5a2e'; c.fillRect(b.cx - 21, b.cz - 21, 42, 42); } }
  c.fillStyle = '#4b5663';
  for (const b of blocksInfo) for (const [x, z, w, d] of b.lots) c.fillRect(x - w / 2, z - d / 2, w, d);
  c.strokeStyle = '#8791a0'; c.lineWidth = 2 / sc;
  c.strokeRect(-262, -262, 524, 524);
  c.restore();
  c.save(); c.translate(S / 2, S / 2 + 18); c.fillStyle = '#ff4d3d'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(0, 3); c.lineTo(-6, 7); c.closePath(); c.fill(); c.restore();
}
let frames = 0, fpsT = 0, qT = 0, qN = 0;
function hud(dt) {
  const kmh = Math.round(state.speed * 3.6);
  elSpeed.textContent = kmh; elGear.textContent = state.gear; elBar.style.width = Math.min(100, (state.speed / 85) * 100) + '%';
  frames++; fpsT += dt; qT += dt; qN++;
  if (fpsT >= 0.5) { elFps.textContent = Math.round(frames / fpsT) + ' fps'; frames = 0; fpsT = 0; }
  if (qT >= 2.5) { // kualitas adaptif
    const avg = qT / qN; qT = 0; qN = 0;
    if (avg > 1 / 40 && pr > 0.7) { pr = Math.max(0.7, pr - 0.15); applyResize(); }
    else if (avg < 1 / 57 && pr < maxPR) { pr = Math.min(maxPR, pr + 0.1); applyResize(); }
  }
}

/* ====================== loop ====================== */
const m4s = new THREE.Matrix4();
function syncVisuals(dt) {
  carMesh.position.copy(chassis.position); carMesh.quaternion.copy(chassis.quaternion);
  for (let i = 0; i < 4; i++) { vehicle.updateWheelTransform(i); const t = vehicle.wheelInfos[i].worldTransform; wheelMeshes[i].position.copy(t.position); wheelMeshes[i].quaternion.copy(t.quaternion); }
  for (const p of props) if (p.body.sleepState !== CANNON.Body.SLEEPING) { p.mesh.position.copy(p.body.position); p.mesh.quaternion.copy(p.body.quaternion); }
  tailMat.m.emissiveIntensity = state.brk ? 4.5 : tailBase();
  // partikel
  for (let i = 0; i < NP; i++) {
    if (pLife[i] > 0) {
      pLife[i] -= dt; const k = Math.max(pLife[i], 0) / pMax[i];
      pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
      const d = Math.max(0, 1 - pDrag[i] * dt);
      pVel[i * 3] *= d; pVel[i * 3 + 2] *= d; pVel[i * 3 + 1] = pVel[i * 3 + 1] * d + pRise[i] * dt; // naik pelan (panas) & melambat
      pSize[i] += dt * pGrow[i]; pRot[i] += pRotV[i] * dt;
      pAlpha[i] = pA0[i] * Math.min(1, (1 - k) * 8) * k * k; // muncul halus, memudar kuadratik
    } else pAlpha[i] = 0;
  }
  const pa = pGeo.attributes; pa.position.needsUpdate = pa.aSize.needsUpdate = pa.aAlpha.needsUpdate = pa.aRot.needsUpdate = pa.aTone.needsUpdate = true;
  // matahari/bayangan mengikuti mobil
  const cp = chassis.position;
  sun.target.position.set(Math.round(cp.x), 0, Math.round(cp.z));
  sun.position.copy(sun.target.position).addScaledVector(lightDir, 220);
  stars.position.copy(camera.position);
  sky.position.copy(camera.position);
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  drive(dt);
  world.step(1 / 60, dt, 5);
  syncVisuals(dt); updateCamera(dt); hud(dt); drawMini();
  composer.render(dt);
}

/* ====================== mulai ====================== */
applyPreset(0);
applyResize();
requestAnimationFrame(frame);
const go = $('go');
go.disabled = false; go.textContent = 'MULAI MENGEMUDI';
go.addEventListener('click', () => { initAudio(); if (audio && audio.ctx.state === 'suspended') audio.ctx.resume(); started = true; $('start').style.display = 'none'; });
addEventListener('keydown', (e) => { if (!started && (e.code === 'Enter')) go.click(); });
window.__g = { chassis, vehicle, keys, camera, state, scene, renderer, world, drive, resetCar, get pr() { return pr; }, get started() { return started; }, go: () => go.click() };

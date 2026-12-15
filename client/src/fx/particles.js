import { view } from '../core/viewport.js';
import * as THREE from 'three';
import { scene, quality, onResize } from '../core/renderer.js';
import { rnd, rr, lerp, Y } from '../core/util.js';
import { canvasTex } from '../world/textures.js';
import { onPreset } from '../world/sky.js';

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
  uniforms: { uMap: { value: cloudTex }, uScale: { value: view.h * quality.pr * 0.5 }, uTint: { value: new THREE.Color(0.7, 0.7, 0.7) } },
  vertexShader: 'attribute float aSize; attribute float aAlpha; attribute float aRot; attribute float aTone; varying float vA; varying float vR; varying float vT; uniform float uScale; void main(){ vA=aAlpha; vR=aRot; vT=aTone; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=aSize*uScale/max(-mv.z,0.1); gl_Position=projectionMatrix*mv; }',
  fragmentShader: 'uniform sampler2D uMap; uniform vec3 uTint; varying float vA; varying float vR; varying float vT; void main(){ vec2 c=gl_PointCoord-0.5; float s=sin(vR), co=cos(vR); c=vec2(co*c.x-s*c.y, s*c.x+co*c.y)+0.5; float a=texture2D(uMap,c).a; gl_FragColor=vec4(uTint*vT,a*vA); }',
});
onResize(() => { smokeMat.uniforms.uScale.value = view.h * quality.pr * 0.5; });
onPreset((p) => smokeMat.uniforms.uTint.value.setScalar(p.tint));
const smoke = new THREE.Points(pGeo, smokeMat); smoke.frustumCulled = false; scene.add(smoke);
let pCursor = 0;
function puff(x, y, z, vx, vy, vz, size, life, tone, grow, alpha, rise, drag) {
  const i = pCursor; pCursor = (pCursor + 1) % NP;
  pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z; pVel[i * 3] = vx; pVel[i * 3 + 1] = vy; pVel[i * 3 + 2] = vz;
  pLife[i] = pMax[i] = life; pSize[i] = size; pTone[i] = tone; pGrow[i] = grow; pA0[i] = alpha; pRise[i] = rise; pDrag[i] = drag;
  pRot[i] = rnd() * 6.28; pRotV[i] = rr(-1.2, 1.2);
}
// asap/api umum untuk efek khusus (ledakan di sinematik)
export const spawnPuff = (x, y, z, vx, vy, vz, size, life, tone, grow, alpha, rise, drag) => puff(x, y, z, vx, vy, vz, size, life, tone, grow, alpha, rise, drag);
export function spawnSmoke(p, vx, vz) { // asap ban (putih tebal)
  puff(p.x + rr(-0.15, 0.15), p.y + 0.15, p.z + rr(-0.15, 0.15), vx * 0.15 + rr(-1, 1), rr(0.5, 1.4), vz * 0.15 + rr(-1, 1), rr(0.9, 1.4), rr(1.1, 1.9), 0.95, 2.2, 0.42, 0.5, 1.3);
}
export function spawnExhaust(p, bx, bz, vx, vz, power) { // asap knalpot (abu tipis, ikut terseret angin mobil)
  puff(p.x, p.y, p.z, bx * (1.4 + power * 2.2) + vx * 0.35 + rr(-0.25, 0.25), rr(0.15, 0.5) + power * 0.35, bz * (1.4 + power * 2.2) + vz * 0.35 + rr(-0.25, 0.25),
    rr(0.22, 0.34) * (1 + power * 0.7), rr(0.7, 1.2) + power * 0.7, lerp(0.55, 0.32, power), 1.5 + power * 1.6, 0.34 + power * 0.22, 0.55 + power * 0.25, 1.9);
}
const SK = 600, skidMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.3, 0.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 }), SK);
skidMesh.count = 0; skidMesh.frustumCulled = false; scene.add(skidMesh);
let skI = 0, skN = 0; const skM = new THREE.Matrix4(), skQ = new THREE.Quaternion(), skP = new THREE.Vector3(), skS = new THREE.Vector3(1, 1, 1);
export function addSkid(p, dx, dz) {
  skQ.setFromAxisAngle(Y, Math.atan2(dx, dz)); skP.set(p.x, Math.max(p.y, 0) + 0.06, p.z);
  skidMesh.setMatrixAt(skI, skM.compose(skP, skQ, skS)); skI = (skI + 1) % SK; skN = Math.min(skN + 1, SK); skidMesh.count = skN; skidMesh.instanceMatrix.needsUpdate = true;
}

export function updateParticles(dt) {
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
}

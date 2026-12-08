import { view } from '../core/viewport.js';
import * as THREE from 'three';
import { scene, quality, onResize } from '../core/renderer.js';
import { rr } from '../core/util.js';
import { radialTex } from '../world/textures.js';

// Api knalpot: partikel aditif berumur pendek. Warna oranye -> merah saat memudar; kind 1 = inti kebiruan (Hyper Blaster).
const NF = 260;
const pos = new Float32Array(NF * 3), vel = new Float32Array(NF * 3), size = new Float32Array(NF), kArr = new Float32Array(NF), kind = new Float32Array(NF);
const life = new Float32Array(NF), maxLife = new Float32Array(NF), s0 = new Float32Array(NF);
const geo = new THREE.BufferGeometry();
const dyn = (a, n) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
geo.setAttribute('position', dyn(pos, 3)); geo.setAttribute('aSize', dyn(size, 1)); geo.setAttribute('aK', dyn(kArr, 1)); geo.setAttribute('aKind', dyn(kind, 1));
const mat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uMap: { value: radialTex }, uScale: { value: view.h * quality.pr * 0.5 } },
  vertexShader: 'attribute float aSize; attribute float aK; attribute float aKind; varying float vK; varying float vKind; uniform float uScale; void main(){ vK=aK; vKind=aKind; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=aSize*uScale/max(-mv.z,0.1); gl_Position=projectionMatrix*mv; }',
  fragmentShader: 'uniform sampler2D uMap; varying float vK; varying float vKind; void main(){ float a=texture2D(uMap,gl_PointCoord).a; vec3 hot=vec3(1.0,0.95,0.7), mid=vec3(1.0,0.45,0.08), cool=vec3(0.9,0.12,0.02); vec3 c = vK>0.6 ? mix(mid,hot,(vK-0.6)/0.4) : mix(cool,mid,vK/0.6); c = mix(c, vec3(0.35,0.6,1.0), vKind*0.75*smoothstep(0.55,1.0,vK)); gl_FragColor=vec4(c*2.6, a*vK); }',
});
onResize(() => { mat.uniforms.uScale.value = view.h * quality.pr * 0.5; });
const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
let cur = 0;

// p: titik ujung knalpot (dunia), (bx,bz): arah belakang mobil, (vx,vz): kecepatan mobil, power 0..1
export function spawnFlame(p, bx, bz, vx, vz, power, k = 0) {
  const i = cur; cur = (cur + 1) % NF;
  pos[i * 3] = p.x + bx * 0.05; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z + bz * 0.05;
  const sp = rr(4, 8) * (0.6 + power);
  vel[i * 3] = bx * sp + vx * 0.7 + rr(-0.6, 0.6); vel[i * 3 + 1] = rr(-0.2, 0.5); vel[i * 3 + 2] = bz * sp + vz * 0.7 + rr(-0.6, 0.6);
  life[i] = maxLife[i] = rr(0.09, 0.2) * (0.7 + power * 0.8); s0[i] = rr(0.28, 0.5) * (0.7 + power * 0.8); kind[i] = k;
}

export function updateFlames(dt) {
  for (let i = 0; i < NF; i++) {
    if (life[i] > 0) {
      life[i] -= dt; const k = Math.max(life[i], 0) / maxLife[i];
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const d = Math.max(0, 1 - 4 * dt); vel[i * 3] *= d; vel[i * 3 + 2] *= d;
      kArr[i] = k; size[i] = s0[i] * (0.45 + 0.55 * k);
    } else { kArr[i] = 0; size[i] = 0; }
  }
  const a = geo.attributes; a.position.needsUpdate = a.aSize.needsUpdate = a.aK.needsUpdate = a.aKind.needsUpdate = true;
}

import * as THREE from 'three';
import { scene } from '../core/renderer.js';
import { rnd, rr, lerp, clamp, Y } from '../core/util.js';
import { staticBox } from './physics.js';
import { asphaltTex, concreteTex, grassTex, radialTex, facade, PALS, roofMat } from './textures.js';
import { E, P, RW, SLAB } from './layout.js';
import { onPreset } from './sky.js';
import { buildPlace } from './places.js';

export const worldGroup = new THREE.Group(); scene.add(worldGroup);
export const blocksInfo = [];   // untuk minimap
const lampPos = [], treePos = [];
const lamps = { bulbMat: null, poolMat: null };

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

// blok khusus: Toko Part dan Bengkel berseberangan di jalan dekat titik spawn
const SPECIAL = { '1,0': 'shop', '1,1': 'garage' };
for (let bx = -3; bx <= 3; bx++) for (let bz = -3; bz <= 3; bz++) {
  const special = SPECIAL[`${bx},${bz}`];
  const cx = bx * P, cz = bz * P, plaza = bx === 0 && bz === 0, parkRoll = !plaza && rnd() < 0.15, park = parkRoll && !special;
  const slab = new THREE.Mesh(slabGeo, park ? parkMat : slabMat);
  slab.position.set(cx, SLAB / 2, cz); slab.receiveShadow = true; worldGroup.add(slab);
  staticBox(cx, SLAB / 2, cz, 21, SLAB / 2, 21);
  const info = { cx, cz, type: special || (plaza ? 'plaza' : park ? 'park' : 'city'), lots: [] };
  if (special) info.lots.push(buildPlace(worldGroup, special, cx, cz));
  else if (!plaza && !park) {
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

onPreset((p) => { lamps.bulbMat.emissiveIntensity = p.lamp * 3; lamps.poolMat.opacity = Math.min(0.55, p.lamp * 0.28); });

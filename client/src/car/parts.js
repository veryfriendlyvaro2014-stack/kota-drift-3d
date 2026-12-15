import * as THREE from 'three';
import { SLOTS } from '../../../shared/shop.js';
import { CAR_BY_ID } from '../../../shared/cars.js';
import { scaleTips } from './carModel.js';

// Model visual suku cadang. Koordinat lokal grup mobil: depan = -X, belakang = +X, atas = +Y.
// Bumper/spoiler/skirt berwarna cat mobil (paint) supaya ikut warna pilihan pemain.

const carbon = new THREE.MeshPhysicalMaterial({ color: 0x15171b, roughness: 0.38, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08 });
const black = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.55, metalness: 0.3 });
const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.15, metalness: 1 });
const burnt = new THREE.MeshStandardMaterial({ color: 0x59606b, roughness: 0.32, metalness: 1 });
const titan = new THREE.MeshStandardMaterial({ color: 0x7f8ea3, roughness: 0.28, metalness: 1 });
const olive = new THREE.MeshStandardMaterial({ color: 0x4b5320, roughness: 0.55, metalness: 0.7 });
const hot = new THREE.MeshStandardMaterial({ color: 0x331100, emissive: 0xff5a14, emissiveIntensity: 2.2 });
const glow = new THREE.MeshStandardMaterial({ color: 0x110505, emissive: 0xff1a1a, emissiveIntensity: 2 });
const lampW = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d4, emissiveIntensity: 1.6 });

const box = (w, h, d, mat, x, y, z, rz = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); if (rz) m.rotation.z = rz; m.castShadow = true; return m;
};
const pipe = (r, len, mat, x, y, z) => {   // silinder sejajar sumbu X
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 16).rotateZ(Math.PI / 2), mat); m.position.set(x, y, z); m.castShadow = true; return m;
};
const both = (fn) => [-1, 1].flatMap((s) => fn(s));

// titik keluar knalpot di sistem koordinat chassis (y sudah termasuk offset model 0.15): [x, y, z]
export const EXHAUST_POINTS = {
  'ex-stock': [[2.2, -0.05, -0.5], [2.2, -0.05, 0.5]],
  'ex-sport': [[2.32, -0.05, -0.5], [2.32, -0.05, 0.5]],
  'ex-dual': [[2.3, -0.05, -0.64], [2.3, -0.05, -0.38], [2.3, -0.05, 0.38], [2.3, -0.05, 0.64]],
  'ex-racing': [[2.58, -0.03, -0.52], [2.58, -0.03, 0.52]],
  'ex-titan': [[2.64, -0.02, -0.5], [2.64, -0.02, 0.5]],
  'ex-hyper': [[2.74, 0.0, -0.45], [2.74, 0.0, 0.45]],
  'ex-tank': [[3.02, 0.03, -0.5], [3.02, 0.03, 0.5]],
};
export const exhaustPoints = (id) => EXHAUST_POINTS[id] || EXHAUST_POINTS['ex-stock'];

// id part -> daftar mesh (paint = material cat mobil)
const BUILDERS = {
  /* ---- knalpot ---- */
  'ex-sport': () => both((s) => [pipe(0.095, 0.3, chrome, 2.2, -0.2, s * 0.5), pipe(0.065, 0.06, black, 2.36, -0.2, s * 0.5)]),
  'ex-dual': () => both((s) => [pipe(0.07, 0.26, chrome, 2.18, -0.2, s * 0.38), pipe(0.07, 0.26, chrome, 2.18, -0.2, s * 0.64)]),
  'ex-racing': () => both((s) => [pipe(0.125, 0.55, burnt, 2.3, -0.18, s * 0.52), pipe(0.09, 0.06, black, 2.58, -0.18, s * 0.52), pipe(0.13, 0.05, titan, 2.12, -0.18, s * 0.52)]),
  'ex-titan': () => both((s) => [pipe(0.14, 0.62, titan, 2.32, -0.17, s * 0.5), pipe(0.15, 0.05, burnt, 2.58, -0.17, s * 0.5), pipe(0.1, 0.05, hot, 2.62, -0.17, s * 0.5)]),
  'ex-hyper': () => both((s) => [pipe(0.17, 0.72, burnt, 2.38, -0.15, s * 0.45), pipe(0.19, 0.06, titan, 2.66, -0.15, s * 0.45), pipe(0.12, 0.05, hot, 2.71, -0.15, s * 0.45), box(0.5, 0.06, 0.18, carbon, 2.25, -0.3, s * 0.45)]),
  // laras meriam raksasa hijau zaitun dengan flens, moncong, dan bara menyala di dalamnya
  'ex-tank': () => both((s) => [
    pipe(0.2, 1.05, olive, 2.5, -0.12, s * 0.5), pipe(0.25, 0.14, burnt, 2.05, -0.12, s * 0.5), pipe(0.25, 0.12, burnt, 2.55, -0.12, s * 0.5),
    pipe(0.26, 0.1, burnt, 2.98, -0.12, s * 0.5), pipe(0.15, 0.07, hot, 3.04, -0.12, s * 0.5), box(0.7, 0.07, 0.34, black, 2.2, -0.31, s * 0.5),
  ]),
  /* ---- bumper depan ---- */
  'fr-sport': (paint) => [
    box(0.28, 0.2, 1.92, paint, -2.12, -0.17, 0), box(0.46, 0.04, 1.96, black, -2.16, -0.3, 0),
    ...both((s) => [box(0.06, 0.12, 0.5, black, -2.27, -0.15, s * 0.55), box(0.04, 0.06, 0.14, lampW, -2.28, -0.11, s * 0.82)]),
  ],
  'fr-split': (paint) => [
    box(0.2, 0.16, 1.92, paint, -2.1, -0.15, 0), box(0.9, 0.035, 2.14, carbon, -2.3, -0.315, 0),
    ...both((s) => [box(0.5, 0.18, 0.03, carbon, -2.2, -0.22, s * 1.05), box(0.06, 0.1, 0.45, black, -2.21, -0.14, s * 0.55)]),
  ],
  'fr-carbon': () => [
    box(0.3, 0.22, 1.96, carbon, -2.12, -0.16, 0), box(0.06, 0.14, 0.95, black, -2.28, -0.14, 0), box(0.7, 0.03, 2.04, carbon, -2.25, -0.32, 0),
    ...both((s) => [box(0.34, 0.03, 0.22, carbon, -2.2, -0.06, s * 0.98, s * 0.25), box(0.05, 0.08, 0.3, black, -2.27, -0.18, s * 0.6)]),
  ],
  /* ---- bumper belakang ---- */
  'rr-sport': (paint) => [
    box(0.28, 0.2, 1.92, paint, 2.1, -0.17, 0), box(0.4, 0.06, 1.84, black, 2.14, -0.3, 0),
    ...both((s) => [box(0.03, 0.05, 0.3, glow, 2.26, -0.1, s * 0.7)]),
  ],
  'rr-diff': () => [
    box(0.6, 0.04, 1.74, carbon, 2.2, -0.27, 0, -0.22), box(0.3, 0.2, 1.92, carbon, 2.1, -0.16, 0), box(0.03, 0.04, 0.55, glow, 2.26, -0.12, 0),
    ...[-0.66, -0.33, 0, 0.33, 0.66].map((z) => box(0.55, 0.13, 0.03, carbon, 2.22, -0.25, z)),
  ],
  /* ---- spoiler (menggantikan sayap bawaan) ---- */
  'sp-lip': (paint) => [box(0.22, 0.06, 1.72, paint, 1.95, 0.38, 0, -0.2)],
  'sp-gt': (paint) => [
    ...both((s) => [box(0.08, 0.42, 0.08, black, 1.85, 0.56, s * 0.6), box(0.58, 0.2, 0.04, paint, 1.95, 0.8, s * 0.99)]),
    box(0.56, 0.05, 1.96, paint, 1.95, 0.79, 0, -0.08),
  ],
  'sp-ultra': (paint) => [
    ...both((s) => [box(0.1, 0.66, 0.09, carbon, 1.8, 0.62, s * 0.55), box(0.95, 0.36, 0.04, paint, 1.85, 1.02, s * 1.06)]),
    box(0.72, 0.045, 2.1, carbon, 1.9, 1.0, 0, -0.1), box(0.36, 0.035, 2.1, carbon, 1.62, 1.07, 0, -0.35),
  ],
  /* ---- side skirt ---- */
  'sk-sport': (paint) => both((s) => [box(2.3, 0.14, 0.07, paint, 0.1, -0.22, s * 1.0)]),
  'sk-carbon': () => both((s) => [box(2.4, 0.12, 0.09, carbon, 0.1, -0.22, s * 1.01), box(2.2, 0.03, 0.14, carbon, 0.1, -0.29, s * 1.04)]),
  /* ---- kap mesin ---- */
  'hd-scoop': (paint) => [box(0.5, 0.12, 0.52, paint, -1.05, 0.31, 0), box(0.04, 0.08, 0.4, black, -1.31, 0.32, 0)],
  'hd-vent': () => both((s) => [
    box(0.8, 0.025, 0.5, carbon, -1.2, 0.27, s * 0.36),
    ...[0, 1, 2, 3].map((i) => box(0.04, 0.03, 0.4, black, -1.4 + i * 0.16, 0.285, s * 0.36)),
  ]),
};

const group = new WeakMap();   // car -> THREE.Group part yang terpasang

// Pasang loadout ({slot: idPart|null}) ke mobil. Mesh part lama dibuang, part bawaan yang tergantikan disembunyikan.
export function setCarParts(car, loadout) {
  if (CAR_BY_ID[car.carId]?.cleanParts) loadout = {};   // mobil bertampilan bersih (Ferrari F40): part hanya mengubah performa, tidak ada perubahan visual
  const old = group.get(car);
  if (old) { car.body.remove(old); old.traverse((m) => { if (m.isMesh) m.geometry.dispose(); }); }   // material dibagi: tidak di-dispose
  const g = new THREE.Group(); g.name = 'parts';
  const d = car.dims || { sx: 1, sz: 1 }; g.scale.set(d.sx, 1, d.sz);   // part digambar untuk badan standar; model lain: diregangkan mengikuti panjang/lebar
  for (const slot of SLOTS) {
    const fn = BUILDERS[loadout[slot.id]];
    if (fn) for (const m of fn(car.paint)) g.add(m);
  }
  car.body.add(g); group.set(car, g);
  const r = car.refs;
  if (r) {
    const ex = loadout.exhaust && loadout.exhaust !== 'ex-stock';
    r.stockTips.forEach((m) => { m.visible = !ex; });
    r.stockFront.visible = !loadout.front;
    r.stockRear.visible = !loadout.rear;
    const sp = !!loadout.spoiler;
    r.stockWing.forEach((m) => { m.visible = !sp; });
  }
  car.tips = scaleTips(exhaustPoints(loadout.exhaust), d);
}

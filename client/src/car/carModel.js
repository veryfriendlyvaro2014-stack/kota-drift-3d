import * as THREE from 'three';
import { scene } from '../core/renderer.js';
import { onPreset, timeOfDay } from '../world/sky.js';

export const DEFAULT_COLOR = 0xc4101a;

function buildCar(color) {
  const g = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x080c10, metalness: 0.9, roughness: 0.05, clearcoat: 1 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.55, metalness: 0.3 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.18, metalness: 1 });
  const hl = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d4, emissiveIntensity: 2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1a1a, emissiveIntensity: 1 });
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
  const refs = { stockTips: [], stockWing: [] };   // mesh bawaan yang disembunyikan bila diganti part toko
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.1, 0.1, 0.38), hl, -2.12, 0.1, s * 0.62);
    add(new THREE.BoxGeometry(0.08, 0.13, 0.5), tailMat, 2.12, 0.17, s * 0.58);
    add(new THREE.BoxGeometry(0.16, 0.1, 0.2), paint, -0.75, 0.42, s * 0.98);
    add(new THREE.BoxGeometry(2.4, 0.08, 0.05), black, 0.0, -0.3, s * 0.97);
    refs.stockWing.push(add(new THREE.BoxGeometry(0.08, 0.34, 0.07), black, 1.95, 0.55, s * 0.55));
    refs.stockTips.push(add(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 10).rotateZ(Math.PI / 2), chrome, 2.12, -0.2, s * 0.5));
  }
  add(new THREE.BoxGeometry(0.06, 0.12, 0.8), black, -2.13, -0.03, 0);
  refs.stockFront = add(new THREE.BoxGeometry(0.45, 0.04, 1.9), black, -2.0, -0.31, 0);
  refs.stockRear = add(new THREE.BoxGeometry(0.5, 0.05, 1.7), black, 1.9, -0.31, 0);
  refs.stockWing.push(add(new THREE.BoxGeometry(0.55, 0.05, 1.9), black, 2.0, 0.76, 0));
  add(new THREE.BoxGeometry(2.0, 0.006, 0.2), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.3 }), -1.1, 0.305, 0);
  g.position.y = 0.15;
  return { group: g, tailMat, paint, refs };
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

// semua mobil (lokal & remote) terdaftar di sini supaya lampu ikut preset waktu
const cars = [];
const tailBaseFor = (p) => 0.5 + p.lamp * 0.4;
onPreset((p) => {
  for (const c of cars) { c.tailBase = tailBaseFor(p); for (const l of c.headLights) l.intensity = 2200 * p.head; }
});

// headlights=false untuk mobil remote: tiap SpotLight menambah biaya shader di semua material
export function createCarVisual(color = DEFAULT_COLOR, { headlights = true } = {}) {
  const { group, tailMat, paint, refs } = buildCar(color);
  const mesh = new THREE.Group(); mesh.add(group); scene.add(mesh);
  const wheels = [0, 1, 2, 3].map(() => { const w = buildWheel(); scene.add(w); return w; });
  const headLights = [];
  if (headlights) for (const s of [-1, 1]) {
    const sp = new THREE.SpotLight(0xfff0d0, 2200 * timeOfDay.preset.head, 140, 0.5, 0.6, 2); sp.position.set(-2.1, 0.25, s * 0.62);
    const tg = new THREE.Object3D(); tg.position.set(-30, -0.4, s * 0.5); mesh.add(tg); sp.target = tg; mesh.add(sp); headLights.push(sp);
  }
  const car = { mesh, body: group, refs, tips: [[2.2, -0.05, -0.5], [2.2, -0.05, 0.5]], wheels, tailMat, paint, headLights, tailBase: tailBaseFor(timeOfDay.preset) };
  cars.push(car);
  return car;
}

export function disposeCarVisual(car) {
  const i = cars.indexOf(car); if (i >= 0) cars.splice(i, 1);
  for (const o of [car.mesh, ...car.wheels]) {
    scene.remove(o);
    o.traverse((m) => {
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
    });
  }
}

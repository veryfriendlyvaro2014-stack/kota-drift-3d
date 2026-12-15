import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CAR_BY_ID, DEFAULT_CAR } from '../../../shared/cars.js';
import { logWarn } from '../core/errorlog.js';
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

const PROC_DIMS = { sx: 1, sz: 1, halfLen: 2.1, halfW: 0.95, roof: 0.93 };
const WHEEL_REST = [[-1.35, -0.2, 0.92], [-1.35, -0.2, -0.92], [1.35, -0.2, 0.92], [1.35, -0.2, -0.92]];   // pusat roda fisika (lokal chassis), urutan = indeks roda vehicle
export const GROUND_Y = -0.58;                                                                          // aspal di sistem lokal chassis (pusat roda diam -0.2, jari-jari 0.38)

/* ====================== model 3D (glb) ====================== */
// File ada di client/public/models; sumber & lisensi di CREDITS.txt. Semua model menghadap +Z; di game depan = -X.
// len = panjang mobil di game (m). Peran material dikenali dari nama material pada file.
const MODELS = {
  coupe: { file: 'coupe.glb', len: 4.3, paint: ['White'], glass: ['Windows'], lamp: ['Headlights'], tail: ['TailLights'], tire: ['Black'] },
  muscle: { file: 'muscle.glb', len: 4.8, paint: ['Body'], glass: ['Windows.002'], lamp: ['Headlights', 'Long Headlights', 'Sidelights'], tail: ['Tailights.002', 'Brakelights'], tire: ['Tire 0', 'Tire 1'], rim: ['Middle'] },
  // mobil polisi (bukan mobil pemain; dipakai sistem polisi): livery hitam-putih tetap, lampu sirene berkedip biru/merah
  police: { file: 'police.glb', len: 4.5, fixed: { White: 0xf1f1f1, Black: 0x0c0d11 }, glass: ['Windows'], lamp: ['Headlights'], tail: ['TailLights'], tire: ['Black'], siren: { BlueLights: 'blue', WhiteLights: 'red' } },
  // Ferrari F40 (PuKkBuMXDD, CC BY 3.0): hadiah misi Nenek & Kucing
  f40: { file: 'f40.glb', len: 4.45, paint: ['bodywork'], glass: ['glass'], lamp: ['front_lights', 'extra_lights'], tail: ['back_lights', 'back_lights_2'], tire: ['kidney'], rim: ['wheels'] },
  gtr: { file: 'gtr.glb', len: 4.6, paint: ['chasis', 'chasis_NONE'], glass: ['glass'], lamp: ['light'], tail: ['redlight'], tire: ['tire'], rim: ['rim'] },
};
const WHEEL_NAME = /wheel|circle/i;
const cache = new Map();   // id model -> Promise<gltf>
function loadModel(id) {
  if (!cache.has(id)) {
    const p = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${MODELS[id].file}`);
    p.catch(() => cache.delete(id));   // gagal (jaringan): boleh dicoba lagi nanti
    cache.set(id, p);
  }
  return cache.get(id);
}
// unduh semua model di latar belakang saat game dimuat, supaya ganti mobil di lobi langsung tampil
export const preloadCarModels = () => Promise.allSettled(Object.keys(MODELS).map(loadModel));

// sirene polisi: biru/merah bergantian (t dalam detik)
export function updateSiren(car, t) {
  if (!car.siren) return;
  const ph = Math.floor(t * 5) % 2;
  car.siren[0].emissiveIntensity = ph ? 0.15 : 5; car.siren[1].emissiveIntensity = ph ? 5 : 0.15;
}

const quadKey = (front, left) => (front ? 0 : 2) + (left ? 0 : 1);   // sama dengan urutan roda vehicle: depan-kiri(+z), depan-kanan, belakang-kiri, belakang-kanan

function makeMaterials(cfg, color) {
  const has = (list, name) => list && list.includes(name);
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.03 });
  const tail = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1a1a, emissiveIntensity: 1 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d4, emissiveIntensity: 1.6 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x06090d, metalness: 0.9, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.85, metalness: 0 });
  const rim = new THREE.MeshStandardMaterial({ color: 0xcfd4dc, roughness: 0.2, metalness: 1 });
  const other = new Map(), fixed = {}, siren = [];
  for (const [name, hex] of Object.entries(cfg.fixed || {})) fixed[name] = new THREE.MeshPhysicalMaterial({ color: hex, metalness: 0.45, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04 });
  const sirenMats = {};
  for (const [name, kind] of Object.entries(cfg.siren || {})) {
    sirenMats[name] = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: kind === 'blue' ? 0x2a5cff : 0xff2020, emissiveIntensity: 0.2 });
    siren.push(sirenMats[name]);
  }
  const pick = (m, wheel = false) => {
    if (sirenMats[m.name]) return sirenMats[m.name];
    if (has(cfg.tire, m.name) && (wheel || !cfg.fixed)) return tire;   // 'Black' = ban di roda, tetapi = cat di badan polisi
    if (fixed[m.name]) return fixed[m.name];
    if (has(cfg.paint, m.name)) return paint;
    if (has(cfg.tail, m.name)) return tail;
    if (has(cfg.lamp, m.name)) return lamp;
    if (has(cfg.glass, m.name)) return glass;
    if (has(cfg.tire, m.name)) return tire;
    if (has(cfg.rim, m.name)) return rim;
    if (!other.has(m)) other.set(m, new THREE.MeshStandardMaterial({ color: m.color, roughness: 0.45, metalness: 0.45 }));   // trim, interior, dll
    return other.get(m);
  };
  return { paint, tail, pick, siren };
}

// Bangun visual dari model: skala + putar (depan -> -X), pisahkan 4 roda, taruh roda di aspal. null bila model tak sesuai.
function buildModelVisual(id, gltf, color) {
  const cfg = MODELS[id];
  gltf.scene.updateMatrixWorld(true);
  const meshes = []; gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  if (!meshes.length) return null;
  const raw = new THREE.Box3().setFromObject(gltf.scene), s = cfg.len / (raw.max.z - raw.min.z);
  const M = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
  const mats = makeMaterials(cfg, color);
  const baked = meshes.map((o) => ({ o, g: o.geometry.clone().applyMatrix4(o.matrixWorld).applyMatrix4(M), wheel: WHEEL_NAME.test(o.name) }));
  const all = new THREE.Box3(); for (const b of baked) { b.g.computeBoundingBox(); all.union(b.g.boundingBox); }
  const c = all.getCenter(new THREE.Vector3());

  // roda: pecah tiap mesh roda menjadi 4 kuadran (ada model yang menyatukan 2 roda dalam satu mesh)
  const quads = [0, 1, 2, 3].map(() => new Map());   // tiap kuadran: material asli -> posisi segitiga
  const body = [];
  for (const { o, g, wheel } of baked) {
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!wheel) { body.push({ g, mat }); continue; }
    const ng = g.index ? g.toNonIndexed() : g, pos = ng.attributes.position.array;
    for (let i = 0; i < pos.length; i += 9) {
      const cx = (pos[i] + pos[i + 3] + pos[i + 6]) / 3, cz = (pos[i + 2] + pos[i + 5] + pos[i + 8]) / 3;
      const k = quadKey(cx < c.x, cz > c.z), m = quads[k];
      if (!m.has(mat)) m.set(mat, []);
      m.get(mat).push(...pos.slice(i, i + 9));
    }
  }
  if (quads.some((q) => q.size === 0)) return null;

  const wheels = [], centers = [], radii = [];
  for (const q of quads) {
    const bb = new THREE.Box3(), parts = [];
    for (const [mat, arr] of q) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.computeVertexNormals();
      g.computeBoundingBox(); bb.union(g.boundingBox); parts.push({ g, mat });
    }
    const ctr = bb.getCenter(new THREE.Vector3());
    const w = new THREE.Group();
    for (const { g, mat } of parts) {
      g.translate(-ctr.x, -ctr.y, -ctr.z);
      const m = new THREE.Mesh(g, mats.pick(mat, true)); m.castShadow = true; w.add(m);
    }
    wheels.push(w); centers.push(ctr); radii.push((bb.max.y - bb.min.y) / 2);
  }
  const R = radii.reduce((a, b) => a + b, 0) / 4;
  const midX = centers.reduce((a, v) => a + v.x, 0) / 4, midZ = centers.reduce((a, v) => a + v.z, 0) / 4;
  const dy = GROUND_Y - Math.min(...centers.map((v, i) => v.y - radii[i]));   // roda paling bawah tepat di aspal
  const off = new THREE.Vector3(-midX, dy, -midZ);

  const root = new THREE.Group();
  for (const { g, mat } of body) {
    const m = new THREE.Mesh(g, mats.pick(mat)); m.castShadow = true; root.add(m);
  }
  root.position.set(off.x, off.y - 0.15, off.z);   // grup mobil sendiri sudah dinaikkan 0.15
  const group = new THREE.Group(); group.position.y = 0.15; group.add(root);

  const wheelOff = centers.map((v, i) => new THREE.Vector3(v.x + off.x - WHEEL_REST[i][0], v.y + off.y - WHEEL_REST[i][1], v.z + off.z - WHEEL_REST[i][2]));
  const halfLen = (all.max.x - all.min.x) / 2, halfW = (all.max.z - all.min.z) / 2;
  const refs = { stockTips: [], stockWing: [], stockFront: { visible: true }, stockRear: { visible: true } };
  return { group, wheels, wheelOff, wheelR: R, refs, paint: mats.paint, tailMat: mats.tail, siren: mats.siren, dims: { sx: halfLen / 2.1, sz: halfW / 0.95, halfLen, halfW, roof: all.max.y + off.y - 0.15 }, halfW };
}

function disposeObj(o) {
  o.traverse((m) => {
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
  });
}

// ganti isi visual mobil (badan + 4 roda) tanpa mengganti objek `car`, sehingga semua referensi tetap valid
function swapVisual(car, v) {
  const shown = car.wheels.length ? car.wheels[0].visible : true;
  v.paint.color.copy(car.paint.color);   // warna pilihan pemain dipertahankan
  car.mesh.remove(car.body); disposeObj(car.body);
  for (const w of car.wheels) { scene.remove(w); disposeObj(w); }
  car.body = v.group; car.mesh.add(v.group);
  car.wheels = v.wheels; for (const w of v.wheels) { w.visible = shown; scene.add(w); }
  car.refs = v.refs; car.paint = v.paint; car.tailMat = v.tailMat; car.siren = v.siren || null;
  car.skinGroup = null; car.skinMats = null;   // grup skin lama ikut terbuang bersama badan lama; dipasang ulang oleh syncSkin setelah carId diperbarui
  car.wheelOff = v.wheelOff; car.wheelR = v.wheelR; car.dims = v.dims;
  car.tips = scaleTips(STOCK_TIPS, v.dims);
  const hw = (v.halfW ?? 0.95) / 0.95;
  car.headLights.forEach((sp, i) => { const sg = i ? 1 : -1; sp.position.set(-v.dims.halfLen, 0.25, sg * 0.62 * hw); });
}

/* ---------------- skin (kosmetik untuk semua mobil) ---------------- */
// Skin Polisi: cat hitam + strip putih di kedua sisi + lampu sirene biru/merah di atap, menyesuaikan ukuran tiap model (dims).
const SKIN_PAINT = 0x0b0e14;
function buildSkinGroup(d) {
  const g = new THREE.Group(), mats = [];
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.35, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.5, metalness: 0.4 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x0a0f2a, emissive: 0x2a5cff, emissiveIntensity: 0.3 });
  const red = new THREE.MeshStandardMaterial({ color: 0x2a0a0a, emissive: 0xff2020, emissiveIntensity: 0.3 });
  mats.push(blue, red);
  const y = Math.max(0.2, d.roof * 0.42), hl = d.halfLen * 0.9, hw = d.halfW;
  for (const s of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(hl * 1.5, 0.3, 0.03), white); stripe.position.set(d.halfLen * 0.05, y, s * (hw + 0.012)); g.add(stripe);
    const low = new THREE.Mesh(new THREE.BoxGeometry(hl * 1.5, 0.08, 0.03), white); low.position.set(d.halfLen * 0.05, y - 0.26, s * (hw + 0.012)); g.add(low);
  }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, Math.max(0.6, hw * 1.0)), dark); bar.position.set(d.halfLen * 0.08, d.roof + 0.06, 0); g.add(bar);
  const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, Math.max(0.26, hw * 0.42)), blue); l1.position.set(d.halfLen * 0.08, d.roof + 0.14, -Math.max(0.15, hw * 0.24)); g.add(l1);
  const l2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, Math.max(0.26, hw * 0.42)), red); l2.position.set(d.halfLen * 0.08, d.roof + 0.14, Math.max(0.15, hw * 0.24)); g.add(l2);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { g, mats };
}
// id = 'police' | null (skin yang DIINGINKAN). Skin tidak tampil di mobil yang tidak bisa berskin (Ferrari F40): tetap diingat dan kembali di mobil lain.
// Cat pilihan pemain disimpan di car.userColor dan kembali saat skin dilepas.
export function setSkin(car, id) { car.skinWanted = id || null; syncSkin(car); }
function syncSkin(car) {
  const id = car.skinWanted && !CAR_BY_ID[car.carId]?.noSkin ? car.skinWanted : null;
  if (car.skinGroup) { car.body.remove(car.skinGroup); disposeObj(car.skinGroup); car.skinGroup = null; car.skinMats = null; }
  car.skinId = id;
  if (id === 'police') {
    if (car.userColor == null) car.userColor = car.paint.color.getHex();
    car.paint.color.setHex(SKIN_PAINT);
    const { g, mats } = buildSkinGroup(car.dims || PROC_DIMS);
    car.skinGroup = g; car.skinMats = mats; car.body.add(g);
  } else if (car.userColor != null) { car.paint.color.setHex(car.userColor); car.userColor = null; }
}
// warna pilihan pemain: bila sedang berskin, disimpan dulu dan baru terlihat setelah skin dilepas
export function setUserColor(car, hex) { if (car.skinId) car.userColor = hex; else car.paint.color.setHex(hex); }
export function updateSkin(car, t) {
  if (!car.skinMats) return;
  const ph = Math.floor(t * 5) % 2;
  car.skinMats[0].emissiveIntensity = ph ? 0.2 : 5; car.skinMats[1].emissiveIntensity = ph ? 5 : 0.2;
}

const STOCK_TIPS = [[2.2, -0.05, -0.5], [2.2, -0.05, 0.5]];
export const scaleTips = (tips, d) => tips.map(([x, y, z]) => [x * d.sx, y, z * d.sz]);

// Pasang mobil (id dari shared/cars.js) ke visual. Mengembalikan true bila visual berubah (caller perlu memasang ulang part).
export async function applyCarModel(car, carId, modelKey = null) {
  const def = modelKey ? null : CAR_BY_ID[carId], id = modelKey || def?.model;
  const tok = (car.tok = (car.tok || 0) + 1);
  if (car.carId === (modelKey || (def ? def.id : DEFAULT_CAR)) && car.built) return false;
  let v = null;
  if (id && MODELS[id]) {
    let gltf; try { gltf = await loadModel(id); } catch (e) { logWarn('car', 'model gagal dimuat', { data: { id, err: String(e?.message || e) } }); return false; }
    if (car.tok !== tok || car.disposed) return false;
    v = buildModelVisual(id, gltf, car.paint.color.getHex());
    if (!v) { logWarn('car', 'model tidak sesuai, pakai mobil awal', { data: { id } }); return false; }
  } else {
    const b = buildCar(car.paint.color.getHex());
    v = { group: b.group, wheels: [0, 1, 2, 3].map(buildWheel), wheelOff: null, wheelR: 0.38, refs: b.refs, paint: b.paint, tailMat: b.tailMat, dims: PROC_DIMS };
  }
  swapVisual(car, v);
  car.carId = modelKey || (def ? def.id : DEFAULT_CAR); car.built = true;
  syncSkin(car);   // skin mengikuti badan baru (atau dilepas bila mobil ini tidak bisa berskin)
  return true;
}

// headlights=false untuk mobil remote: tiap SpotLight menambah biaya shader di semua material
export function createCarVisual(color = DEFAULT_COLOR, { headlights = true, carId = DEFAULT_CAR, modelKey = null } = {}) {
  const { group, tailMat, paint, refs } = buildCar(color);
  const mesh = new THREE.Group(); mesh.add(group); scene.add(mesh);
  const wheels = [0, 1, 2, 3].map(() => { const w = buildWheel(); scene.add(w); return w; });
  const headLights = [];
  if (headlights) for (const s of [-1, 1]) {
    const sp = new THREE.SpotLight(0xfff0d0, 2200 * timeOfDay.preset.head, 140, 0.5, 0.6, 2); sp.position.set(-2.1, 0.25, s * 0.62);
    const tg = new THREE.Object3D(); tg.position.set(-30, -0.4, s * 0.5); mesh.add(tg); sp.target = tg; mesh.add(sp); headLights.push(sp);
  }
  const car = { mesh, body: group, refs, tips: STOCK_TIPS, wheels, tailMat, paint, headLights, tailBase: tailBaseFor(timeOfDay.preset), wheelOff: null, wheelR: 0.38, dims: PROC_DIMS, carId: DEFAULT_CAR, built: true, tok: 0, disposed: false };
  cars.push(car);
  if (modelKey) applyCarModel(car, carId, modelKey);
  else if (carId !== DEFAULT_CAR) applyCarModel(car, carId);
  return car;
}

export function disposeCarVisual(car) {
  car.disposed = true;
  const i = cars.indexOf(car); if (i >= 0) cars.splice(i, 1);
  for (const o of [car.mesh, ...car.wheels]) { scene.remove(o); disposeObj(o); }
}

// Laut di luar tembok, gerbang timur, jembatan (model "Elevated Road" oleh Jarlan Perez, CC BY 3.0, diulang modular),
// Pulau Polisi dengan Pos Polisi (garasi yang pintunya terbuka saat konvoi penangkapan masuk).
// Tidak memakai rnd()/rr(): tata kota tidak boleh bergeser (lihat komentar urutan impor di main.js).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { worldGroup } from './city.js';
import * as CANNON from 'cannon-es';
import { staticBox, world, GROUP } from './physics.js';
import { canvasTex, asphaltTex, facade } from './textures.js';
import { WALL, E, RW } from './layout.js';
import { BRIDGE, ISLAND, STATION } from '../../../shared/bridge.js';
import { onPreset } from './sky.js';
import { logWarn } from '../core/errorlog.js';

const emissive = [];
onPreset((p) => { for (const m of emissive) m.emissiveIntensity = (m.userData.base || 1) * (0.5 + p.lamp * 0.9); });
const Z = BRIDGE.Z;

/* ---------------- laut ---------------- */
let sea;
{
  const noise = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { const x = (i * 97) % w, y = (i * 61) % h, r = 4 + (i % 9) * 3; const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, i % 2 ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.22)'); g.addColorStop(1, 'rgba(128,128,128,0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }
  }, [260, 260], false);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  sea = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0b4d72, roughness: 0.1, metalness: 0.6, bumpMap: noise, bumpScale: 1.4 }));
  sea.position.y = BRIDGE.SEA_Y; sea.receiveShadow = true; worldGroup.add(sea);
  // tebing beton di tepi kota (tinggi 10 m ke permukaan laut)
  const L = WALL + 40, cliff = new THREE.Mesh(new THREE.BoxGeometry(L * 2, 10, L * 2), new THREE.MeshStandardMaterial({ color: 0x6a7077, roughness: 1 }));
  cliff.position.y = BRIDGE.SEA_Y / 2 - 0.06; worldGroup.add(cliff);
}

/* ---------------- gerbang di tembok timur ---------------- */
const concrete = new THREE.MeshStandardMaterial({ color: 0x8c949b, roughness: 0.9 });
const dark = new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.6, metalness: 0.5 });
{
  const gz0 = Z - BRIDGE.GATE_HALF, gz1 = Z + BRIDGE.GATE_HALF;
  for (const s of [-1, 1]) {
    const zc = s < 0 ? gz0 - 2 : gz1 + 2;
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(5, 13, 4), concrete); pylon.position.set(WALL, 6.5, zc); pylon.castShadow = pylon.receiveShadow = true; worldGroup.add(pylon);
    staticBox(WALL, 6.5, zc, 2.5, 6.5, 2, undefined, true);
  }
  const sign = (text, sub) => { const m = new THREE.MeshStandardMaterial({ map: canvasTex(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = '#2f6bff'; ctx.lineWidth = 8; ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.shadowColor = '#3a7bff'; ctx.shadowBlur = 24; ctx.fillStyle = '#e8f1ff'; ctx.font = '900 110px system-ui, Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, w / 2, h * 0.42);
    ctx.shadowBlur = 0; ctx.fillStyle = '#9ec1ff'; ctx.font = '600 40px system-ui, sans-serif'; ctx.fillText(sub, w / 2, h * 0.8);
  }), roughness: 0.5, emissive: new THREE.Color(0xffffff) }); m.emissiveMap = m.map; m.userData.base = 0.9; emissive.push(m); return m; };
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(4, 3.2, BRIDGE.GATE_HALF * 2 + 9), dark); lintel.position.set(WALL, 14.6, Z); lintel.castShadow = true; worldGroup.add(lintel);
  for (const dir of [-1, 1]) {   // papan di sisi dalam & luar
    const p = new THREE.Mesh(new THREE.PlaneGeometry(BRIDGE.GATE_HALF * 2 + 4, (BRIDGE.GATE_HALF * 2 + 4) / 4), sign('PULAU POLISI', 'Jembatan · Pos Polisi')); p.position.set(WALL + dir * 2.05, 14.6, Z); p.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2; worldGroup.add(p);
  }
  // jalan dari ujung jalan lingkar timur ke pangkal jembatan
  const road = new THREE.Mesh(new THREE.PlaneGeometry(WALL - E + 6, RW - 0.5).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  road.position.set((E - 5 + WALL + 1) / 2, 0.02, Z); road.receiveShadow = true; worldGroup.add(road);
}

/* ---------------- jembatan (modular) ---------------- */
const bridgeGroup = new THREE.Group(); worldGroup.add(bridgeGroup);
for (let i = 0; i < BRIDGE.TILES; i++) {
  const cx = BRIDGE.X0 + (i + 0.5) * BRIDGE.TILE;
  staticBox(cx, -0.6, Z, BRIDGE.TILE / 2, 0.6, BRIDGE.HALF_DECK);                                  // dek (permukaan y = 0)
  for (const s of [-1, 1]) staticBox(cx, 0.9, Z + s * (BRIDGE.HALF_DECK - 0.2), BRIDGE.TILE / 2, 0.9, 0.35);   // pagar (cegah jatuh ke laut)
}
new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/bridge.glb`).then((gltf) => {
  const mats = {
    mat23: new THREE.MeshStandardMaterial({ color: 0x24272c, roughness: 0.88 }),     // aspal
    mat22: new THREE.MeshStandardMaterial({ color: 0x80858b, roughness: 0.7 }),      // median/marka tengah
    mat15: new THREE.MeshStandardMaterial({ color: 0x969ea3, roughness: 0.9 }),      // beton: gelagar, pagar, tiang, lampu
  };
  gltf.scene.traverse((o) => { if (o.isMesh) { o.material = mats[o.material.name] || mats.mat15; o.castShadow = o.receiveShadow = true; } });
  for (let i = 0; i < BRIDGE.TILES; i++) {
    const t = gltf.scene.clone(true);
    t.scale.setScalar(BRIDGE.SCALE); t.position.set(BRIDGE.X0 + (i + 0.5) * BRIDGE.TILE, 0.4, Z);   // +0,4: permukaan jalan model (-0,375) tepat di y = 0
    bridgeGroup.add(t);
  }
}).catch((e) => logWarn('world', 'model jembatan gagal dimuat', { data: { err: String(e?.message || e) } }));

/* ---------------- Pulau Polisi ---------------- */
const IW = ISLAND.X1 - ISLAND.X0, ID = ISLAND.Z1 - ISLAND.Z0, icx = (ISLAND.X0 + ISLAND.X1) / 2, icz = (ISLAND.Z0 + ISLAND.Z1) / 2;
{
  const cliff = new THREE.Mesh(new THREE.BoxGeometry(IW, 10.2, ID), new THREE.MeshStandardMaterial({ color: 0x6a7077, roughness: 1 }));
  cliff.position.set(icx, -5.1, icz); worldGroup.add(cliff);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(IW, ID).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7e868d, roughness: 0.95 }));
  top.position.set(icx, 0.003, icz); top.receiveShadow = true; worldGroup.add(top);
  staticBox(icx, -2.5, icz, IW / 2, 2.5, ID / 2, undefined, false);
  // pagar tepi pulau (sisi barat disisakan terbuka selebar jembatan)
  const bar = (x, z, hx, hz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, 1.4, hz * 2), concrete); m.position.set(x, 0.7, z); m.castShadow = true; worldGroup.add(m); staticBox(x, 1.2, z, hx, 1.2, hz); };
  bar(icx, ISLAND.Z0 + 0.6, IW / 2, 0.6); bar(icx, ISLAND.Z1 - 0.6, IW / 2, 0.6); bar(ISLAND.X1 - 0.6, icz, 0.6, ID / 2);
  const gapA = Z - BRIDGE.HALF_DECK, gapB = Z + BRIDGE.HALF_DECK;
  bar(ISLAND.X0 + 0.6, (ISLAND.Z0 + gapA) / 2, 0.6, (gapA - ISLAND.Z0) / 2); bar(ISLAND.X0 + 0.6, (gapB + ISLAND.Z1) / 2, 0.6, (ISLAND.Z1 - gapB) / 2);
  // jalan utama pulau + tempat parkir di depan pos
  const asphalt = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ISLAND.X1 - 18 - ISLAND.X0, RW - 0.5).rotateX(-Math.PI / 2), asphalt); road.position.set((ISLAND.X0 + ISLAND.X1 - 18) / 2, 0.02, Z); road.receiveShadow = true; worldGroup.add(road);
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(70, 30).rotateX(-Math.PI / 2), asphalt); lot.position.set(STATION.X, 0.021, Z + 23); lot.receiveShadow = true; worldGroup.add(lot);
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  for (let x = ISLAND.X0 + 4; x < ISLAND.X1 - 24; x += 8) { const l = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.02, 0.22), lineMat); l.position.set(x, 0.05, Z); worldGroup.add(l); }
  for (let i = -4; i <= 4; i++) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.02, 3.6), lineMat); l.position.set(STATION.X + i * 7.2, 0.05, Z + 13.5); worldGroup.add(l); }   // garis parkir
}

// gedung-gedung kecil di pulau (jendela dari tekstur fasad kota)
function building(x, z, w, d, h, k) {
  const geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv;
  for (let f = 0; f < 6; f++) { if (f === 2 || f === 3) continue; const su = (f < 2 ? d : w) / 16, sv = h / 24; for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); } }
  const m = new THREE.Mesh(geo, facade[k % facade.length]); m.position.set(x, h / 2, z); m.castShadow = m.receiveShadow = true; worldGroup.add(m);
  staticBox(x, h / 2, z, w / 2, h / 2, d / 2);
}
building(ISLAND.X0 + 50, Z - 52, 32, 22, 18, 1);
building(ISLAND.X0 + 52, Z + 62, 30, 26, 16, 2);
building(ISLAND.X0 + 100, Z + 74, 30, 30, 21, 3);
building(ISLAND.X0 + 160, Z + 70, 28, 24, 15, 4);
building(ISLAND.X0 + 188, Z - 52, 26, 26, 24, 0);
building(ISLAND.X0 + 20, Z + 25, 14, 14, 9, 5);

/* ---------------- Pos Polisi ---------------- */
const door = { mesh: null, open: 1, target: 1, z: 0, shake: 0, dmg: 0, broken: false, fall: 0, mat: null };   // terbuka secara bawaan (pintu hanya tertutup bagi pemain yang dikurung)
const sirenBar = [];
{
  const X = STATION.X, W = STATION.W, D = STATION.D, H = 14, zc = STATION.Z, bay = STATION.BAY_W / 2, zBack = zc - D / 2, zFront = STATION.BAY_Z;
  const wall = new THREE.MeshStandardMaterial({ color: 0xdfe4ea, roughness: 0.75 });
  const stripe = new THREE.MeshStandardMaterial({ color: 0x1a4fd0, roughness: 0.5, emissive: 0x0a2a7a, emissiveIntensity: 0.4 });
  const sideW = (W / 2 - bay);
  for (const s of [-1, 1]) {
    const bx = X + s * (bay + sideW / 2);
    const b = new THREE.Mesh(new THREE.BoxGeometry(sideW, H, D), wall); b.position.set(bx, H / 2, zc); b.castShadow = b.receiveShadow = true; worldGroup.add(b);
    staticBox(bx, H / 2, zc, sideW / 2, H / 2, D / 2);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(bay * 2, H - 6.5, D), wall); lintel.position.set(X, 6.5 + (H - 6.5) / 2, zc); lintel.castShadow = true; worldGroup.add(lintel);
  staticBox(X, 6.5 + (H - 6.5) / 2, zc, bay, (H - 6.5) / 2, D / 2);
  const back = new THREE.Mesh(new THREE.BoxGeometry(bay * 2 + 0.2, 6.5, 1), wall); back.position.set(X, 3.25, zBack + 0.5); worldGroup.add(back);
  staticBox(X, 3.25, zBack + 0.5, bay, 3.25, 0.5);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(bay * 2, D - 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x4b5058, roughness: 0.7 })); floor.position.set(X, 0.03, zc); worldGroup.add(floor);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(W, 0.9, 0.2), stripe); strip.position.set(X, 5.2, zFront + 0.12); worldGroup.add(strip);
  // lampu langit-langit garasi
  const lamp = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff2d4, emissiveIntensity: 2 }); lamp.userData.base = 2; emissive.push(lamp);
  for (let z = zBack + 5; z < zFront; z += 9) { const l = new THREE.Mesh(new THREE.BoxGeometry(bay * 1.4, 0.15, 0.5), lamp); l.position.set(X, 6.3, z); worldGroup.add(l); }
  // papan "POLISI"
  const signMat = new THREE.MeshStandardMaterial({ map: canvasTex(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, w, h);
    ctx.shadowColor = '#4d8bff'; ctx.shadowBlur = 28; ctx.fillStyle = '#e8f1ff'; ctx.font = '900 150px system-ui, Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('★ POLISI ★', w / 2, h * 0.45);
    ctx.shadowBlur = 0; ctx.fillStyle = '#9ec1ff'; ctx.font = '600 44px system-ui, sans-serif'; ctx.fillText('POS POLISI KOTA DRIFT', w / 2, h * 0.84);
  }), roughness: 0.5, emissive: new THREE.Color(0xffffff) }); signMat.emissiveMap = signMat.map; signMat.userData.base = 1; emissive.push(signMat);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(28, 7), signMat); sign.position.set(X, 10.2, zFront + 0.1); worldGroup.add(sign);
  // pintu garasi (naik saat konvoi mendekat)
  const dm = new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, (ctx, w, h) => { ctx.fillStyle = '#7a828c'; ctx.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 32) { ctx.fillStyle = '#566069'; ctx.fillRect(0, y, w, 4); } }), roughness: 0.6, metalness: 0.4 });
  door.mat = dm; door.z = zFront + 0.2;
  door.mesh = new THREE.Mesh(new THREE.BoxGeometry(bay * 2, 6.2, 0.4), dm); door.mesh.position.set(X, 3.1 + 6.4, door.z); door.mesh.castShadow = true; worldGroup.add(door.mesh);
  // lampu bar sirene di atap
  for (const [dx, hex] of [[-4, 0x2a5cff], [4, 0xff2020]]) {
    const m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: hex, emissiveIntensity: 3 }); const b = new THREE.Mesh(new THREE.BoxGeometry(5, 0.8, 1.2), m); b.position.set(X + dx, H + 0.6, zFront - 3); worldGroup.add(b); sirenBar.push(m);
  }
  // tiang lampu jalan pulau
  const pole = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5, metalness: 0.6 });
  const bulb = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: 1 }); bulb.userData.base = 3; emissive.push(bulb);
  for (let x = ISLAND.X0 + 20; x < ISLAND.X1 - 20; x += 36) for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 7.5, 8), pole); p.position.set(x, 3.75, Z + s * 10.4); worldGroup.add(p);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), bulb); b.position.set(x, 7.6, Z + s * 10.4); worldGroup.add(b);
  }
}

// ---- pintu garasi untuk pemain yang DIKURUNG: tertutup + padat; ditabrak 5 kali (>= 7 km/jam) sampai jebol (lihat police/quest.js) ----
export const doorBody = new CANNON.Body({ mass: 0 });
doorBody.addShape(new CANNON.Box(new CANNON.Vec3(STATION.BAY_W / 2, 3.2, 0.4)));
doorBody.position.set(STATION.X, 3.2, STATION.BAY_Z + 0.2);
doorBody.collisionFilterGroup = GROUP.STATIC;
let solid = false;
const resetDoorMesh = () => { door.broken = false; door.fall = 0; door.dmg = 0; door.shake = 0; door.mesh.visible = true; door.mesh.rotation.set(0, 0, 0); door.mesh.position.z = door.z; door.mat.color.setRGB(1, 1, 1); };
export function setJailDoor(on) {
  resetDoorMesh();
  if (on) { door.open = 0; door.target = 0; door.mesh.position.y = 3.1; if (!solid) { world.addBody(doorBody); solid = true; } }
  else { if (solid) { world.removeBody(doorBody); solid = false; } door.target = 1; }
}
export function doorHit() { door.shake = 1; door.dmg = Math.min(1, door.dmg + 0.2); }
export function breakDoor() { if (solid) { world.removeBody(doorBody); solid = false; } door.broken = true; door.fall = 0; door.shake = 0; }
export const doorIsSolid = () => solid;

// dipanggil tiap frame (t = detik)
export function setStationDoor(open) { if (!solid && !door.broken) door.target = open ? 1 : 0; }
export function updateHarbor(dt, t) {
  sea.material.bumpMap.offset.set((t * 0.004) % 1, (t * 0.0025) % 1);
  door.open += (door.target - door.open) * Math.min(1, dt * 2.5);
  if (door.mesh && !door.broken) {
    door.mesh.position.y = 3.1 + door.open * 6.4;
    door.shake = Math.max(0, door.shake - dt * 2.4);
    door.mesh.position.z = door.z + Math.sin(t * 70) * 0.18 * door.shake - door.dmg * 0.12;
    door.mesh.rotation.x = -door.dmg * 0.07 * Math.min(1, door.shake + 0.5);
    door.mat.color.setRGB(1, 1 - door.dmg * 0.45, 1 - door.dmg * 0.45);
  } else if (door.mesh && door.broken && door.mesh.visible) {   // jebol: terpental ke luar, jatuh, lalu hilang
    door.fall += dt; door.mesh.rotation.x -= dt * 1.6; door.mesh.position.z += dt * 9; door.mesh.position.y -= dt * (3 + door.fall * 6);
    if (door.mesh.position.y < -2) door.mesh.visible = false;
  }
  const ph = Math.floor(t * 4) % 2; sirenBar[0].emissiveIntensity = ph ? 0.3 : 4; sirenBar[1].emissiveIntensity = ph ? 4 : 0.3;
}
export { STATION };

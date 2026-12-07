import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { scene } from '../core/renderer.js';
import { Y, Zax } from '../core/util.js';
import { world, staticBox, propMat, GROUP } from './physics.js';
import { woodTex } from './textures.js';
import { worldGroup } from './city.js';
import { SLAB } from './layout.js';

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
// id = urutan pembuatan; harus sama di semua client karena dipakai di protokol jaringan
function addProp(mesh, body) {
  mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
  body.allowSleep = true; body.sleepSpeedLimit = 0.25; body.sleepTimeLimit = 0.8;
  body.collisionFilterGroup = GROUP.PROP; body.collisionFilterMask = GROUP.STATIC | GROUP.CAR | GROUP.PROP;
  const id = props.length; body.propId = id; world.addBody(body);
  props.push({ id, mesh, body });
}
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

export { props };
export function syncProps() {
  for (const p of props) if (p.body.sleepState !== CANNON.Body.SLEEPING || p.body.type === CANNON.Body.KINEMATIC) { p.mesh.position.copy(p.body.position); p.mesh.quaternion.copy(p.body.quaternion); }
}

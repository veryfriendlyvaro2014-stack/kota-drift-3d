import * as CANNON from 'cannon-es';
import { WALL } from '../../../shared/map.js';
import { CellStreamer } from '../../../shared/spatial.js';

// mobil remote (kinematik) hanya bertabrakan dengan mobil lokal, supaya props hanya
// digerakkan oleh pemiliknya dan tidak berbeda antar client
export const GROUP = { STATIC: 1, CAR: 2, PROP: 4, REMOTE: 8 };

export const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -12, 0) });
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true;
world.defaultContactMaterial.friction = 0.12;
world.defaultContactMaterial.restitution = 0.15;
export const propMat = new CANNON.Material('prop');
world.addContactMaterial(new CANNON.ContactMaterial(propMat, propMat, { friction: 0.4, restitution: 0.2 }));
export const carMat = new CANNON.Material('car');
world.addContactMaterial(new CANNON.ContactMaterial(carMat, propMat, { friction: 0.25, restitution: 0.1 }));

// Benda statis di-"stream": hanya yang berada di sekitar mobil yang ada di dunia fisika (lihat shared/spatial.js).
// Broadphase memproses semua benda tiap langkah dengan biaya kuadratik; 1850 benda peta 11x11 = 39 ms/langkah.
// Selalu aktif: yang ditandai always, dan area plaza (props dinamis bertumpu pada alas/ramp di sana).
const ALWAYS = { x0: -30, x1: 30, z0: -30, z1: 30 };
const streamer = new CellStreamer({ cell: 60, reach: 1, onAdd: (b) => world.addBody(b), onRemove: (b) => world.removeBody(b) });

export function staticBox(x, y, z, hx, hy, hz, quat, always = false) {
  const b = new CANNON.Body({ mass: 0 });
  b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
  b.position.set(x, y, z);
  if (quat) b.quaternion.set(quat.x, quat.y, quat.z, quat.w);
  if (always || (x >= ALWAYS.x0 && x <= ALWAYS.x1 && z >= ALWAYS.z0 && z <= ALWAYS.z1)) world.addBody(b);
  else streamer.register(b, x, z, Math.hypot(hx, hy, hz));
  return b;
}
// dipanggil tiap frame sebelum world.step dengan posisi mobil lokal (murah: tidak berbuat apa-apa selama mobil di sel yang sama)
export function streamStatics(x, z) { return streamer.update(x, z); }
export const staticStats = () => ({ terdaftar: streamer.count, aktif: streamer.activeCount, diDunia: world.bodies.length });

staticBox(0, -5, 0, WALL + 8, 5, WALL + 8, undefined, true); // tanah kota (box, bukan Plane: raycast roda mengabaikan Plane). Di luarnya laut: jembatan & pulau punya tanah sendiri (harbor.js)

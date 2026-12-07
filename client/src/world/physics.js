import * as CANNON from 'cannon-es';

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

export function staticBox(x, y, z, hx, hy, hz, quat) {
  const b = new CANNON.Body({ mass: 0 });
  b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
  b.position.set(x, y, z);
  if (quat) b.quaternion.set(quat.x, quat.y, quat.z, quat.w);
  world.addBody(b); return b;
}

staticBox(0, -5, 0, 1500, 5, 1500); // tanah (box, bukan Plane: raycast roda mengabaikan Plane)

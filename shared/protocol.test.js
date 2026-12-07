import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeCarMsg, encodePropsMsg, encodeSnapshot, decodeSnapshot, readCar, readProp, CAR_BYTES, PROP_BYTES, MSG } from './protocol.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);
const car = { th: true, br: false, hb: true, boost: false, reset: true, rl: true, rr: false, x: 45.25, y: 1.2, z: -30.5, qx: 0, qy: 0.3826834, qz: 0, qw: 0.9238795, vx: -42.37, vy: 0.5, vz: 118.2, steer: -0.41, slip: 1.6 };

test('mobil: encode → decode', () => {
  const buf = encodeCarMsg(car);
  assert.equal(buf.byteLength, 1 + CAR_BYTES);
  const dv = new DataView(buf);
  assert.equal(dv.getUint8(0), MSG.CAR);
  const s = readCar(dv, 1);
  for (const k of ['th', 'br', 'hb', 'boost', 'reset', 'rl', 'rr']) assert.equal(s[k], car[k], k);
  for (const k of ['x', 'y', 'z']) near(s[k], car[k], 1e-4, k);
  for (const k of ['qx', 'qy', 'qz', 'qw']) near(s[k], car[k], 1e-4, k);
  for (const k of ['vx', 'vy', 'vz']) near(s[k], car[k], 0.006, k);
  near(s.steer, car.steer, 0.005, 'steer');
  near(s.slip, car.slip, 0.006, 'slip');
});

test('mobil: nilai di luar rentang di-clamp, bukan overflow', () => {
  const s = readCar(new DataView(encodeCarMsg({ ...car, vx: 900, steer: 5, slip: 9 })), 1);
  near(s.vx, 327.67, 0.01, 'vx');
  near(s.steer, 0.6, 0.001, 'steer');
  near(s.slip, 2.55, 0.001, 'slip');
});

test('props: encode → decode dengan bit tidur', () => {
  const list = [{ id: 0, sleep: false, x: 1, y: 2, z: 3, qx: 0, qy: 0, qz: 0, qw: 1 }, { id: 91, sleep: true, x: -150.5, y: 0.5, z: 25, qx: 0.5, qy: 0.5, qz: 0.5, qw: 0.5 }];
  const buf = encodePropsMsg(list);
  assert.equal(buf.byteLength, 2 + 2 * PROP_BYTES);
  const dv = new DataView(buf);
  assert.equal(dv.getUint8(1), 2);
  const b = readProp(dv, 2 + PROP_BYTES);
  assert.equal(b.id, 91); assert.equal(b.sleep, true);
  near(b.x, -150.5, 1e-4, 'x'); near(b.qw, 0.5, 1e-4, 'qw');
  assert.equal(readProp(dv, 2).sleep, false);
});

test('snapshot: gabungan mobil & props', () => {
  const carBytes = new Uint8Array(encodeCarMsg(car), 1);
  const propBuf = encodePropsMsg([{ id: 7, sleep: true, x: 5, y: 6, z: 7, qx: 0, qy: 0, qz: 0, qw: 1 }]);
  const propBytes = new Uint8Array(propBuf, 2);
  const snap = encodeSnapshot([{ id: 3, t: 123456, bytes: carBytes }, { id: 9, t: 4294967295, bytes: carBytes }], [{ t: 99, bytes: propBytes }]);
  const cars = [], props = [];
  decodeSnapshot(snap.buffer, (id, t, s) => cars.push({ id, t, s }), (t, p) => props.push({ t, p }));
  assert.deepEqual(cars.map((c) => [c.id, c.t]), [[3, 123456], [9, 4294967295]]);
  near(cars[1].s.z, car.z, 1e-4, 'z');
  assert.equal(props.length, 1); assert.equal(props[0].t, 99); assert.equal(props[0].p.id, 7); assert.equal(props[0].p.sleep, true);
});

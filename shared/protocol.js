// Pesan frekuensi tinggi (state mobil/props, snapshot) dikirim biner little-endian.
// Pesan kontrol yang jarang (hello, welcome, claim, ping, ...) dikirim sebagai JSON teks.

export const MSG = { CAR: 1, PROPS: 2, SNAPSHOT: 10 };

export const CAR_BYTES = 29;   // flags u8, pos 3×f32, quat 4×i16, vel 3×i16 (cm/s), steer i8, slip u8
export const PROP_BYTES = 22;  // id u16 (bit 15 = tidur), pos 3×f32, quat 4×i16
export const MAX_PROP_ID = 0x7fff;

const F = { th: 1, br: 2, hb: 4, boost: 8, reset: 16, rl: 32, rr: 64 };
const STEER_SCALE = 127 / 0.6;
const Q = 32767;
const toI16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v)));

export function writeCar(dv, o, s) {
  let f = 0;
  for (const k in F) if (s[k]) f |= F[k];
  dv.setUint8(o, f);
  dv.setFloat32(o + 1, s.x, true); dv.setFloat32(o + 5, s.y, true); dv.setFloat32(o + 9, s.z, true);
  dv.setInt16(o + 13, toI16(s.qx * Q), true); dv.setInt16(o + 15, toI16(s.qy * Q), true);
  dv.setInt16(o + 17, toI16(s.qz * Q), true); dv.setInt16(o + 19, toI16(s.qw * Q), true);
  dv.setInt16(o + 21, toI16(s.vx * 100), true); dv.setInt16(o + 23, toI16(s.vy * 100), true); dv.setInt16(o + 25, toI16(s.vz * 100), true);
  dv.setInt8(o + 27, Math.max(-127, Math.min(127, Math.round(s.steer * STEER_SCALE))));
  dv.setUint8(o + 28, Math.max(0, Math.min(255, Math.round(s.slip * 100))));
}

export function readCar(dv, o, s = {}) {
  const f = dv.getUint8(o);
  for (const k in F) s[k] = (f & F[k]) !== 0;
  s.x = dv.getFloat32(o + 1, true); s.y = dv.getFloat32(o + 5, true); s.z = dv.getFloat32(o + 9, true);
  readQuat(dv, o + 13, s);
  s.vx = dv.getInt16(o + 21, true) / 100; s.vy = dv.getInt16(o + 23, true) / 100; s.vz = dv.getInt16(o + 25, true) / 100;
  s.steer = dv.getInt8(o + 27) / STEER_SCALE;
  s.slip = dv.getUint8(o + 28) / 100;
  return s;
}

function readQuat(dv, o, s) {
  let x = dv.getInt16(o, true) / Q, y = dv.getInt16(o + 2, true) / Q, z = dv.getInt16(o + 4, true) / Q, w = dv.getInt16(o + 6, true) / Q;
  const n = Math.hypot(x, y, z, w) || 1;
  s.qx = x / n; s.qy = y / n; s.qz = z / n; s.qw = w / n;
}

export function writeProp(dv, o, p) {
  dv.setUint16(o, (p.id & MAX_PROP_ID) | (p.sleep ? 0x8000 : 0), true);
  dv.setFloat32(o + 2, p.x, true); dv.setFloat32(o + 6, p.y, true); dv.setFloat32(o + 10, p.z, true);
  dv.setInt16(o + 14, toI16(p.qx * Q), true); dv.setInt16(o + 16, toI16(p.qy * Q), true);
  dv.setInt16(o + 18, toI16(p.qz * Q), true); dv.setInt16(o + 20, toI16(p.qw * Q), true);
}

export function readProp(dv, o, p = {}) {
  const id = dv.getUint16(o, true);
  p.id = id & MAX_PROP_ID; p.sleep = (id & 0x8000) !== 0;
  p.x = dv.getFloat32(o + 2, true); p.y = dv.getFloat32(o + 6, true); p.z = dv.getFloat32(o + 10, true);
  readQuat(dv, o + 14, p);
  return p;
}

/* ---------- client → server ---------- */
// [u8 MSG.CAR][car]
export function encodeCarMsg(s) {
  const buf = new ArrayBuffer(1 + CAR_BYTES), dv = new DataView(buf);
  dv.setUint8(0, MSG.CAR); writeCar(dv, 1, s);
  return buf;
}
// [u8 MSG.PROPS][u8 n][prop × n]
export function encodePropsMsg(list) {
  const n = Math.min(list.length, 255), buf = new ArrayBuffer(2 + n * PROP_BYTES), dv = new DataView(buf);
  dv.setUint8(0, MSG.PROPS); dv.setUint8(1, n);
  for (let i = 0; i < n; i++) writeProp(dv, 2 + i * PROP_BYTES, list[i]);
  return buf;
}

/* ---------- server → client ---------- */
// [u8 MSG.SNAPSHOT][u8 nCars]{u8 id, u32 t, car}×nCars [u16 nProps]{u32 t, prop}×nProps
// cars/props: { id, t, bytes } dengan bytes = Uint8Array mentah dari client (sudah divalidasi)
export function encodeSnapshot(cars, props) {
  const size = 2 + cars.length * (5 + CAR_BYTES) + 2 + props.length * (4 + PROP_BYTES);
  const out = new Uint8Array(size), dv = new DataView(out.buffer);
  let o = 0;
  dv.setUint8(o++, MSG.SNAPSHOT); dv.setUint8(o++, cars.length);
  for (const c of cars) { dv.setUint8(o, c.id); dv.setUint32(o + 1, c.t >>> 0, true); out.set(c.bytes, o + 5); o += 5 + CAR_BYTES; }
  dv.setUint16(o, props.length, true); o += 2;
  for (const p of props) { dv.setUint32(o, p.t >>> 0, true); out.set(p.bytes, o + 4); o += 4 + PROP_BYTES; }
  return out;
}

export function decodeSnapshot(buf, onCar, onProp) {
  const dv = new DataView(buf);
  let o = 1;
  const nCars = dv.getUint8(o++);
  for (let i = 0; i < nCars; i++) { onCar(dv.getUint8(o), dv.getUint32(o + 1, true), readCar(dv, o + 5)); o += 5 + CAR_BYTES; }
  const nProps = dv.getUint16(o, true); o += 2;
  for (let i = 0; i < nProps; i++) { onProp(dv.getUint32(o, true), readProp(dv, o + 4)); o += 4 + PROP_BYTES; }
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PoliceDirector } from './police.js';
import { POLICE, onRoad, NODES, BRIDGE, ISLAND, inBounds, inChaseZone, route, nearestNode, ROAD_END_X } from '../../shared/bridge.js';
import { E } from '../../shared/map.js';

const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const mk = (id, x, z, kmh = 0, extra = {}) => ({ id, name: `P${id}`, x, z, kmh, vx: 0, vz: 0, ok: true, ...extra });
const world = (...ps) => new Map(ps.map((p) => [p.id, p]));
const step = (d, w, secs, dt = 0.05, each = null) => { const ev = []; for (let t = 0; t < secs; t += dt) { if (each) each(t); ev.push(...d.update(dt, w)); } return ev; };

test('pemicu: di bawah batas tidak dikejar; di atas batas 2,5 dtk baru dikejar; melambat membatalkan hitungan', () => {
  const d = new PoliceDirector({ rng: mulberry(1) }), p = mk(1, 500, 30, 95), w = world(p);   // di jembatan, 95 km/j: aman (batas 100)
  assert.equal(step(d, w, 10).filter((e) => e.e === 'chase').length, 0);
  p.kmh = 150; step(d, w, 2.0); p.kmh = 50; step(d, w, 3.0); p.kmh = 150; step(d, w, 2.0);
  assert.equal(d.chases.size, 0, 'hitungan menurun saat pelan');
  const ev = step(d, w, 1.0);
  assert.equal(ev.filter((e) => e.e === 'chase').length, 1); assert.equal(d.chases.has(1), true);
});

test('mulai dikejar: 4 mobil muncul 150-280 m di jembatan/pulau (di sumbu jalan), id 250-253', () => {
  const d = new PoliceDirector({ rng: mulberry(7) }), p = mk(1, 600, 30, 150), w = world(p);
  step(d, w, 2.6, 0.05);
  const cars = d.active(); assert.equal(cars.length, 4);
  assert.deepEqual(cars.map((c) => c.id).sort(), [250, 251, 252, 253]);
  for (const c of cars) {
    assert.ok(Math.abs(c.z - BRIDGE.Z) < 1, 'di sumbu jalan'); assert.ok(c.x > BRIDGE.X0 && c.x <= ROAD_END_X);
    const dist = Math.hypot(c.x - p.x, c.z - p.z); assert.ok(dist > 100 && dist < 330, `jarak ${dist.toFixed(0)}`);
  }
  assert.deepEqual(d.publicState().chases, [{ id: 1, name: 'P1', n: 4 }]);
});

test('polisi tetap di badan jalan jembatan/pulau sepanjang pengejaran dan tidak melewati ujung jalan pulau', () => {
  const d = new PoliceDirector({ rng: mulberry(3) }), p = mk(1, 430, 30, 150), w = world(p);
  let off = 0, n = 0, maxX = 0;
  step(d, w, 14, 0.05, () => {
    p.x = Math.min(ROAD_END_X, p.x + 40 * 0.05); p.vx = 40;   // target melaju ke timur
    for (const c of d.active()) { n++; if (Math.abs(c.z - BRIDGE.Z) > 10) off++; maxX = Math.max(maxX, c.x); }
  });
  assert.ok(n > 200); assert.equal(off, 0, 'tidak keluar dari lajur'); assert.ok(maxX <= ROAD_END_X + 0.01);
});

test('tertangkap: berhenti dengan polisi mendekat -> event arrest, mobil dilepas, kebal sementara', () => {
  const d = new PoliceDirector({ rng: mulberry(5) }), p = mk(1, 620, 30, 150), w = world(p);
  step(d, w, 3);
  p.kmh = 0; p.vx = p.vz = 0;
  const ev = step(d, w, 60);
  const arrest = ev.find((e) => e.e === 'arrest');
  assert.ok(arrest, 'tertangkap'); assert.equal(arrest.id, 1);
  assert.equal(d.active().length, 0); assert.equal(d.chases.size, 0);
  p.kmh = 200; step(d, w, 10);
  assert.equal(d.chases.size, 0, 'kebal setelah ditangkap');
});

test('ngebut di jembatan tetap tertangkap: target melaju 150 km/j (lebih lambat dari polisi) disusul dan ditangkap tanpa berhenti', () => {
  const d = new PoliceDirector({ rng: mulberry(21) }), p = mk(1, 420, 30, 150), w = world(p);
  let arrest = null;
  step(d, w, 40, 0.05, () => { p.x = Math.min(ROAD_END_X, p.x + 41.7 * 0.05); p.vx = 41.7; p.kmh = 150; }).forEach((e) => { if (e.e === 'arrest') arrest = e; });
  assert.ok(arrest, 'tertangkap walau tidak berhenti'); assert.equal(arrest.id, 1);
});

test('tahap kabur (paksa): polisi muncul DI BELAKANG, lebih pelan, dan tetap mengejar walau pemain berhenti sampai menangkap', () => {
  const d = new PoliceDirector({ rng: mulberry(31) }), p = mk(1, 840, 30, 0), w = world(p);
  d.forceChase(p);
  const cars = d.active(); assert.equal(cars.length, 4);
  for (const c of cars) assert.ok(c.x >= p.x + 50 && c.x <= ROAD_END_X, `di belakang (timur) pemain: ${c.x}`);
  // pemain kabur ke barat pada 100 km/j: kecepatan polisi tidak pernah melewati QUEST_SPEED, dan pengejaran tidak berhenti
  let maxV = 0, ended = false;
  step(d, w, 25, 0.05, () => { p.x -= 27.8 * 0.05; p.vx = -27.8; p.kmh = 100; for (const c of d.active()) maxV = Math.max(maxV, c.speed); if (!d.chases.has(1)) ended = true; });
  assert.ok(maxV <= POLICE.QUEST_SPEED + 1e-6, `kecepatan polisi ${maxV}`); assert.equal(ended, false);
  // pemain berhenti total jauh dari polisi: tetap dikejar (tidak lolos), dan akhirnya ditangkap
  p.kmh = 0; p.vx = 0; const cs = d.carsOf(1); for (const c of cs) { c.x = p.x + 400; c.speed = 0; }
  let arrest = false;
  step(d, w, 70, 0.05, () => {}).forEach((e) => { if (e.e === 'escape') assert.fail('tidak boleh lolos'); if (e.e === 'arrest') arrest = true; });
  assert.ok(arrest, 'polisi tetap mengejar sampai menangkap');
});

test('lolos: polisi tertinggal jauh -> event escape; tenang lama (polisi jauh) juga lolos', () => {
  const frozen = () => (d) => { for (const c of d.cars) if (c.on) { c.x = 400; c.z = 30; c.speed = 0; } };
  const d = new PoliceDirector({ rng: mulberry(9) }), p = mk(1, 450, 30, 150), w = world(p);
  step(d, w, 3);
  p.x = 950;
  const f = frozen();
  const ev = step(d, w, POLICE.ESCAPE_S + 2, 0.1, () => f(d));
  assert.ok(ev.find((e) => e.e === 'escape'), 'jauh > 320 m selama 8 dtk'); assert.equal(d.active().length, 0);

  const d2 = new PoliceDirector({ rng: mulberry(11) }), q = mk(2, 600, 30, 150), w2 = world(q);
  step(d2, w2, 3);
  q.kmh = 60; q.x = 600; q.z = 30;
  const ev2 = step(d2, w2, POLICE.CALM_S + 2, 0.1, () => { for (const c of d2.cars) if (c.on) { c.x = 820; c.z = 30; c.speed = 0; } });   // 220 m: dekat tapi di luar jarak tangkap
  assert.ok(ev2.find((e) => e.e === 'escape'), 'tenang > 25 dtk');
});

test('pool 4 mobil: pengejaran pertama 4, kedua dibagi 2, ketiga/keempat 1, kelima ditolak', () => {
  const d = new PoliceDirector({ rng: mulberry(2) });
  const ps = [1, 2, 3, 4, 5].map((i) => mk(i, 380 + i * 100, 30, 0));
  const w = world(...ps);
  const trig = (p) => { p.kmh = 160; step(d, w, 3, 0.05, () => d.cars.forEach((c) => { c.speed = 0; })); };   // mobil diam: yang diuji hanya pembagian pool, bukan penangkapan
  trig(ps[0]); assert.equal(d.carsOf(1).length, 4);
  trig(ps[1]); assert.deepEqual([d.carsOf(1).length, d.carsOf(2).length], [2, 2]);
  trig(ps[2]); assert.equal(d.carsOf(3).length >= 1, true);
  trig(ps[3]); trig(ps[4]);
  assert.equal(d.active().length <= 4, true); assert.ok(d.active().length === 4);
  assert.equal(d.chases.size <= 4, true);
  const ids = d.active().map((c) => c.id); assert.equal(new Set(ids).size, ids.length, 'id mobil unik');
});

test('tidak boleh dikejar (ok=false) tidak memicu; pemain hilang mengakhiri pengejaran dan membebaskan mobil', () => {
  const d = new PoliceDirector({ rng: mulberry(4) }), p = mk(1, 600, 30, 200, { ok: false }), w = world(p);
  step(d, w, 10); assert.equal(d.chases.size, 0);
  p.ok = true; step(d, w, 3); assert.equal(d.chases.size, 1);
  w.delete(1); const ev = step(d, w, 0.2);
  assert.equal(d.chases.size, 0); assert.equal(d.active().length, 0); assert.ok(ev.some((e) => e.e === 'end'));
});

test('carState: pose valid untuk snapshot (quat satuan, kecepatan searah hadap)', () => {
  const d = new PoliceDirector({ rng: mulberry(6) }), p = mk(1, 600, 30, 150), w = world(p);
  step(d, w, 6);
  for (const c of d.active()) {
    const s = d.carState(c);
    assert.ok(Math.abs(Math.hypot(s.qy, s.qw) - 1) < 1e-9);
    assert.ok(Math.abs(Math.hypot(s.vx, s.vz) - c.speed) < 1e-9);
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z));
  }
});

test('zona polisi: hanya jembatan & pulau; kota aman', () => {
  assert.ok(!inChaseZone(0, 0) && !inChaseZone(300, 30) && !inChaseZone(-200, -330), 'kota');
  assert.ok(inChaseZone(BRIDGE.X0 + 5, BRIDGE.Z) && inChaseZone(600, BRIDGE.Z) && inChaseZone(ISLAND.X0 + 80, BRIDGE.Z + 20), 'jembatan & pulau');
  assert.ok(!inChaseZone(600, BRIDGE.Z + 60), 'laut');
  assert.equal(POLICE.CHASE_KMH, 100);
});

test('peta: batas sah (kota, jembatan, pulau), rute ke ujung jembatan, node jembatan berurutan', () => {
  assert.ok(inBounds(0, 0) && inBounds(500, BRIDGE.Z) && inBounds(ISLAND.X0 + 100, BRIDGE.Z + 20));
  assert.ok(!inBounds(500, BRIDGE.Z + 40), 'di luar koridor jembatan = laut');
  assert.ok(!inBounds(ISLAND.X1 + 50, BRIDGE.Z));
  assert.ok(!inBounds(0, 500));
  const r = route(nearestNode(-330, -330), nearestNode(BRIDGE.X1 - 6, BRIDGE.Z));
  assert.ok(r && r.at(-1).x > E);
  for (let i = 1; i < r.length; i++) assert.ok(Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z) <= 75, 'langkah rute tidak melompat');
});

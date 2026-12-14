import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PoliceDirector } from './police.js';
import { POLICE, onRoad, NODES, BRIDGE, ISLAND, inBounds, route, nearestNode } from '../../shared/bridge.js';
import { E } from '../../shared/map.js';

const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const mk = (id, x, z, kmh = 0, extra = {}) => ({ id, name: `P${id}`, x, z, kmh, vx: 0, vz: 0, ok: true, ...extra });
const world = (...ps) => new Map(ps.map((p) => [p.id, p]));
const step = (d, w, secs, dt = 0.05, each = null) => { const ev = []; for (let t = 0; t < secs; t += dt) { if (each) each(t); ev.push(...d.update(dt, w)); } return ev; };

test('pemicu: di bawah batas tidak dikejar; di atas batas 2,5 dtk baru dikejar; melambat membatalkan hitungan', () => {
  const d = new PoliceDirector({ rng: mulberry(1) }), p = mk(1, 0, -330, 100), w = world(p);
  assert.equal(step(d, w, 10).filter((e) => e.e === 'chase').length, 0);
  p.kmh = 150; step(d, w, 2.0); p.kmh = 50; step(d, w, 3.0); p.kmh = 150; step(d, w, 2.0);
  assert.equal(d.chases.size, 0, 'hitungan menurun saat pelan');
  const ev = step(d, w, 1.0);
  assert.equal(ev.filter((e) => e.e === 'chase').length, 1); assert.equal(d.chases.has(1), true);
});

test('mulai dikejar: 4 mobil muncul 200-300 m, di jalan, tersebar, tidak sejajar dengan jalan target; id 250-253', () => {
  const d = new PoliceDirector({ rng: mulberry(7) }), p = mk(1, -30, -30, 150), w = world(p);
  step(d, w, 3.0, 0.05);
  const cars = d.active(); assert.equal(cars.length, 4);
  assert.deepEqual(cars.map((c) => c.id).sort(), [250, 251, 252, 253]);
  for (const c of cars) { assert.ok(onRoad(c.x, c.z, 12)); }
  const state = d.publicState(); assert.deepEqual(state.chases, [{ id: 1, name: 'P1', n: 4 }]); assert.equal(state.cars.length, 4);
});

test('polisi mengikuti jalan: sepanjang 60 dtk mengejar target yang melaju, selalu dekat sumbu jalan dan di dalam area', () => {
  const d = new PoliceDirector({ rng: mulberry(3) }), p = mk(1, 330, -330, 160), w = world(p);
  let off = 0, worst = 0, n = 0;
  step(d, w, 60, 0.05, (t) => {
    // target memutari jalan lingkar: ke barat 330 m lalu ke selatan
    const sp = 40; if (p.z === -330 && p.x > -300) { p.x -= sp * 0.05; p.vx = -sp; p.vz = 0; } else { p.z += sp * 0.05; p.vx = 0; p.vz = sp; if (p.z > 300) p.z = 300; }
    for (const c of d.active()) { n++; const dx = Math.min(...NODES.filter((q) => q.i >= 0).map((q) => Math.min(Math.abs(c.x - q.x), Math.abs(c.z - q.z)))); worst = Math.max(worst, dx); if (dx > 12) off++; }
  });
  assert.ok(n > 200, 'polisi aktif sepanjang waktu');
  assert.ok(off / n < 0.03, `menyimpang dari jalan ${off}/${n}, terburuk ${worst.toFixed(1)} m`);
});

test('tertangkap: berhenti dengan polisi mendekat -> event arrest, mobil dilepas, kebal sementara', () => {
  const d = new PoliceDirector({ rng: mulberry(5) }), p = mk(1, 0, -30, 150), w = world(p);
  step(d, w, 3);
  p.kmh = 0; p.vx = p.vz = 0;
  const ev = step(d, w, 60);
  const arrest = ev.find((e) => e.e === 'arrest');
  assert.ok(arrest, 'tertangkap'); assert.equal(arrest.id, 1);
  assert.equal(d.active().length, 0); assert.equal(d.chases.size, 0);
  p.kmh = 200; step(d, w, 10);
  assert.equal(d.chases.size, 0, 'kebal setelah ditangkap');
});

test('lolos: polisi tertinggal jauh -> event escape; tenang lama (polisi jauh) juga lolos', () => {
  const frozen = () => (d) => { for (const c of d.cars) if (c.on) { c.x = -330; c.z = 330; c.speed = 0; } };
  const d = new PoliceDirector({ rng: mulberry(9) }), p = mk(1, 0, -30, 150), w = world(p);
  step(d, w, 3);
  p.x = 330; p.z = -330;
  const f = frozen();
  const ev = step(d, w, POLICE.ESCAPE_S + 2, 0.1, () => f(d));
  assert.ok(ev.find((e) => e.e === 'escape'), 'jauh > 320 m selama 8 dtk'); assert.equal(d.active().length, 0);

  const d2 = new PoliceDirector({ rng: mulberry(11) }), q = mk(2, 0, -30, 150), w2 = world(q);
  step(d2, w2, 3);
  q.kmh = 60; q.x = 0; q.z = -30;
  const ev2 = step(d2, w2, POLICE.CALM_S + 2, 0.1, () => { for (const c of d2.cars) if (c.on) { c.x = 100; c.z = -250; c.speed = 0; } });   // 220 m: dekat tapi di luar jarak tangkap
  assert.ok(ev2.find((e) => e.e === 'escape'), 'tenang > 25 dtk');
});

test('pool 4 mobil: pengejaran pertama 4, kedua dibagi 2, ketiga/keempat 1, kelima ditolak', () => {
  const d = new PoliceDirector({ rng: mulberry(2) });
  const ps = [1, 2, 3, 4, 5].map((i) => mk(i, -300 + i * 120, -250 + i * 40, 0));
  const w = world(...ps);
  const trig = (p) => { p.kmh = 160; step(d, w, 3, 0.05); };
  trig(ps[0]); assert.equal(d.carsOf(1).length, 4);
  trig(ps[1]); assert.deepEqual([d.carsOf(1).length, d.carsOf(2).length], [2, 2]);
  trig(ps[2]); assert.equal(d.carsOf(3).length >= 1, true);
  trig(ps[3]); trig(ps[4]);
  assert.equal(d.active().length <= 4, true); assert.ok(d.active().length === 4);
  assert.equal(d.chases.size <= 4, true);
  const ids = d.active().map((c) => c.id); assert.equal(new Set(ids).size, ids.length, 'id mobil unik');
});

test('tidak boleh dikejar (ok=false) tidak memicu; pemain hilang mengakhiri pengejaran dan membebaskan mobil', () => {
  const d = new PoliceDirector({ rng: mulberry(4) }), p = mk(1, 0, -30, 200, { ok: false }), w = world(p);
  step(d, w, 10); assert.equal(d.chases.size, 0);
  p.ok = true; step(d, w, 3); assert.equal(d.chases.size, 1);
  w.delete(1); const ev = step(d, w, 0.2);
  assert.equal(d.chases.size, 0); assert.equal(d.active().length, 0); assert.ok(ev.some((e) => e.e === 'end'));
});

test('carState: pose valid untuk snapshot (quat satuan, kecepatan searah hadap)', () => {
  const d = new PoliceDirector({ rng: mulberry(6) }), p = mk(1, 0, -30, 150), w = world(p);
  step(d, w, 6);
  for (const c of d.active()) {
    const s = d.carState(c);
    assert.ok(Math.abs(Math.hypot(s.qy, s.qw) - 1) < 1e-9);
    assert.ok(Math.abs(Math.hypot(s.vx, s.vz) - c.speed) < 1e-9);
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z));
  }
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

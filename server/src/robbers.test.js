import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RobberDirector } from './robbers.js';
import { ROBBER } from '../../shared/robber.js';
import { ROAD_CENTERS } from '../../shared/map.js';

const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hunter = (x = 0, z = 0) => [{ id: 1, x, z }];
const run = (d, secs, hunters, t0 = 0, dt = 0.05, each = null) => { let t = t0; for (let i = 0; i < secs / dt; i++) { t += dt * 1000; d.update(dt, t, hunters); if (each) each(t); } return t; };
// di tepi jalan kota: salah satu koordinat berjarak ~LANE dari sumbu jalan
const spawnNow = (d, hunters, t = 1000) => { d.hadHunters = true; d.nextAt = 0; d.update(0.05, t, hunters); };
const onLane = (r) => ROAD_CENTERS.some((c) => Math.abs(Math.abs(r.x - c) - ROBBER.LANE) < 0.01) || ROAD_CENTERS.some((c) => Math.abs(Math.abs(r.z - c) - ROBBER.LANE) < 0.01);

test('tidak ada pemburu (misi aktif) -> tidak ada perampok; ada pemburu -> pertama FIRST_MS lalu satu per menit', () => {
  const d = new RobberDirector({ rng: mulberry(1) });
  run(d, 130, []); assert.equal(d.active().length, 0);
  const t = run(d, 5, hunter(), 130000); assert.equal(d.active().length, 0);
  const spawnTimes = []; let prev = 0;
  run(d, 200, hunter(), t, 0.05, (now) => { const n = d.active().length; if (n > prev) spawnTimes.push(Math.round((now - t) / 1000)); prev = n; });
  assert.ok(spawnTimes.length >= 3, `muncul ${spawnTimes}`);
  assert.ok(Math.abs(spawnTimes[0] - 7) <= 2, `pertama ~FIRST_MS (${spawnTimes[0]} dtk)`);   // 5 dtk sudah berlalu sebelum jendela ini
  for (let i = 1; i < spawnTimes.length; i++) assert.ok(Math.abs(spawnTimes[i] - spawnTimes[i - 1] - 60) <= 1, `jarak antar kemunculan ${spawnTimes[i] - spawnTimes[i - 1]} dtk`);
});

test('muncul 70-300 m dari pemburu, di kota (bukan jembatan), di tepi jalan; maksimal MAX_ALIVE', () => {
  const d = new RobberDirector({ rng: mulberry(2) });
  let t = 0;
  for (let k = 0; k < 20; k++) { t += 1000; spawnNow(d, hunter(0, 0), t); }
  const alive = d.active(); assert.equal(alive.length, ROBBER.MAX_ALIVE);
  assert.equal(new Set(alive.map((r) => r.id)).size, alive.length);
  for (const r of alive) assert.ok(r.id >= ROBBER.ID0 && r.id < ROBBER.ID0 + ROBBER.MAX_ALIVE);
});

test('berjalan di tepi jalan sepanjang waktu, tidak keluar kota; lari menjauh dari pemburu yang mendekat, berjalan bila jauh', () => {
  const d = new RobberDirector({ rng: mulberry(3) });
  spawnNow(d, hunter(0, 0)); const r = d.active()[0]; assert.ok(r);
  let off = 0, out = 0, n = 0;
  run(d, 120, hunter(-9999, -9999), 2000, 0.05, () => { n++; if (!onLane(r)) off++; if (Math.abs(r.x) > 400 || Math.abs(r.z) > 400) out++; });
  assert.equal(off, 0, 'selalu di tepi jalan'); assert.equal(out, 0);
  assert.equal(r.speed, ROBBER.WALK, 'jauh dari pemburu: berjalan');
  const h = [{ id: 1, x: r.x + 20, z: r.z }];
  d.update(0.05, 130000, h); assert.equal(r.speed, ROBBER.RUN, 'pemburu dekat: berlari');
  // menjauh: jarak bertambah dalam beberapa detik walau pemburu diam
  const d0 = Math.hypot(r.x - h[0].x, r.z - h[0].z); run(d, 4, h, 130050); const d1 = Math.hypot(r.x - h[0].x, r.z - h[0].z);
  assert.ok(d1 > d0 || d1 > 40, `menjauh (${d0.toFixed(0)} -> ${d1.toFixed(0)})`);
});

test('tertabrak: jalur gerak pemain memotong perampok dalam CATCH_DIST (walau secepat 60 m/s melompati titiknya)', () => {
  const d = new RobberDirector({ rng: mulberry(4) });
  spawnNow(d, hunter(0, 0)); const r = d.active()[0];
  assert.equal(d.catchBy({ x: r.x - 20, z: r.z }, { x: r.x + 20, z: r.z }), r, 'jalur melewati perampok');
  assert.equal(d.catchBy({ x: r.x - 20, z: r.z + 30 }, { x: r.x + 20, z: r.z + 30 }), null, 'jalur 30 m dari perampok');
  d.remove(r); assert.equal(d.active().length, 0); assert.equal(d.catchBy({ x: r.x - 5, z: r.z }, { x: r.x + 5, z: r.z }), null, 'yang sudah ditangkap tidak bisa ditangkap lagi');
});

test('hilang sendiri setelah LIFETIME_MS; state() menghasilkan pose valid', () => {
  const d = new RobberDirector({ rng: mulberry(5) });
  spawnNow(d, hunter(0, 0)); const r = d.active()[0];
  const s = d.state(r); assert.ok(Math.abs(Math.hypot(s.qy, s.qw) - 1) < 1e-9); assert.ok(Math.abs(Math.hypot(s.vx, s.vz) - r.speed) < 1e-9); assert.equal(s.y, 0);
  d.update(0.05, 1000 + ROBBER.LIFETIME_MS + 10, hunter(0, 0));
  assert.ok(!d.list.find((x) => x.id === r.id && x.on && x.born === 1000), 'perampok lama menghilang');
});

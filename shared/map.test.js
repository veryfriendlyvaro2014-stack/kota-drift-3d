import test from 'node:test';
import assert from 'node:assert/strict';
import { HALF_BLOCKS, CORE_HALF, P, RW, E, WALL, BLOCKS_PER_SIDE, ROAD_CENTERS } from './map.js';
import { CITY_LIMIT, MAX_PLAYERS, SPAWNS, PROTOCOL_VERSION } from './constants.js';
import { RACE, gridPos } from './race.js';

test('peta 11x11 blok; inti 7x7 dipertahankan dan masuk di dalamnya', () => {
  assert.equal(HALF_BLOCKS, 5);
  assert.equal(BLOCKS_PER_SIDE, 11);
  assert.equal(CORE_HALF, 3);
  assert.ok(CORE_HALF <= HALF_BLOCKS);
  assert.equal(E, 339);                                   // tepi luar jalan lingkar
  assert.equal(WALL, 382);
});

test('jalan: 2 x HALF_BLOCKS + 2 jalan simetris, di antara blok, tepi terluar = E', () => {
  assert.equal(ROAD_CENTERS.length, HALF_BLOCKS * 2 + 2);
  assert.deepEqual(ROAD_CENTERS, [...ROAD_CENTERS].sort((a, b) => a - b));
  ROAD_CENTERS.forEach((c, i) => assert.ok(Math.abs(c + ROAD_CENTERS[ROAD_CENTERS.length - 1 - i]) < 1e-9, 'simetris terhadap pusat'));
  for (let i = 1; i < ROAD_CENTERS.length; i++) assert.equal(ROAD_CENTERS[i] - ROAD_CENTERS[i - 1], P);
  assert.equal(ROAD_CENTERS.at(-1) + RW / 2, E);
  // pusat blok (bx * P) selalu tepat di antara dua jalan
  for (let b = -HALF_BLOCKS; b <= HALF_BLOCKS; b++) {
    const lo = ROAD_CENTERS.filter((c) => c < b * P).at(-1), hi = ROAD_CENTERS.find((c) => c > b * P);
    assert.equal(b * P - lo, P / 2); assert.equal(hi - b * P, P / 2);
  }
});

test('tembok di luar kota dan batas validasi server di luar tembok', () => {
  assert.ok(WALL > E, 'tembok di luar jalan lingkar');
  assert.ok(CITY_LIMIT > WALL, 'batas server harus di luar tembok, kalau tidak mobil sah di dekat tembok ditendang');
  assert.equal(CITY_LIMIT, WALL + 38);
});

test('spawn pemain berada di dalam kota, di jalan z = 26/34', () => {
  assert.equal(SPAWNS.length, MAX_PLAYERS);
  for (const [x, z] of SPAWNS) { assert.ok(Math.abs(x) < E && Math.abs(z) < E); assert.ok(z === 26 || z === 34); }
});

test('lintasan balapan: di jalan lingkar terluar, seluruh grid + finish di atas aspal', () => {
  assert.equal(RACE.TRACK_Z, -ROAD_CENTERS.at(-1), 'jalan lingkar utara terluar');
  assert.ok(ROAD_CENTERS.includes(RACE.TRACK_Z));
  assert.ok(RACE.FINISH_X > -E && RACE.START_X < E, 'garis start/finish di dalam panjang jalan');
  const length = RACE.START_X - RACE.FINISH_X;
  assert.ok(length > 500 && length < 700, `panjang lomba ${length} m`);
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const [x, z] = gridPos(i);
    assert.ok(x < E - 5 && x >= RACE.START_X, `slot ${i}: x=${x}`);
    assert.ok(Math.abs(z - RACE.TRACK_Z) <= RW / 2 - 1.5, `slot ${i}: di dalam lebar jalan`);
  }
  // lomba maksimal 30 detik cukup untuk mobil standar (puncak 66 m/s) menempuh lintasan
  assert.ok(length / 30 < 66, 'rata-rata yang dibutuhkan lebih kecil dari kecepatan puncak mobil standar');
});

test('versi protokol dinaikkan setelah layout kota berubah (client lama ditolak, bukan salah posisi)', () => {
  assert.ok(PROTOCOL_VERSION >= 2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS, CAR_BY_ID, DEFAULT_CAR, buyCar, selectCar, sanitizeCars, carAt } from './cars.js';
import { createSave, sanitizeSave, computeStats, estimateTopKmh } from './shop.js';

test('katalog: mobil awal gratis, sisanya 1000/2000/3000 dan makin kuat', () => {
  assert.equal(CARS[0].id, DEFAULT_CAR); assert.equal(CARS[0].price, 0);
  assert.deepEqual(CARS.slice(1).map((c) => c.price), [1000, 2000, 3000]);
  for (let i = 1; i < CARS.length; i++) for (const k of ['power', 'grip', 'steer']) assert.ok(CARS[i].stats[k] > CARS[i - 1].stats[k], `${CARS[i].id}.${k} naik`);
  assert.equal(new Set(CARS.map((c) => c.id)).size, CARS.length);
});

test('save baru: hanya mobil awal, terpilih', () => {
  const s = createSave();
  assert.deepEqual(s.cars, [DEFAULT_CAR]); assert.equal(s.car, DEFAULT_CAR);
});

test('beli mobil: koin berkurang, tidak bisa dobel, tidak bisa kalau kurang', () => {
  const s = createSave(); s.coins = 1500;
  assert.equal(buyCar(s, 'gtr').reason, 'poor'); assert.equal(s.coins, 1500);
  assert.equal(buyCar(s, 'coupe').ok, true); assert.equal(s.coins, 500);
  assert.equal(buyCar(s, 'coupe').reason, 'owned'); assert.equal(buyCar(s, 'nope').reason, 'unknown');
  assert.equal(buyCar(s, DEFAULT_CAR).reason, 'owned');
});

test('pilih mobil hanya yang dimiliki', () => {
  const s = createSave(); s.coins = 5000;
  assert.equal(selectCar(s, 'muscle').reason, 'notowned'); assert.equal(s.car, DEFAULT_CAR);
  buyCar(s, 'muscle'); assert.equal(selectCar(s, 'muscle').ok, true); assert.equal(s.car, 'muscle');
  assert.equal(selectCar(s, 'x').reason, 'unknown');
});

test('sanitize: data rusak/curang dibersihkan', () => {
  assert.deepEqual(sanitizeCars(null), { cars: [DEFAULT_CAR], car: DEFAULT_CAR });
  assert.deepEqual(sanitizeCars({ cars: ['gtr', 'hack', 5], car: 'muscle' }), { cars: [DEFAULT_CAR, 'gtr'], car: DEFAULT_CAR });   // muscle tak dimiliki
  assert.equal(sanitizeCars({ cars: ['gtr'], car: 'gtr' }).car, 'gtr');
  const s = sanitizeSave({ v: 2, coins: 10, cars: ['coupe'], car: 'coupe' });
  assert.equal(s.car, 'coupe'); assert.equal(s.coins, 10);
  assert.deepEqual(sanitizeSave({ v: 2, coins: 10 }).cars, [DEFAULT_CAR]);   // save lama otomatis valid
});

test('stat mobil: mobil awal netral; lebih mahal = lebih kencang & akurat; part ikut dikalikan', () => {
  const l = createSave().equipped;
  const base = computeStats(l);
  assert.equal(base.power, 1); assert.equal(base.grip, 1); assert.equal(base.steer, 1);
  assert.deepEqual(computeStats(l, 'nope'), base);
  const tops = CARS.map((c) => estimateTopKmh(computeStats(l, c.id)));
  for (let i = 1; i < tops.length; i++) assert.ok(tops[i] > tops[i - 1]);
  const withEngine = computeStats({ ...l, engine: 'en-3' }, 'gtr');
  assert.ok(Math.abs(withEngine.power - CAR_BY_ID.gtr.stats.power * 1.45) < 1e-9);
});

test('carAt: indeks di luar jangkauan jatuh ke mobil awal', () => {
  assert.equal(carAt(-1).id, DEFAULT_CAR); assert.equal(carAt(99).id, DEFAULT_CAR); assert.equal(carAt(2).id, 'muscle'); assert.equal(carAt('1').id, DEFAULT_CAR);
});

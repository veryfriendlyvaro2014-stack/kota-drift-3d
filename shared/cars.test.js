import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS, CAR_BY_ID, DEFAULT_CAR, buyCar, selectCar, sanitizeCars, carAt } from './cars.js';
import { createSave, sanitizeSave, computeStats, estimateTopKmh } from './shop.js';

test('katalog: mobil awal gratis, yang dijual 1000/2000/3000, dan makin kuat; F40 = hadiah misi', () => {
  assert.equal(CARS[0].id, DEFAULT_CAR); assert.equal(CARS[0].price, 0);
  assert.deepEqual(CARS.filter((c) => !c.reward).slice(1).map((c) => c.price), [1000, 2000, 3000]);
  assert.deepEqual(CARS.filter((c) => c.reward).map((c) => [c.id, c.reward, !!c.noSkin, !!c.cleanParts]), [['f40', 'granny', true, true]]);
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

test('downforce: dibagi per sumbu menurut lokasi part, ditambah bawaan mobil', async () => {
  const { downforceAt, gripFromDown, inducedDrag, DOWNFORCE_CAP } = await import('./shop.js');
  const l = createSave().equipped;
  const base = computeStats(l);
  assert.equal(base.down, 1); assert.equal(base.downF, 0.5); assert.equal(base.downR, 0.5);
  const wing = computeStats({ ...l, spoiler: 'sp-ultra' });          // belakang
  assert.ok(wing.downR > wing.downF); assert.ok(Math.abs(wing.down - (wing.downF + wing.downR)) < 1e-9);
  const split = computeStats({ ...l, front: 'fr-split' });           // depan
  assert.ok(split.downF > split.downR);
  const skirt = computeStats({ ...l, skirts: 'sk-carbon' });         // rata
  assert.equal(skirt.downF, skirt.downR);
  assert.ok(computeStats(l, 'gtr').down > computeStats(l, 'coupe').down);
  // gaya: nol saat diam, naik dengan kecepatan, dibagi sesuai sumbu, dibatasi
  assert.equal(downforceAt(0, wing).total, 0);
  const a = downforceAt(40, wing), b = downforceAt(80, wing);
  assert.ok(b.total > a.total * 3.9 && a.rear > a.front);
  assert.ok(Math.abs(a.front + a.rear - a.total) < 1e-9);
  assert.ok(downforceAt(1000, wing).total <= DOWNFORCE_CAP + 1e-9);
  assert.ok(Math.abs(downforceAt(60, split).front - downforceAt(60, split).total * split.downF / split.down) < 1e-9);
  // cengkeraman dari downforce: tidak ada saat diam, ada di kecepatan tinggi
  assert.equal(gripFromDown(0), 1); assert.ok(gripFromDown(4000) > 1.3);
  assert.equal(inducedDrag(base), 1); assert.ok(inducedDrag(wing) > 1);
});

import { selectSkin, grantSkin, skinAllowed } from './skins.js';
import { ITEM_BY_ID } from './shop.js';

test('F40: tidak bisa dibeli (hadiah misi), tapi bisa dipakai bila dimiliki', () => {
  const s = createSave(); s.coins = 1e9;
  assert.deepEqual(buyCar(s, 'f40'), { ok: false, reason: 'reward' }); assert.equal(s.coins, 1e9); assert.ok(!s.cars.includes('f40'));
  assert.equal(selectCar(s, 'f40').reason, 'notowned');
  s.cars.push('f40'); assert.equal(buyCar(s, 'f40').reason, 'owned'); assert.equal(selectCar(s, 'f40').ok, true); assert.equal(s.car, 'f40');
});

test('F40: skin polisi tidak bisa dipasang; pindah ke F40 melepas skin; save berskin+F40 dibersihkan', () => {
  const s = createSave(); grantSkin(s, 'police'); s.cars.push('f40', 'gtr');
  assert.equal(selectSkin(s, 'police').ok, true); assert.equal(s.skin, 'police');
  assert.equal(selectCar(s, 'f40').ok, true); assert.equal(s.skin, null, 'skin dilepas saat pindah ke F40');
  assert.deepEqual(selectSkin(s, 'police'), { ok: false, reason: 'nocar' }); assert.equal(s.skin, null);
  assert.equal(selectSkin(s, null).ok, true);   // melepas tetap boleh
  assert.equal(selectCar(s, 'gtr').ok, true); assert.equal(selectSkin(s, 'police').ok, true);   // mobil lain tetap bisa
  assert.equal(skinAllowed('f40'), false); assert.equal(skinAllowed('gtr'), true); assert.equal(skinAllowed('kota'), true);
  const dirty = sanitizeSave({ v: 2, coins: 5, cars: ['f40'], car: 'f40', skins: ['police'], skin: 'police' });
  assert.equal(dirty.car, 'f40'); assert.equal(dirty.skin, null); assert.deepEqual(dirty.skins, ['police']);
});

test('F40: part tetap menambah performa tetapi efek visual api knalpot dimatikan (mobil lain tidak berubah)', () => {
  const l = { ...createSave().equipped, exhaust: 'ex-hyper', engine: 'en-3' };
  const f = computeStats(l, 'f40'), g = computeStats(l, 'gtr'), stock = computeStats(createSave().equipped, 'f40');
  assert.equal(f.flame, 0, 'tanpa api di F40'); assert.equal(g.flame, 3, 'GTR tetap berapi');
  assert.ok(f.power > stock.power * 1.4, 'tenaga part tetap berlaku'); assert.ok(estimateTopKmh(f) > estimateTopKmh(stock), 'kecepatan naik karena part');
  assert.equal(f.tone, 3, 'suara tetap');
  assert.ok(ITEM_BY_ID['ex-hyper'].fx.flame === 3, 'data part tidak diubah');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ITEMS, SLOTS, ITEM_BY_ID, itemsOf, createSave, sanitizeSave, buy, equip, owns,
  createEarner, earn, computeStats, estimateTopKmh, COIN_SPEED_KMH, START_COINS, SAVE_VERSION,
} from './shop.js';

test('katalog: id unik, slot valid, harga bulat, part bawaan gratis', () => {
  assert.equal(new Set(ITEMS.map((i) => i.id)).size, ITEMS.length);
  const slotIds = new Set(SLOTS.map((s) => s.id));
  for (const i of ITEMS) {
    assert.ok(slotIds.has(i.slot), `${i.id}: slot ${i.slot}`);
    assert.ok(Number.isInteger(i.price) && i.price >= 0, `${i.id}: harga`);
    assert.ok(i.name && i.desc, `${i.id}: nama/deskripsi`);
  }
  for (const s of SLOTS) {
    if (s.stock) { assert.equal(ITEM_BY_ID[s.stock].price, 0); assert.equal(ITEM_BY_ID[s.stock].slot, s.id); }
    assert.ok(itemsOf(s.id).length >= 2, `slot ${s.id} perlu pilihan`);
  }
  // harga beragam & part lebih kuat lebih mahal dalam satu slot mesin
  const eng = itemsOf('engine').map((i) => i.price);
  assert.deepEqual([...eng].sort((a, b) => a - b), eng);
  assert.ok(new Set(ITEMS.map((i) => i.price)).size > 10);
});

test('modal awal: save baru mulai dengan 100 koin', () => {
  assert.equal(START_COINS, 100);
  const s = createSave();
  assert.equal(s.coins, 100);
  assert.equal(s.total, 0);
  assert.equal(s.v, SAVE_VERSION);
  assert.equal(sanitizeSave(null).coins, 100);          // belum ada data tersimpan
  assert.equal(sanitizeSave('rusak').coins, 100);
  // cukup untuk satu part murah, tidak cukup untuk yang mahal
  assert.deepEqual(buy(s, 'ex-sport'), { ok: true });
  assert.equal(s.coins, 40);
  assert.equal(buy(createSave(), 'en-3').reason, 'poor');
});

test('migrasi: pemain lama (save v1) dapat bonus 100 koin sekali saja', () => {
  const v1 = { v: 1, coins: 37, total: 37, owned: ['ex-sport'], equipped: { exhaust: 'ex-sport' } };
  const m = sanitizeSave(v1);
  assert.equal(m.coins, 137);
  assert.equal(m.total, 37);                             // bonus bukan hasil ngebut
  assert.equal(m.v, SAVE_VERSION);
  assert.equal(m.equipped.exhaust, 'ex-sport');         // part lama tetap
  const again = sanitizeSave(m);                         // dimuat ulang: tidak dapat bonus lagi
  assert.equal(again.coins, 137);
  assert.equal(sanitizeSave({ coins: 50 }).coins, 150); // tanpa versi = save lama
  assert.equal(sanitizeSave({ v: 2, coins: 50 }).coins, 50);
});

test('koin: 1 detik di atas 100 km/jam = 1 koin, di bawah itu tidak', () => {
  const save = createSave(), e = createEarner(); save.coins = 0;
  let got = 0;
  for (let i = 0; i < 60; i++) got += earn(e, save, 1 / 60, 150);         // tepat 1 detik di 150 km/h
  assert.equal(got, 1);
  assert.equal(save.coins, 1);
  for (let i = 0; i < 600; i++) earn(e, save, 1 / 60, 99.9);             // 10 detik di bawah batas
  for (let i = 0; i < 600; i++) earn(e, save, 1 / 60, COIN_SPEED_KMH);   // tepat 100 tidak dihitung
  assert.equal(save.coins, 1);
  for (let i = 0; i < 300; i++) earn(e, save, 1 / 60, 220);              // 5 detik lagi
  assert.equal(save.coins, 6);
  assert.equal(save.total, 6);
});

test('koin: detik di atas 100 terakumulasi walau terputus-putus', () => {
  const save = createSave(), e = createEarner(); save.coins = 0;
  for (let r = 0; r < 4; r++) { for (let i = 0; i < 30; i++) earn(e, save, 1 / 60, 140); for (let i = 0; i < 120; i++) earn(e, save, 1 / 60, 60); }
  assert.equal(save.coins, 2);   // 4 x 0,5 detik
});

test('koin: dt tidak valid atau terlalu besar tidak menghasilkan koin berlebih', () => {
  const save = createSave(), e = createEarner(); save.coins = 0;
  assert.equal(earn(e, save, 0, 200), 0);
  assert.equal(earn(e, save, -1, 200), 0);
  assert.equal(earn(e, save, NaN, 200), 0);
  assert.equal(earn(e, save, 60, 200), 0);    // tab di-background 60 detik: maksimum 0,25 dtk
  assert.equal(save.coins, 0);
});

test('beli: harga dipotong, tidak bisa beli dua kali, tidak bisa beli bila kurang', () => {
  const s = createSave(); s.coins = 200;
  assert.deepEqual(buy(s, 'ex-racing'), { ok: true });
  assert.equal(s.coins, 20);
  assert.ok(owns(s, 'ex-racing'));
  assert.equal(buy(s, 'ex-racing').reason, 'owned');
  const poor = buy(s, 'en-3');
  assert.equal(poor.ok, false); assert.equal(poor.reason, 'poor'); assert.equal(poor.need, 930);
  assert.equal(s.coins, 20);
  assert.equal(buy(s, 'tidak-ada').reason, 'unknown');
});

test('pasang: hanya part milik sendiri & sesuai slot; copot hanya slot tanpa bawaan', () => {
  const s = createSave(); s.coins = 500;
  assert.equal(equip(s, 'exhaust', 'ex-racing').reason, 'notowned');
  buy(s, 'ex-racing'); buy(s, 'fr-sport');
  assert.deepEqual(equip(s, 'exhaust', 'ex-racing'), { ok: true });
  assert.equal(s.equipped.exhaust, 'ex-racing');
  assert.equal(equip(s, 'engine', 'ex-racing').reason, 'mismatch');
  assert.equal(equip(s, 'front', 'fr-sport').ok, true);
  assert.equal(equip(s, 'front', null).ok, true);
  assert.equal(s.equipped.front, null);
  assert.equal(equip(s, 'exhaust', null).reason, 'required');      // knalpot tidak boleh kosong
  assert.equal(equip(s, 'exhaust', 'ex-stock').ok, true);          // kembali ke bawaan
  assert.equal(equip(s, 'sayap', 'x').reason, 'slot');
});

test('statistik loadout: standar = netral, part menumpuk, api = nilai tertinggi', () => {
  const base = computeStats(createSave().equipped);
  assert.deepEqual(base, { power: 1, accel: 1, drag: 1, down: 1, flame: 0, tone: 0 });
  const eq = { ...createSave().equipped, exhaust: 'ex-hyper', engine: 'en-3', gearbox: 'gb-3', front: 'fr-carbon', spoiler: 'sp-ultra' };
  const s = computeStats(eq);
  assert.ok(Math.abs(s.power - 1.18 * 1.45) < 1e-9);
  assert.ok(Math.abs(s.accel - 1.18) < 1e-9);
  assert.ok(Math.abs(s.drag - 0.84 * 0.98 * 1.04) < 1e-9);
  assert.ok(Math.abs(s.down - (1 + 0.28 + 0.4)) < 1e-9);
  assert.equal(s.flame, 3);
  assert.equal(s.tone, 3);
  assert.ok(estimateTopKmh(s) > estimateTopKmh(base));
  assert.ok(computeStats({ ...createSave().equipped, engine: 'en-1' }).power < computeStats({ ...createSave().equipped, engine: 'en-3' }).power);
});

test('sanitize: data rusak/curang dibersihkan, part bawaan selalu ada', () => {
  assert.deepEqual(sanitizeSave(null), createSave());
  assert.deepEqual(sanitizeSave('x'), createSave());
  const dirty = sanitizeSave({
    v: 2, coins: -5, total: 'abc', owned: ['ex-racing', 'palsu', 42, 'ex-racing'], equipped: { exhaust: 'en-3', engine: 'en-1', front: 'fr-sport', spoiler: null },
  });
  assert.equal(dirty.coins, 0);
  assert.deepEqual(dirty.owned.filter((i) => i === 'ex-racing').length, 1);
  assert.ok(!dirty.owned.includes('palsu'));
  assert.ok(dirty.owned.includes('ex-stock') && dirty.owned.includes('en-stock') && dirty.owned.includes('gb-stock'));
  assert.equal(dirty.equipped.exhaust, 'ex-stock');   // part slot lain ditolak
  assert.equal(dirty.equipped.engine, 'en-stock');    // en-1 tidak dimiliki
  assert.equal(dirty.equipped.front, null);           // fr-sport tidak dimiliki
  const ok = sanitizeSave({ v: 2, coins: 120.9, total: 300, owned: ['en-1'], equipped: { engine: 'en-1' } });
  assert.equal(ok.coins, 120); assert.equal(ok.total, 300); assert.equal(ok.equipped.engine, 'en-1');
  assert.equal(sanitizeSave({ v: 2, coins: 5e20 }).coins, 1e9);
  assert.equal(sanitizeSave({ coins: 5e20 }).coins, 1e9);   // bonus migrasi tidak melewati batas atas
});

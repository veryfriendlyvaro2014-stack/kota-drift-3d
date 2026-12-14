import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ITEMS, SLOTS, ITEM_BY_ID, itemsOf, createSave, sanitizeSave, buy, equip, owns,
  createEarner, earn, computeStats, estimateTopKmh, COIN_SPEED_KMH, START_COINS, SAVE_VERSION, coinRate, unlock, isUnlocked, isGated, SIM_MAX_SPEED, DOWNFORCE_CAP,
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
  for (let i = 0; i < 300; i++) earn(e, save, 1 / 60, 180);              // 5 detik lagi (di bawah 200: tetap 1/dtk)
  assert.equal(save.coins, 6);
  assert.equal(save.total, 6);
});

test('laju koin per tingkat kecepatan: <=100 nol, >100 satu, >200 tiga', () => {
  assert.equal(coinRate(0), 0);
  assert.equal(coinRate(100), 0);
  assert.equal(coinRate(100.1), 1);
  assert.equal(coinRate(199.9), 1);
  assert.equal(coinRate(200), 1);        // tepat 200 belum naik tingkat (harus di atas)
  assert.equal(coinRate(200.1), 3);
  assert.equal(coinRate(343), 3);
  assert.equal(coinRate(NaN), 0);
});

test('koin: di atas 200 km/jam dapat 3 koin per detik', () => {
  const save = createSave(), e = createEarner(); save.coins = 0;
  for (let i = 0; i < 60; i++) earn(e, save, 1 / 60, 250);            // 1 detik di 250 km/h
  assert.equal(save.coins, 3);
  for (let i = 0; i < 60 * 4; i++) earn(e, save, 1 / 60, 320);        // 4 detik lagi
  assert.equal(save.coins, 15);
  assert.equal(save.total, 15);
});

test('koin: campuran 150 km/h (1/dtk) dan 220 km/h (3/dtk) dijumlahkan', () => {
  const save = createSave(), e = createEarner(); save.coins = 0;
  for (let i = 0; i < 60 * 5; i++) earn(e, save, 1 / 60, 150);        // 5 detik x 1
  for (let i = 0; i < 60 * 5; i++) earn(e, save, 1 / 60, 220);        // 5 detik x 3
  for (let i = 0; i < 60 * 5; i++) earn(e, save, 1 / 60, 90);         // di bawah batas
  assert.equal(save.coins, 5 + 15);
});

test('koin: pecahan terakumulasi lintas tingkat tanpa hilang', () => {
  const save = createSave(), e = createEarner(); save.coins = 0;
  for (let i = 0; i < 20; i++) earn(e, save, 1 / 60, 250);            // 1/3 detik x 3 = 1 koin
  assert.equal(save.coins, 1);
  for (let i = 0; i < 10; i++) earn(e, save, 1 / 60, 130);            // 1/6 detik x 1 = 0,167
  for (let i = 0; i < 10; i++) earn(e, save, 1 / 60, 250);            // 0,5 koin -> total pecahan 0,667
  assert.equal(save.coins, 1);
  for (let i = 0; i < 6; i++) earn(e, save, 1 / 60, 250);             // +0,3 -> 0,967: belum 1
  assert.equal(save.coins, 1);
  earn(e, save, 1 / 60, 250);                                          // +0,05 -> lewat 1
  assert.equal(save.coins, 2);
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

test('Knalpot Tank: 90.000 koin, bergerbang, ~1000 km/jam, di bawah batas simulasi', () => {
  const it = ITEM_BY_ID['ex-tank'];
  assert.equal(it.price, 90000);
  assert.equal(it.slot, 'exhaust');
  assert.ok(it.gated && isGated('ex-tank'));
  assert.ok(!isGated('ex-hyper') && !isGated('tidak-ada'));
  const stats = computeStats({ ...createSave().equipped, exhaust: 'ex-tank' });
  assert.equal(stats.thrust, 33000);
  assert.equal(stats.flame, 4);
  const top = estimateTopKmh(stats);
  assert.ok(top >= 980 && top <= 1030, `perkiraan top speed Tank = ${top} km/jam`);
  assert.ok(top > 3 * estimateTopKmh(computeStats(createSave().equipped)), 'jauh di atas mobil standar');
  assert.ok(SIM_MAX_SPEED * 3.6 >= 1000, 'batas simulasi memungkinkan 1000 km/jam');
  assert.ok(SIM_MAX_SPEED < 327, 'di bawah batas int16 cm/s pada protokol');
  // batas downforce harus di bawah kapasitas suspensi (4 x 22.800 N/m x 0,32 m ~ 29 kN) dikurangi berat mobil (600 kg x 12 m/s2 = 7,2 kN)
  assert.ok(DOWNFORCE_CAP > 0 && DOWNFORCE_CAP <= 10000, 'di atas ~10.000 N mobil jatuh-bangun pada simulasi');
  // mobil standar tidak pernah menyentuh batas ini pada top speed-nya (0,35 x 66^2 = 1,5 kN)
  assert.ok(0.35 * 1 * 66 ** 2 < DOWNFORCE_CAP);
  for (const other of ITEMS.filter((i) => i.id !== 'ex-tank')) assert.ok(!other.gated, `${other.id} tidak bergerbang`);
  assert.ok(estimateTopKmh(computeStats({ ...createSave().equipped, exhaust: 'ex-hyper', engine: 'en-3', gearbox: 'gb-3' })) < 700, 'tanpa Tank tetap jauh di bawah 1000');
});

test('part bergerbang: tidak bisa dibeli sebelum kode, walau koin cukup; sesudahnya normal', () => {
  const s = createSave(); s.coins = 95000;
  assert.equal(isUnlocked(s, 'ex-tank'), false);
  assert.deepEqual(buy(s, 'ex-tank'), { ok: false, reason: 'locked' });
  assert.equal(s.coins, 95000);                               // koin tidak terpotong
  assert.ok(!owns(s, 'ex-tank'));
  assert.deepEqual(unlock(s, 'ex-tank'), { ok: true });
  assert.ok(isUnlocked(s, 'ex-tank'));
  assert.deepEqual(unlock(s, 'ex-tank'), { ok: true });       // idempoten
  assert.equal(s.unlocked.length, 1);
  assert.equal(buy(createSave(), 'ex-tank').reason, 'locked');
  const poor = createSave(); poor.coins = 89999; unlock(poor, 'ex-tank');
  assert.deepEqual(buy(poor, 'ex-tank'), { ok: false, reason: 'poor', need: 1 });   // kode saja tidak cukup: tetap 90.000
  assert.deepEqual(buy(s, 'ex-tank'), { ok: true });
  assert.equal(s.coins, 5000);
  assert.equal(equip(s, 'exhaust', 'ex-tank').ok, true);
});

test('unlock: hanya part bergerbang yang bisa dibuka; data simpanan dibersihkan', () => {
  const s = createSave();
  assert.deepEqual(unlock(s, 'ex-sport'), { ok: false, reason: 'not-gated' });
  assert.deepEqual(unlock(s, 'palsu'), { ok: false, reason: 'not-gated' });
  assert.equal(isUnlocked(s, 'ex-sport'), true);              // part biasa selalu "terbuka"
  assert.deepEqual(s.unlocked, []);
  const dirty = sanitizeSave({ v: 2, unlocked: ['ex-tank', 'ex-tank', 'ex-sport', 'palsu', 5, null] });
  assert.deepEqual(dirty.unlocked, ['ex-tank']);
  assert.deepEqual(sanitizeSave({ v: 2, unlocked: 'x' }).unlocked, []);
  assert.deepEqual(sanitizeSave(null).unlocked, []);
  const roundtrip = sanitizeSave(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(roundtrip.unlocked, []);
});

test('statistik loadout: standar = netral, part menumpuk, api = nilai tertinggi', () => {
  const base = computeStats(createSave().equipped);
  assert.deepEqual(base, { power: 1, accel: 1, drag: 1, down: 1, thrust: 0, flame: 0, tone: 0, grip: 1, steer: 1, downF: 0.5, downR: 0.5 });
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

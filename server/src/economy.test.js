import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from './api.js';
import { createEconomy } from './economy.js';
import { createMailer } from './auth/mailer.js';
import { Tickets } from './auth/tickets.js';
import { UnlockBook, AttemptLimiter } from './unlock.js';
import * as profile from './auth/profile.js';
import { HAS_DB, makeTestDb } from './testdb.js';

const opts = { skip: HAS_DB ? false : 'TEST_DATABASE_URL tidak diisi' };
const P = 'rahasia-aman-1';

async function setup({ requireVerified = false } = {}) {
  const t = await makeTestDb();
  const tickets = new Tickets();
  const unlockLimit = new AttemptLimiter({ max: 3, windowMs: 600000 });
  const economy = createEconomy({ db: t.db, unlockBook: new UnlockBook('RAHASIA-KODE:ex-tank'), unlockLimit, tickets, requireVerified });
  const mailer = createMailer({ publicUrl: 'http://x.test', transport: { sendMail: async () => {} } });
  const app = createApp({ db: t.db, mailer, log: () => {}, health: () => ({ ok: true }), extend: economy });
  const server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let n = 0;
  const user = async (email = `u${++n}@b.co`) => {
    let cookie = '';
    const call = async (method, path, body) => {
      const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.1.0.${++n}`, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      let json = null; try { json = await res.json(); } catch { /* kosong */ }
      return { status: res.status, json };
    };
    const r = await call('POST', '/api/register', { email, password: P, name: 'Tes' });
    return { call, id: r.json.user.id };
  };
  const rawCall = (method, path, body) => fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { ...t, tickets, economy, user, rawCall, async stop() { app.close(); await new Promise((r) => server.close(r)); await t.drop(); } };
}

test('profil awal lewat /me: 100 koin, mobil awal, part bawaan', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    const me = await u.call('GET', '/api/me');
    assert.equal(me.json.profile.coins, 100); assert.equal(me.json.profile.car, 'kota'); assert.deepEqual(me.json.profile.cars, ['kota']);
    assert.equal(me.json.profile.equipped.exhaust, 'ex-stock'); assert.ok(me.json.profile.owned.includes('en-stock'));
    assert.equal(me.json.color, 0); assert.equal(me.json.imported, false);
  } finally { await s.stop(); }
});

test('beli part: koin kurang ditolak (dengan kekurangan), lalu berhasil setelah kredit; pasang & copot; saldo persisten', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    const poor = await u.call('POST', '/api/shop/buy', { id: 'ex-racing' });   // 180 koin, punya 100
    assert.equal(poor.status, 400); assert.equal(poor.json.error, 'poor'); assert.equal(poor.json.need, 80);
    assert.equal(await profile.credit(s.db, u.id, 100), 200);
    const ok = await u.call('POST', '/api/shop/buy', { id: 'ex-racing' });
    assert.equal(ok.status, 200); assert.equal(ok.json.save.coins, 20); assert.ok(ok.json.save.owned.includes('ex-racing'));
    assert.equal((await u.call('POST', '/api/shop/buy', { id: 'ex-racing' })).json.error, 'owned');
    assert.equal((await u.call('POST', '/api/shop/buy', { id: 'tidak-ada' })).json.error, 'unknown');
    assert.equal((await u.call('POST', '/api/shop/equip', { slot: 'exhaust', id: 'ex-sport' })).json.error, 'notowned');
    assert.equal((await u.call('POST', '/api/shop/equip', { slot: 'exhaust', id: 'ex-racing' })).json.save.equipped.exhaust, 'ex-racing');
    assert.equal((await u.call('POST', '/api/shop/equip', { slot: 'spoiler', id: null })).status, 200);
    assert.equal((await u.call('POST', '/api/shop/equip', { slot: 'exhaust', id: null })).json.error, 'required');
    const me = (await u.call('GET', '/api/me')).json.profile;
    assert.equal(me.coins, 20); assert.equal(me.equipped.exhaust, 'ex-racing');
    assert.equal((await s.db.query('SELECT version FROM profiles')).rows[0].version > 0, true);
  } finally { await s.stop(); }
});

test('beli bersamaan: hanya satu yang berhasil, koin tidak negatif/ganda', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    await profile.credit(s.db, u.id, 400);   // 500 koin: cukup untuk SATU Stage 1 Turbo (150)... dan 3 kali = 450, jadi pakai item 400
    const rs = await Promise.all(Array.from({ length: 6 }, () => u.call('POST', '/api/shop/buy', { id: 'en-2' })));   // 400 koin
    assert.equal(rs.filter((r) => r.status === 200).length, 1);
    assert.deepEqual([...new Set(rs.filter((r) => r.status !== 200).map((r) => r.json.error))].sort(), ['owned', 'poor'].filter((e) => rs.some((r) => r.json.error === e)));
    assert.equal((await u.call('GET', '/api/me')).json.profile.coins, 100);
  } finally { await s.stop(); }
});

test('mobil: beli/pilih, tidak bisa pilih yang belum dimiliki, tidak bisa beli yang tak terjangkau', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    assert.equal((await u.call('POST', '/api/cars/buy', { id: 'coupe' })).json.error, 'poor');
    assert.equal((await u.call('POST', '/api/cars/select', { id: 'coupe' })).json.error, 'notowned');
    await profile.credit(s.db, u.id, 1000);
    const b = await u.call('POST', '/api/cars/buy', { id: 'coupe' }); assert.equal(b.status, 200); assert.equal(b.json.save.coins, 100);
    assert.equal((await u.call('POST', '/api/cars/select', { id: 'coupe' })).json.save.car, 'coupe');
    assert.equal((await u.call('POST', '/api/cars/buy', { id: 'coupe' })).json.error, 'owned');
    assert.equal((await u.call('POST', '/api/cars/select', { id: { x: 1 } })).status, 400);
  } finally { await s.stop(); }
});

test('kode akses: salah ditolak & dibatasi, benar membuka part; beli Tank tetap butuh koin', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    assert.equal((await u.call('POST', '/api/shop/buy', { id: 'ex-tank' })).json.error, 'locked');
    for (let i = 0; i < 3; i++) assert.equal((await u.call('POST', '/api/shop/unlock', { code: 'salah' + i })).json.error, 'invalid_code');
    assert.equal((await u.call('POST', '/api/shop/unlock', { code: 'RAHASIA-KODE' })).status, 429, 'dibatasi');
    const v = await s.user();
    const ok = await v.call('POST', '/api/shop/unlock', { code: 'RAHASIA-KODE' });
    assert.equal(ok.status, 200); assert.equal(ok.json.item, 'ex-tank'); assert.ok(ok.json.save.unlocked.includes('ex-tank'));
    assert.equal((await v.call('POST', '/api/shop/buy', { id: 'ex-tank' })).json.error, 'poor');
    await profile.credit(s.db, v.id, 90000);
    assert.equal((await v.call('POST', '/api/shop/buy', { id: 'ex-tank' })).status, 200);
  } finally { await s.stop(); }
});

test('impor localStorage sekali: disanitasi, tanpa kode akses/part bergerbang, koin dibatasi, tidak bisa dua kali', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    const save = { v: 2, coins: 9_999_999, total: 5000, owned: ['ex-stock', 'en-2', 'ex-tank', 'hack'], unlocked: ['ex-tank'], cars: ['gtr', 'x'], car: 'gtr', equipped: { engine: 'en-2', exhaust: 'ex-tank', spoiler: 'sp-gt' } };
    const r = await u.call('POST', '/api/import', { save });
    assert.equal(r.status, 200);
    const sv = r.json.save;
    assert.equal(sv.coins, 100000, 'dibatasi'); assert.ok(sv.owned.includes('en-2')); assert.ok(!sv.owned.includes('ex-tank')); assert.ok(!sv.owned.includes('hack'));
    assert.deepEqual(sv.unlocked, []); assert.equal(sv.equipped.engine, 'en-2'); assert.equal(sv.equipped.exhaust, 'ex-stock'); assert.equal(sv.equipped.spoiler, null, 'part tak dimiliki tidak terpasang');
    assert.deepEqual(sv.cars.sort(), ['gtr', 'kota']); assert.equal(sv.car, 'gtr');
    assert.equal(r.json.refund, 90000);
    assert.equal((await u.call('POST', '/api/import', { save })).status, 409);
    assert.equal((await u.call('GET', '/api/me')).json.imported, true);
    assert.equal((await (await s.user()).call('POST', '/api/import', {})).status, 400);
    // impor kecil tidak mengurangi koin yang ada
    const w = await s.user(); await profile.credit(s.db, w.id, 400);
    assert.equal((await w.call('POST', '/api/import', { save: { v: 2, coins: 5 } })).json.save.coins, 500);
  } finally { await s.stop(); }
});

test('warna & tiket WebSocket: tiket memuat data dari DB, sekali pakai', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    assert.equal((await u.call('PATCH', '/api/profile', { color: 99 })).status, 400);
    assert.equal((await u.call('PATCH', '/api/profile', { color: 3 })).status, 200);
    await profile.credit(s.db, u.id, 1000); await u.call('POST', '/api/cars/buy', { id: 'coupe' }); await u.call('POST', '/api/cars/select', { id: 'coupe' });
    const { ticket } = (await u.call('POST', '/api/ws-ticket')).json;
    const info = s.tickets.redeem(ticket);
    assert.deepEqual({ userId: info.userId, name: info.name, color: info.color, car: info.car }, { userId: u.id, name: 'Tes', color: 3, car: 'coupe' });
    assert.equal(s.tickets.redeem(ticket), null, 'sekali pakai');
  } finally { await s.stop(); }
});

test('wajib verifikasi email: beli ditolak sampai terverifikasi, mendapat koin tetap boleh', opts, async () => {
  const s = await setup({ requireVerified: true });
  try {
    const u = await s.user();
    await profile.credit(s.db, u.id, 1000);
    assert.equal((await u.call('POST', '/api/shop/buy', { id: 'en-1' })).json.error, 'verify_required');
    assert.equal((await u.call('POST', '/api/cars/buy', { id: 'coupe' })).status, 403);
    assert.equal((await u.call('POST', '/api/shop/equip', { slot: 'engine', id: null })).json.error, 'required', 'pasang tidak butuh verifikasi');
    await s.db.query('UPDATE users SET email_verified = true');
    assert.equal((await u.call('POST', '/api/shop/buy', { id: 'en-1' })).status, 200);
  } finally { await s.stop(); }
});

test('tanpa login: semua endpoint ekonomi 401', opts, async () => {
  const s = await setup();
  try {
    for (const [m, p] of [['POST', '/api/shop/buy'], ['POST', '/api/shop/equip'], ['POST', '/api/cars/buy'], ['POST', '/api/cars/select'], ['POST', '/api/shop/unlock'], ['POST', '/api/import'], ['POST', '/api/ws-ticket'], ['PATCH', '/api/profile']]) {
      const r = await s.rawCall(m, p, {});
      assert.equal(r.status, 401, `${m} ${p}`);
    }
  } finally { await s.stop(); }
});

test('skin & misi polisi di DB: pakai skin butuh punya; selesai misi = +1000 koin + skin (sekali); tahap tersimpan; denda setengah koin', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    assert.equal((await u.call('POST', '/api/skin', { skin: 'police' })).json.error, 'notowned');
    // tahap tersimpan (tidak bisa kabur dari penjara dengan memutus koneksi)
    assert.equal((await profile.getProfile(s.db, u.id)).stage, null);
    await profile.setStage(s.db, u.id, 'jail'); assert.equal((await profile.getProfile(s.db, u.id)).stage, 'jail');
    assert.equal(await profile.setStage(s.db, u.id, 'hacker'), false, 'tahap tak dikenal ditolak');
    await profile.setStage(s.db, u.id, 'escape');
    // tiket membawa tahap, skin, dan status selesai
    const t1 = s.tickets.redeem((await u.call('POST', '/api/ws-ticket')).json.ticket);
    assert.deepEqual([t1.stage, t1.skin, t1.done], ['escape', null, false]);
    // denda: setengah koin dibulatkan ke bawah
    await profile.credit(s.db, u.id, 301);   // 401 koin
    const f = await profile.fine(s.db, u.id); assert.equal(f.fine, 200); assert.equal(f.coins, 201);
    assert.equal((await profile.fine(s.db, u.id)).coins, 101, 'denda lagi: 100 dari 201');
    // selesai misi
    const before = (await profile.getProfile(s.db, u.id)).save.coins;
    const c = await profile.completeQuest(s.db, u.id);
    assert.equal(c.first, true); assert.equal(c.coins, before + 1000); assert.deepEqual(c.save.skins, ['police']);
    assert.equal((await profile.getProfile(s.db, u.id)).stage, null, 'tahap dihapus');
    const c2 = await profile.completeQuest(s.db, u.id);
    assert.equal(c2.first, false); assert.equal(c2.coins, before + 1000, 'hadiah koin hanya sekali');
    // pakai / lepas skin lewat API; tiket memuatnya
    const on = await u.call('POST', '/api/skin', { skin: 'police' }); assert.equal(on.status, 200); assert.equal(on.json.save.skin, 'police');
    const t2 = s.tickets.redeem((await u.call('POST', '/api/ws-ticket')).json.ticket); assert.deepEqual([t2.skin, t2.done], ['police', true]);
    assert.equal((await u.call('GET', '/api/me')).json.profile.skin, 'police');
    assert.equal((await u.call('POST', '/api/skin', { skin: null })).json.save.skin, null);
    assert.equal((await u.call('POST', '/api/skin', { skin: { x: 1 } })).status, 400);
    // impor data lama tidak bisa menyuntik skin
    const w = await s.user();
    const imp = await w.call('POST', '/api/import', { save: { v: 2, coins: 10, skins: ['police'], skin: 'police' } });
    assert.deepEqual(imp.json.save.skins, [], 'skin tidak ikut diimpor');
  } finally { await s.stop(); }
});

test('admin: adminGrant memberi semua mobil/part (termasuk bergerbang)/skin dan mengisi koin tanpa menurunkan yang lebih besar', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    const sv = await profile.adminGrant(s.db, u.id);
    assert.equal(sv.coins, 1_000_000_000); assert.deepEqual([...sv.cars].sort(), ['coupe', 'f40', 'gtr', 'kota', 'muscle']); assert.deepEqual(sv.skins, ['police']);
    assert.ok(sv.owned.includes('ex-tank') && sv.unlocked.includes('ex-tank') && sv.owned.includes('en-3'));
    // koin tak terbatas: belanja besar & denda tidak mengurangi saldo (diisi ulang), dan sifat admin persisten
    await profile.credit(s.db, u.id, 5);
    const buy = await u.call('POST', '/api/shop/buy', { id: 'ex-tank' }); assert.equal(buy.json.error, 'owned');
    const f = await profile.fine(s.db, u.id); assert.equal(f.coins, 1_000_000_000, 'denda tidak berpengaruh');
    assert.equal((await profile.getProfile(s.db, u.id)).save.coins, 1_000_000_000);
    const w = await s.user(); await profile.credit(s.db, w.id, 10);
    assert.equal((await profile.fine(s.db, w.id)).coins, 55, 'akun biasa tetap kena denda (110 -> 55)');
  } finally { await s.stop(); }
});

test('misi perampok di DB: terima butuh Skin Polisi, hitung atomik, 10 -> ready, klaim sekali (+3000), tiket & /me memuat status', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    assert.equal(await profile.robberAccept(s.db, u.id), null, 'belum selesai misi polisi');
    assert.equal(await profile.robberCaught(s.db, u.id), null, 'belum menerima misi');
    await profile.completeQuest(s.db, u.id);   // dapat Skin Polisi
    const a = await profile.robberAccept(s.db, u.id); assert.deepEqual(a, { stage: 'active', n: 0, need: 10 });
    assert.equal(await profile.robberAccept(s.db, u.id), null, 'tidak bisa terima dua kali');
    assert.equal((await u.call('GET', '/api/me')).json.robber.stage, 'active');
    const t1 = s.tickets.redeem((await u.call('POST', '/api/ws-ticket')).json.ticket); assert.deepEqual([t1.rq, t1.rn], ['active', 0]);
    // tangkapan bersamaan: semuanya terhitung (UPDATE atomik)
    const rs = await Promise.all(Array.from({ length: 9 }, () => profile.robberCaught(s.db, u.id)));
    assert.equal(Math.max(...rs.map((r) => r.n)), 9); assert.ok(rs.every((r) => r.stage === 'active'));
    const ten = await profile.robberCaught(s.db, u.id); assert.deepEqual([ten.n, ten.stage], [10, 'ready']);
    assert.equal(await profile.robberCaught(s.db, u.id), null, 'setelah ready tidak menghitung lagi');
    const before = (await profile.getProfile(s.db, u.id)).save.coins;
    const claim = await profile.robberClaim(s.db, u.id); assert.equal(claim.coins, before + 3000); assert.equal(claim.robber.stage, 'done');
    assert.equal(await profile.robberClaim(s.db, u.id), null, 'klaim hanya sekali');
    const w = await s.user(); await profile.completeQuest(s.db, w.id);
    assert.equal(await profile.robberClaim(s.db, w.id), null, 'klaim tanpa menyelesaikan misi ditolak');
    assert.equal((await profile.getProfile(s.db, u.id)).robber.stage, 'done');
  } finally { await s.stop(); }
});

test('credit: saldo dibatasi 1.000.000.000 (hadiah admin besar tidak melewati batas), total_earned tetap bertambah', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    assert.equal(await profile.credit(s.db, u.id, 999_999_950), 1_000_000_000, 'dibatasi');
    assert.equal(await profile.credit(s.db, u.id, 500), 1_000_000_000, 'sudah penuh');
    assert.equal((await profile.getProfile(s.db, u.id)).save.coins, 1_000_000_000);
    const w = await s.user(); assert.equal(await profile.credit(s.db, w.id, 250), 350, 'normal tidak berubah');
  } finally { await s.stop(); }
});

test('misi Nenek & Kucing di DB: butuh polisi+perampok selesai, tahap berurutan & atomik, F40 masuk garasi sekali, skin lepas saat pakai F40, tidak bisa dibeli', opts, async () => {
  const s = await setup();
  try {
    const u = await s.user();
    assert.equal(await profile.grannyAccept(s.db, u.id), null, 'misi polisi belum selesai');
    await profile.completeQuest(s.db, u.id);
    assert.equal(await profile.grannyAccept(s.db, u.id), null, 'misi perampok belum selesai');
    await profile.robberAccept(s.db, u.id); for (let i = 0; i < 10; i++) await profile.robberCaught(s.db, u.id); await profile.robberClaim(s.db, u.id);
    assert.equal(await profile.grannyFound(s.db, u.id), null, 'belum menerima misi');
    assert.equal(await profile.grannyComplete(s.db, u.id), null, 'belum menerima misi');
    assert.deepEqual(await profile.grannyAccept(s.db, u.id), { stage: 'search' });
    assert.equal(await profile.grannyAccept(s.db, u.id), null, 'tidak bisa terima dua kali');
    assert.equal((await u.call('GET', '/api/me')).json.granny.stage, 'search');
    const t1 = s.tickets.redeem((await u.call('POST', '/api/ws-ticket')).json.ticket); assert.equal(t1.gq, 'search');
    assert.equal(await profile.grannyComplete(s.db, u.id), null, 'harus menemukan kucing dulu (tahap chase)');
    assert.equal((await profile.getProfile(s.db, u.id)).save.cars.includes('f40'), false);
    const found = await Promise.all([profile.grannyFound(s.db, u.id), profile.grannyFound(s.db, u.id)]);
    assert.equal(found.filter(Boolean).length, 1, 'ditemukan hanya sekali (atomik)');
    const done = await Promise.all([profile.grannyComplete(s.db, u.id), profile.grannyComplete(s.db, u.id)]);
    assert.equal(done.filter(Boolean).length, 1, 'hadiah hanya sekali (atomik)');
    const r = done.find(Boolean); assert.equal(r.granny.stage, 'done'); assert.deepEqual(r.save.cars.filter((c) => c === 'f40'), ['f40']);
    assert.equal((await profile.getProfile(s.db, u.id)).save.cars.filter((c) => c === 'f40').length, 1, 'tepat satu F40');
    assert.equal(await profile.grannyFound(s.db, u.id), null); assert.equal(await profile.grannyComplete(s.db, u.id), null);
    // API: F40 tidak bisa dibeli oleh yang belum punya; skin dilepas saat pakai F40 dan tidak bisa dipasang
    const w = await s.user(); await profile.adminGrant(s.db, w.id);   // admin: koin penuh, semua mobil... uji dengan akun tanpa F40 di bawah
    const x = await s.user(); await s.db.query('UPDATE profiles SET coins = 1000000 WHERE user_id = $1', [x.id]);
    const buy = await x.call('POST', '/api/cars/buy', { id: 'f40' }); assert.equal(buy.status === 200, false, 'tidak bisa dibeli'); assert.equal((await profile.getProfile(s.db, x.id)).save.cars.includes('f40'), false);
    assert.equal((await x.call('POST', '/api/cars/select', { id: 'f40' })).status === 200, false, 'belum punya');
    const sk = await u.call('POST', '/api/skin', { skin: 'police' }); assert.equal(sk.status, 200); assert.equal(sk.json.save.skin, 'police');
    const sel = await u.call('POST', '/api/cars/select', { id: 'f40' }); assert.equal(sel.status, 200); assert.equal(sel.json.save.car, 'f40'); assert.equal(sel.json.save.skin, null, 'skin dilepas');
    const again = await u.call('POST', '/api/skin', { skin: 'police' }); assert.equal(again.status === 200, false, 'F40 tidak bisa berskin'); assert.equal((await profile.getProfile(s.db, u.id)).save.skin, null);
    const t2 = s.tickets.redeem((await u.call('POST', '/api/ws-ticket')).json.ticket); assert.deepEqual([t2.car, t2.skin, t2.gq], ['f40', null, 'done']);
    assert.ok((await profile.getProfile(s.db, w.id)).save.cars.includes('f40'), 'admin mendapat semua mobil');
  } finally { await s.stop(); }
});

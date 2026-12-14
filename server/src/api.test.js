import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, COOKIE } from './api.js';
import { createMailer } from './auth/mailer.js';
import { HAS_DB, makeTestDb } from './testdb.js';

const opts = { skip: HAS_DB ? false : 'TEST_DATABASE_URL tidak diisi' };

async function setup() {
  const t = await makeTestDb();
  const mails = [];
  const mailer = createMailer({ publicUrl: 'http://x.test', transport: { sendMail: async (m) => mails.push(m) } });
  const app = createApp({ db: t.db, mailer, log: () => {}, health: () => ({ ok: true }) });
  const server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  // klien kecil dengan cookie jar
  const client = (ip = '1.1.1.1') => {
    let cookie = '';
    const call = async (method, path, body, headers = {}) => {
      const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      const sc = res.headers.get('set-cookie');
      if (sc) { const v = sc.split(';')[0]; cookie = v.endsWith('=') ? '' : v; }
      let json = null; try { json = await res.json(); } catch { /* tanpa body */ }
      return { status: res.status, json, headers: res.headers, setCookie: sc };
    };
    return { call, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
  };
  const tokenFrom = (mail, q) => decodeURIComponent(mail.text.match(new RegExp(`\\?${q}=([^\\s]+)`))[1]);
  return { ...t, base, mails, client, tokenFrom, async stop() { app.close(); await new Promise((r) => server.close(r)); await t.drop(); } };
}
const P = 'rahasia-aman-1';

test('daftar -> sesi cookie -> /me -> logout -> /me 401', opts, async () => {
  const s = await setup();
  try {
    const c = s.client();
    const r = await c.call('POST', '/api/register', { email: 'Budi@Contoh.com', password: P, name: 'Budi' });
    assert.equal(r.status, 201); assert.equal(r.json.user.email, 'budi@contoh.com'); assert.equal(r.json.user.verified, false);
    assert.match(r.setCookie, /kd_session=[\w-]{40,}/); assert.match(r.setCookie, /HttpOnly/i); assert.match(r.setCookie, /SameSite=Lax/i);
    assert.ok(!/Secure/i.test(r.setCookie), 'tanpa proxy https: tidak Secure');
    assert.equal(s.mails.length, 1); assert.match(s.mails[0].subject, /Verifikasi/);
    const me = await c.call('GET', '/api/me'); assert.equal(me.status, 200); assert.equal(me.json.user.name, 'Budi');
    // profil awal dibuat bersama user
    assert.equal((await s.db.query('SELECT coins, car FROM profiles')).rows[0].coins, '100');
    // token sesi di DB hanya berupa hash
    const raw = c.cookie.split('=')[1];
    assert.equal((await s.db.query("SELECT count(*)::int n FROM sessions WHERE encode(token_hash,'escape') = $1", [raw])).rows[0].n, 0);
    assert.equal((await c.call('POST', '/api/logout')).status, 200);
    assert.equal((await c.call('GET', '/api/me')).status, 401);
    // cookie lama tidak berlaku lagi setelah logout
    const c2 = s.client(); c2.cookie = `${COOKIE}=${raw}`; assert.equal((await c2.call('GET', '/api/me')).status, 401);
  } finally { await s.stop(); }
});

test('cookie Secure bila lewat proxy https', opts, async () => {
  const s = await setup();
  try {
    const r = await s.client().call('POST', '/api/register', { email: 'a@b.co', password: P, name: 'A' }, { 'x-forwarded-proto': 'https' });
    assert.match(r.setCookie, /Secure/i);
  } finally { await s.stop(); }
});

test('validasi daftar: email/nama/password buruk, email ganda (huruf beda) ditolak', opts, async () => {
  const s = await setup();
  try {
    let n = 0; const fresh = () => s.client(`10.0.0.${++n}`);   // tiap panggilan IP lain: pembatas daftar per IP tidak ikut campur
    const c = fresh();
    const bad = async (b) => (await fresh().call('POST', '/api/register', b)).json.error;
    assert.equal(await bad({ email: 'x', password: P, name: 'A' }), 'email_invalid');
    assert.equal(await bad({ email: 'a@b.co', password: P, name: '<>' }), 'name_invalid');
    assert.equal(await bad({ email: 'a@b.co', password: 'pendek', name: 'A' }), 'password_short');
    assert.equal(await bad({ email: 'a@b.co', password: 'password', name: 'A' }), 'password_common');
    assert.equal((await c.call('POST', '/api/register', { email: 'a@b.co', password: P, name: 'A' })).status, 201);
    assert.equal(await bad({ email: 'A@B.CO', password: P, name: 'B' }), 'email_taken');
    assert.equal((await s.db.query('SELECT count(*)::int n FROM users')).rows[0].n, 1);
  } finally { await s.stop(); }
});

test('login: benar, salah, email tak dikenal (jawaban sama), dan pembatasan percobaan', opts, async () => {
  const s = await setup();
  try {
    await s.client().call('POST', '/api/register', { email: 'a@b.co', password: P, name: 'A' });
    const c = s.client('2.2.2.2');
    const ok = await c.call('POST', '/api/login', { email: 'A@b.co', password: P }); assert.equal(ok.status, 200); assert.equal(ok.json.user.name, 'A');
    const wrong = await s.client('3.3.3.3').call('POST', '/api/login', { email: 'a@b.co', password: 'salah-salah' });
    const unknown = await s.client('3.3.3.4').call('POST', '/api/login', { email: 'tidak@ada.co', password: 'salah-salah' });
    assert.equal(wrong.status, 401); assert.deepEqual(wrong.json, unknown.json); assert.equal(unknown.status, 401);
    // total 6 kegagalan per email (1 di atas + 5 ini) -> 429, bahkan dengan password benar, dari IP lain
    const x = s.client('4.4.4.4');
    for (let i = 0; i < 5; i++) assert.equal((await x.call('POST', '/api/login', { email: 'a@b.co', password: 'salah-' + i + 'xx' })).status, 401);
    assert.equal((await s.client('5.5.5.5').call('POST', '/api/login', { email: 'a@b.co', password: P })).status, 429);
  } finally { await s.stop(); }
});

test('verifikasi email: sekali pakai, token acak ditolak, kirim ulang membatalkan token lama', opts, async () => {
  const s = await setup();
  try {
    const c = s.client();
    await c.call('POST', '/api/register', { email: 'a@b.co', password: P, name: 'A' });
    const t1 = s.tokenFrom(s.mails[0], 'verify');
    assert.equal((await c.call('POST', '/api/resend-verification')).status, 200);
    const t2 = s.tokenFrom(s.mails[1], 'verify'); assert.notEqual(t1, t2);
    assert.equal((await c.call('POST', '/api/verify-email', { token: t1 })).status, 400, 'token lama batal');
    assert.equal((await c.call('POST', '/api/verify-email', { token: 'ngawur' })).status, 400);
    assert.equal((await c.call('POST', '/api/verify-email', { token: t2 })).status, 200);
    assert.equal((await c.call('POST', '/api/verify-email', { token: t2 })).status, 400, 'sekali pakai');
    assert.equal((await c.call('GET', '/api/me')).json.user.verified, true);
  } finally { await s.stop(); }
});

test('lupa & reset password: jawaban sama untuk email tak dikenal, token sekali pakai, semua sesi dicabut', opts, async () => {
  const s = await setup();
  try {
    const c = s.client();
    await c.call('POST', '/api/register', { email: 'a@b.co', password: P, name: 'A' });
    const n0 = s.mails.length;
    const unk = await s.client('9.9.9.1').call('POST', '/api/forgot', { email: 'siapa@ada.co' });
    assert.equal(unk.status, 200); assert.equal(s.mails.length, n0, 'tidak ada email ke alamat tak dikenal');
    assert.equal((await s.client('9.9.9.2').call('POST', '/api/forgot', { email: 'a@b.co' })).status, 200);
    await new Promise((r) => setTimeout(r, 50));
    const tok = s.tokenFrom(s.mails.at(-1), 'reset');
    assert.equal((await s.client().call('POST', '/api/reset', { token: tok, password: 'pendek' })).status, 400);
    assert.equal((await s.client().call('POST', '/api/reset', { token: 'ngawur', password: 'password-baru-9' })).status, 400);
    assert.equal((await s.client().call('POST', '/api/reset', { token: tok, password: 'password-baru-9' })).status, 200);
    assert.equal((await s.client().call('POST', '/api/reset', { token: tok, password: 'password-lain-99' })).status, 400, 'sekali pakai');
    assert.equal((await c.call('GET', '/api/me')).status, 401, 'sesi lama dicabut');
    assert.equal((await s.client('8.8.8.8').call('POST', '/api/login', { email: 'a@b.co', password: P })).status, 401);
    const ok = await s.client('8.8.8.9').call('POST', '/api/login', { email: 'a@b.co', password: 'password-baru-9' });
    assert.equal(ok.status, 200); assert.equal(ok.json.user.verified, true);
  } finally { await s.stop(); }
});

test('ganti password & nama (perlu login); perangkat lain keluar', opts, async () => {
  const s = await setup();
  try {
    const a = s.client('7.7.7.1'), b = s.client('7.7.7.2');
    await a.call('POST', '/api/register', { email: 'a@b.co', password: P, name: 'A' });
    await b.call('POST', '/api/login', { email: 'a@b.co', password: P });
    assert.equal((await s.client().call('PATCH', '/api/account', { name: 'Z' })).status, 401);
    assert.equal((await a.call('PATCH', '/api/account', { name: 'Zed' })).json.user.name, 'Zed');
    assert.equal((await a.call('GET', '/api/me')).json.user.name, 'Zed');
    assert.equal((await a.call('POST', '/api/password', { oldPassword: 'salah-salah', newPassword: 'password-baru-9' })).status, 401);
    assert.equal((await a.call('POST', '/api/password', { oldPassword: P, newPassword: 'password-baru-9' })).status, 200);
    assert.equal((await a.call('GET', '/api/me')).status, 200, 'sesi ini tetap');
    assert.equal((await b.call('GET', '/api/me')).status, 401, 'perangkat lain keluar');
  } finally { await s.stop(); }
});

test('keamanan: origin asing ditolak, body rusak/besar -> 400, DB mati -> 503, daftar dibatasi per IP', opts, async () => {
  const s = await setup();
  try {
    const c = s.client();
    assert.equal((await c.call('POST', '/api/register', { email: 'a@b.co', password: P, name: 'A' }, { origin: 'https://jahat.example' })).status, 403);
    const post = (body, type = 'application/json') => fetch(s.base + '/api/login', { method: 'POST', headers: { 'content-type': type }, body });
    assert.equal((await post('{rusak')).status, 400);
    assert.equal((await post(JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(20000) }))).status, 400);
    s.db.status = 'down'; assert.equal((await s.client().call('GET', '/api/me')).status, 503); s.db.status = 'ok';
    for (let i = 0; i < 5; i++) await s.client('6.6.6.6').call('POST', '/api/register', { email: `u${i}@b.co`, password: P, name: 'U' + i });
    assert.equal((await s.client('6.6.6.6').call('POST', '/api/register', { email: 'u9@b.co', password: P, name: 'U9' })).status, 429);
  } finally { await s.stop(); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, newToken, hashToken } from './auth/crypto.js';
import { normalizeEmail, validEmail, checkPassword, cleanName } from './auth/validate.js';
import { RateLimiter } from './auth/limiter.js';
import { createMailer } from './auth/mailer.js';

test('password: hash unik per panggilan, verifikasi benar/salah, format menyimpan parameter', async () => {
  const a = await hashPassword('rahasia-banget'), b = await hashPassword('rahasia-banget');
  assert.notEqual(a, b);
  assert.match(a, /^scrypt\$32768\$8\$1\$/);
  assert.equal(await verifyPassword('rahasia-banget', a), true);
  assert.equal(await verifyPassword('Rahasia-banget', a), false);
  assert.equal(await verifyPassword('x', 'bukan-hash'), false);
  assert.equal(await verifyPassword('x', ''), false);
  assert.equal(await verifyPassword('é', await hashPassword('é')), true, 'dinormalisasi NFKC');
});

test('token: acak, cukup panjang, hash deterministik 32 byte', () => {
  const t1 = newToken(), t2 = newToken();
  assert.notEqual(t1, t2); assert.ok(t1.length >= 43);
  assert.equal(hashToken(t1).length, 32); assert.deepEqual(hashToken(t1), hashToken(t1)); assert.notDeepEqual(hashToken(t1), hashToken(t2));
});

test('validasi email, password, nama', () => {
  assert.equal(normalizeEmail('  Budi@Contoh.COM '), 'budi@contoh.com');
  for (const ok of ['a@b.co', 'nama.baru+tag@sub.contoh.id']) assert.equal(validEmail(ok), true, ok);
  for (const bad of ['', 'a', 'a@b', 'a b@c.com', 'a@@b.com', '<x>@b.com', 'a@b.c', null, 5, 'x'.repeat(250) + '@b.com']) assert.equal(validEmail(bad), false, String(bad));
  assert.equal(checkPassword('abcdefgh1'), null);
  assert.equal(checkPassword('pendek'), 'password_short');
  assert.equal(checkPassword('x'.repeat(129)), 'password_long');
  assert.equal(checkPassword('Password'), 'password_common'); assert.equal(checkPassword('12345678'), 'password_common');
  assert.equal(checkPassword('budi@contoh.com', 'Budi@contoh.com'), 'password_common');
  assert.equal(checkPassword(123456789), 'password_invalid');
  assert.equal(cleanName('  Budi   <b>Santoso</b> yang panjang sekali '), 'Budi bSantoso/b');   // spasi ganda dirapikan, <> dibuang, dipotong 16 & di-trim
  assert.equal(cleanName('<>'), ''); assert.equal(cleanName('a\u0000b'), 'ab'); assert.equal(cleanName(null), '');
  assert.ok(cleanName('x'.repeat(40)).length <= 16);
});

test('RateLimiter: batas per jendela, kunci terpisah, pulih setelah jendela, blocked tidak mencatat', () => {
  let t = 0; const l = new RateLimiter({ max: 3, windowMs: 1000, clock: () => t });
  assert.ok(l.allow('a') && l.allow('a') && l.allow('a')); assert.equal(l.allow('a'), false);
  assert.ok(l.allow('b'));
  t = 1001; assert.ok(l.allow('a'));
  const m = new RateLimiter({ max: 2, windowMs: 1000, clock: () => t });
  assert.equal(m.blocked('x'), false); assert.equal(m.blocked('x'), false);
  m.allow('x'); m.allow('x'); assert.equal(m.blocked('x'), true); m.reset('x'); assert.equal(m.blocked('x'), false);
});

test('mailer: tanpa SMTP mencatat tautan di log; dengan transport mengirim email berisi tautan', async () => {
  const logs = [];
  const m = createMailer({ publicUrl: 'https://game.example/', log: (x) => logs.push(x) });
  assert.equal(m.mode, 'log');
  await m.sendVerify('a@b.co', 'Budi', 'TOK123');
  assert.ok(logs[0].includes('https://game.example/?verify=TOK123'));
  const sent = [];
  const m2 = createMailer({ publicUrl: 'https://game.example', transport: { sendMail: async (x) => sent.push(x) } });
  assert.equal(m2.mode, 'smtp');
  await m2.sendReset('a@b.co', '<img onerror=x>', 'T/K+1');
  assert.ok(sent[0].text.includes('?reset=T%2FK%2B1')); assert.ok(!sent[0].html.includes('<img'), 'nama di-escape di html');
});

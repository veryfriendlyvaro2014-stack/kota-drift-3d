import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { RedeemBook, AttemptLimiter, normalizeCode, MAX_CODE_LEN } from './redeem.js';
import { Room } from './room.js';

// kode uji: bukan kode sungguhan (kode asli hanya ada di konfigurasi VPS)
const SPEC = 'uji-satu:500,UjiDua:1200';

test('RedeemBook: membaca spesifikasi, kode benar -> jumlah & id, salah -> null', () => {
  const b = new RedeemBook(SPEC);
  assert.equal(b.size, 2);
  const hit = b.check('uji-satu');
  assert.equal(hit.coins, 500);
  assert.match(hit.id, /^[0-9a-f]{12}$/);
  assert.notEqual(b.check('UjiDua').id, hit.id);
  assert.equal(b.check('salah'), null);
  assert.equal(b.check(''), null);
  assert.equal(b.check(undefined), null);
  assert.equal(b.check(12345), null);
});

test('RedeemBook: spasi tepi diabaikan, tetapi kode peka huruf besar/kecil', () => {
  const b = new RedeemBook(SPEC);
  assert.equal(b.check('  uji-satu \n').coins, 500);
  assert.equal(b.check('UJI-SATU'), null);
  assert.equal(b.check('ujidua'), null);
  assert.equal(b.check('UjiDua').coins, 1200);
});

test('RedeemBook: spesifikasi rusak dilewati, tidak melempar error', () => {
  const b = new RedeemBook('tanpa-titik-dua, :100,nol:0,minus:-5,huruf:abc,terlalu:999999999999,ok:7,');
  assert.equal(b.size, 1);
  assert.equal(b.check('ok').coins, 7);
  assert.equal(new RedeemBook('').size, 0);
  assert.equal(new RedeemBook(undefined).size, 0);
  assert.equal(new RedeemBook(null).check('apa saja'), null);   // tanpa kode terpasang: semuanya ditolak
});

test('RedeemBook: kode mengandung titik dua dibaca sampai titik dua terakhir', () => {
  const b = new RedeemBook('a:b:300');
  assert.equal(b.check('a:b').coins, 300);
});

test('normalizeCode: karakter kontrol dibuang & panjang dibatasi', () => {
  assert.equal(normalizeCode('a\u0000b\u0007c'), 'abc');
  assert.equal(normalizeCode('x'.repeat(500)).length, MAX_CODE_LEN);
  assert.equal(normalizeCode(null), '');
});

test('AttemptLimiter: maks N percobaan per jendela per kunci, lalu pulih', () => {
  const l = new AttemptLimiter({ max: 3, windowMs: 1000 });
  assert.deepEqual([0, 1, 2, 3].map((i) => l.allow('ip1', 100 + i)), [true, true, true, false]);
  assert.equal(l.allow('ip2', 110), true);                  // kunci lain tidak terpengaruh
  assert.equal(l.allow('ip1', 1099), false);                // masih di dalam jendela
  assert.equal(l.allow('ip1', 1101), true);                 // percobaan pertama sudah kedaluwarsa
});

/* ---------------- integrasi Room ---------------- */
class FakeWs extends EventEmitter {
  readyState = 1; bufferedAmount = 0; sent = [];
  send(d) { this.sent.push(d); }
  close() { this.readyState = 3; this.emit('close'); }
  terminate() { this.close(); }
  msg(obj) { this.emit('message', Buffer.from(JSON.stringify(obj)), false); }
  redeem() { return this.sent.filter((s) => typeof s === 'string').map((s) => JSON.parse(s)).filter((m) => m.t === 'redeem'); }
}
const mkRoom = (spec = SPEC) => { const time = { t: 1_000_000 }; return { time, room: new Room({ log: () => {}, timers: false, clock: () => time.t, redeem: spec }) }; };
const connect = (room, ip = '1.1.1.1') => { const ws = new FakeWs(); room.connect(ws, ip); return ws; };

test('Room: kode benar -> ok + jumlah + id (boleh sebelum masuk game / di layar mulai)', () => {
  const { room } = mkRoom(); const ws = connect(room);
  ws.msg({ t: 'redeem', code: 'uji-satu' });
  const r = ws.redeem()[0];
  assert.equal(r.ok, true); assert.equal(r.coins, 500); assert.match(r.id, /^[0-9a-f]{12}$/);
});

test('Room: kode salah -> ditolak tanpa membocorkan apa pun', () => {
  const { room } = mkRoom(); const ws = connect(room);
  ws.msg({ t: 'redeem', code: 'tebakan' });
  assert.deepEqual(ws.redeem()[0], { t: 'redeem', ok: false, reason: 'invalid' });
  ws.msg({ t: 'redeem' }); ws.msg({ t: 'redeem', code: { a: 1 } }); ws.msg({ t: 'redeem', code: ['uji-satu'] });
  assert.ok(ws.redeem().slice(1).every((r) => r.ok === false));
});

test('Room: tanpa REDEEM_CODES terpasang semua kode ditolak', () => {
  const { room } = mkRoom(''); const ws = connect(room);
  ws.msg({ t: 'redeem', code: 'uji-satu' });
  assert.equal(ws.redeem()[0].ok, false);
});

test('Room: tebak-tebakan dibatasi per IP (10 / 10 menit), IP lain tidak terpengaruh, lalu pulih', () => {
  const { room, time } = mkRoom(); const a = connect(room, '9.9.9.9');
  for (let i = 0; i < 10; i++) a.msg({ t: 'redeem', code: `salah${i}` });
  a.msg({ t: 'redeem', code: 'uji-satu' });                   // kode benar pun ditolak saat dibatasi
  assert.equal(a.redeem().at(-1).reason, 'slow');
  const a2 = connect(room, '9.9.9.9'); a2.msg({ t: 'redeem', code: 'uji-satu' });   // koneksi baru, IP sama
  assert.equal(a2.redeem()[0].reason, 'slow');
  const other = connect(room, '8.8.8.8'); other.msg({ t: 'redeem', code: 'uji-satu' });
  assert.equal(other.redeem()[0].ok, true);
  time.t += 10 * 60 * 1000 + 1;
  a.msg({ t: 'redeem', code: 'uji-satu' });
  assert.equal(a.redeem().at(-1).ok, true);
});

test('Room: log tidak pernah memuat teks kode', () => {
  const lines = []; const room = new Room({ log: (...a) => lines.push(a.join(' ')), timers: false, redeem: SPEC });
  const ws = connect(room); ws.msg({ t: 'redeem', code: 'rahasia-salah' }); ws.msg({ t: 'redeem', code: 'uji-satu' });
  assert.ok(lines.some((l) => l.startsWith('redeem')));
  assert.ok(!lines.join('\n').includes('rahasia-salah') && !lines.join('\n').includes('uji-satu'));
});

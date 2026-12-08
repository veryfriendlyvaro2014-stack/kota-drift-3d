import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { UnlockBook, AttemptLimiter, normalizeCode, MAX_CODE_LEN } from './unlock.js';
import { Room } from './room.js';
import { encodeCarMsg } from '../../shared/protocol.js';
import { PROTOCOL_VERSION, MAX_SPEED } from '../../shared/constants.js';
import { SIM_MAX_SPEED } from '../../shared/shop.js';

// kode uji: bukan kode sungguhan (kode asli hanya ada di konfigurasi VPS)
const SPEC = 'uji-kode:ex-tank';

test('UnlockBook: kode benar -> id part, salah -> null', () => {
  const b = new UnlockBook(SPEC);
  assert.equal(b.size, 1);
  assert.equal(b.check('uji-kode'), 'ex-tank');
  for (const bad of ['salah', '', undefined, null, 12345, ['uji-kode'], { a: 1 }]) assert.equal(b.check(bad), null, String(bad));
});

test('UnlockBook: spasi tepi diabaikan, peka huruf besar/kecil', () => {
  const b = new UnlockBook(SPEC);
  assert.equal(b.check('  uji-kode \n'), 'ex-tank');
  assert.equal(b.check('UJI-KODE'), null);
});

test('UnlockBook: hanya part bergerbang yang ada di katalog; spesifikasi rusak dilewati', () => {
  const b = new UnlockBook('a:ex-sport,b:tidak-ada,c:ex-tank,tanpa-titik-dua,:ex-tank,d:');   // ex-sport bukan bergerbang
  assert.equal(b.size, 1);
  assert.equal(b.check('c'), 'ex-tank');
  assert.equal(b.check('a'), null);
  assert.equal(new UnlockBook('').size, 0);
  assert.equal(new UnlockBook(undefined).size, 0);
  assert.equal(new UnlockBook(null).check('apa saja'), null);
});

test('normalizeCode & AttemptLimiter', () => {
  assert.equal(normalizeCode('a\u0000b'), 'ab');
  assert.equal(normalizeCode('x'.repeat(300)).length, MAX_CODE_LEN);
  assert.equal(normalizeCode(null), '');
  const l = new AttemptLimiter({ max: 2, windowMs: 1000 });
  assert.deepEqual([0, 1, 2].map((i) => l.allow('ip', 100 + i)), [true, true, false]);
  assert.equal(l.allow('lain', 105), true);
  assert.equal(l.allow('ip', 1101), true);
});

/* ---------------- integrasi Room ---------------- */
class FakeWs extends EventEmitter {
  readyState = 1; bufferedAmount = 0; sent = [];
  send(d) { this.sent.push(d); }
  close() { this.readyState = 3; this.emit('close'); }
  terminate() { this.close(); }
  json(t) { return this.sent.filter((s) => typeof s === 'string').map((s) => JSON.parse(s)).filter((m) => m.t === t); }
  msg(o) { this.emit('message', Buffer.from(JSON.stringify(o)), false); }
  bin(b) { this.emit('message', Buffer.from(b), true); }
}
const mk = (spec = SPEC) => { const time = { t: 1_000_000 }; return { time, room: new Room({ log: () => {}, timers: false, clock: () => time.t, unlock: spec }) }; };
const conn = (room, ip = '1.1.1.1') => { const ws = new FakeWs(); room.connect(ws, ip); return ws; };

test('Room: kode benar -> ok + id part (boleh dari layar mulai)', () => {
  const { room } = mk(); const ws = conn(room);
  ws.msg({ t: 'unlock', code: 'uji-kode' });
  assert.deepEqual(ws.json('unlock')[0], { t: 'unlock', ok: true, item: 'ex-tank' });
});

test('Room: kode salah / tipe aneh / tanpa kode terpasang -> ditolak', () => {
  const { room } = mk(); const ws = conn(room);
  ws.msg({ t: 'unlock', code: 'tebakan' }); ws.msg({ t: 'unlock' }); ws.msg({ t: 'unlock', code: ['uji-kode'] });
  assert.ok(ws.json('unlock').every((r) => r.ok === false && r.reason === 'invalid'));
  const empty = mk(''); const w2 = conn(empty.room);
  w2.msg({ t: 'unlock', code: 'uji-kode' });
  assert.equal(w2.json('unlock')[0].ok, false);
});

test('Room: tebak-tebakan dibatasi per IP dan pulih setelah jendela', () => {
  const { room, time } = mk(); const a = conn(room, '9.9.9.9');
  for (let i = 0; i < 10; i++) a.msg({ t: 'unlock', code: `salah${i}` });
  a.msg({ t: 'unlock', code: 'uji-kode' });
  assert.equal(a.json('unlock').at(-1).reason, 'slow');
  const other = conn(room, '8.8.8.8'); other.msg({ t: 'unlock', code: 'uji-kode' });
  assert.equal(other.json('unlock')[0].ok, true);
  time.t += 10 * 60 * 1000 + 1;
  a.msg({ t: 'unlock', code: 'uji-kode' });
  assert.equal(a.json('unlock').at(-1).ok, true);
});

test('Room: log tidak pernah memuat teks kode', () => {
  const lines = []; const room = new Room({ log: (...a) => lines.push(a.join(' ')), timers: false, unlock: SPEC });
  const ws = conn(room); ws.msg({ t: 'unlock', code: 'rahasia-salah' }); ws.msg({ t: 'unlock', code: 'uji-kode' });
  assert.ok(lines.some((l) => l.startsWith('unlock ex-tank')));
  assert.ok(!lines.join('\n').includes('rahasia-salah') && !lines.join('\n').includes('uji-kode'));
});

/* ---------------- validasi kecepatan tinggi (Knalpot Tank) ---------------- */
const car = (x, z, o = {}) => ({ x, y: 1, z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, slip: 0, ...o });
function joined() {
  const { room, time } = mk(); const ws = conn(room);
  ws.msg({ t: 'hello', v: PROTOCOL_VERSION, name: 'T' });
  const p = [...room.players.values()][0];
  return { room, ws, p, time };
}

test('mobil Tank sah melaju 278 m/s (1000 km/jam) diterima: tidak ada update ditolak', () => {
  const { ws, p } = joined();
  ws.bin(encodeCarMsg(car(250, -210, { vx: -277.8 })));
  let x = 250;
  for (let i = 0; i < 20; i++) {                              // 20 update @ 20 Hz = 1 detik = 278 m
    p.lastAt -= 50; x -= 13.89;
    ws.bin(encodeCarMsg(car(x, -210, { vx: -277.8 })));
  }
  assert.equal(p.bad, 0);
  assert.ok(Math.abs(p.last.x - x) < 0.01);
});

test('mobil Tank dengan jeda paket 150 ms (lag) tetap diterima', () => {
  const { ws, p } = joined();
  ws.bin(encodeCarMsg(car(250, -210, { vx: -277.8 })));
  p.lastAt -= 150;                                            // update berikutnya baru tiba 150 ms kemudian: maju 41,7 m
  ws.bin(encodeCarMsg(car(250 - 41.7, -210, { vx: -277.8 })));
  assert.equal(p.bad, 0);
});

test('kecepatan di atas MAX_SPEED ditolak; batas server selalu di atas batas simulasi (mobil sah tidak pernah ditolak)', () => {
  assert.ok(MAX_SPEED > SIM_MAX_SPEED, 'server harus menerima semua kecepatan yang bisa dicapai simulasi');
  assert.ok(SIM_MAX_SPEED > 278, 'Tank (1000 km/jam = 278 m/s) muat di bawah batas simulasi');
  const { ws, p } = joined();
  ws.bin(encodeCarMsg(car(100, 0)));
  ws.bin(encodeCarMsg(car(100, 0, { vx: 250, vz: 250 })));   // 353 m/s
  assert.equal(p.bad, 1);
});

test('keamanan: melaporkan kecepatan 0 lalu melompat 40 m tetap ditolak (tidak terlonggar oleh MAX_SPEED tinggi)', () => {
  const { ws, p } = joined();
  ws.bin(encodeCarMsg(car(100, 0)));
  p.lastAt -= 100;
  ws.bin(encodeCarMsg(car(140, 0)));                          // +40 m dalam 0,1 dtk, kecepatan dilaporkan 0
  assert.equal(p.last.x, 100);
  assert.equal(p.bad, 1);
});

test('keamanan: teleport diam lama tetap ditolak, juga saat melaporkan kecepatan tinggi sesaat', () => {
  const { ws, p } = joined();
  ws.bin(encodeCarMsg(car(100, 0)));
  p.lastAt -= 5000;
  ws.bin(encodeCarMsg(car(-250, -250, { vx: -300 })));       // klaim kecepatan tinggi untuk membenarkan lompatan jauh
  assert.equal(p.last.x, 100);
});

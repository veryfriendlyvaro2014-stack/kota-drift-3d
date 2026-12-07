import test from 'node:test';
import assert from 'node:assert/strict';
import { createLogCore, trim } from './errorlog-core.js';

const clock = (start = 1_000_000) => { let t = start; const f = () => t; f.advance = (ms) => { t += ms; }; return f; };

test('entri baru masuk ring & antrean, memuat konteks', () => {
  const core = createLogCore({ now: clock(), context: () => ({ n: 'offline' }) });
  const e = core.add('error', 'js', 'boom', { src: 'a.js:1:2', stack: 'Error: boom\n at x' });
  assert.equal(e.count, 1);
  assert.deepEqual(e.ctx, { n: 'offline' });
  assert.equal(core.entries().length, 1);
  const b = core.takeBatch({ sid: 's1' });
  assert.equal(b.sid, 's1');
  assert.equal(b.entries.length, 1);
  assert.equal(b.entries[0].msg, 'boom');
  assert.equal(core.takeBatch(), null);      // antrean sudah kosong
});

test('duplikat dalam jendela hanya dihitung, setelah jendela dikirim ulang dengan jumlah', () => {
  const now = clock();
  const core = createLogCore({ now });
  core.add('error', 'net', 'gagal');
  core.takeBatch();
  for (let i = 0; i < 5; i++) core.add('error', 'net', 'gagal');
  assert.equal(core.takeBatch(), null);              // tidak dikirim ulang
  assert.equal(core.entries()[0].count, 6);
  now.advance(31000);
  core.add('error', 'net', 'gagal');
  const b = core.takeBatch();
  assert.equal(b.entries.length, 1);
  assert.equal(b.entries[0].count, 7);               // ringkasan jumlah
  assert.equal(core.entries().length, 1);            // tetap satu baris di panel
});

test('rate limit per menit: sisanya dihitung sebagai dropped, lalu pulih di menit berikutnya', () => {
  const now = clock();
  const core = createLogCore({ now, limits: { perMin: 3, maxEntriesPerBatch: 50 } });
  for (let i = 0; i < 10; i++) core.add('error', 'js', 'e' + i);
  const b = core.takeBatch();
  assert.equal(b.entries.length, 3);
  assert.equal(b.dropped, 7);
  assert.equal(core.entries().length, 10);           // panel tetap lengkap
  now.advance(61000);
  core.add('error', 'js', 'baru');
  assert.equal(core.takeBatch().entries.length, 1);
});

test('batch dibatasi jumlah entri dan ukuran byte', () => {
  const core = createLogCore({ now: clock(), limits: { perMin: 100, maxEntriesPerBatch: 5, maxBatchBytes: 100000 } });
  for (let i = 0; i < 12; i++) core.add('error', 'js', 'e' + i);
  assert.equal(core.takeBatch().entries.length, 5);
  assert.equal(core.takeBatch().entries.length, 5);
  assert.equal(core.takeBatch().entries.length, 2);

  const small = createLogCore({ now: clock(), limits: { perMin: 100, maxBatchBytes: 700, maxStack: 400 } });
  for (let i = 0; i < 6; i++) small.add('error', 'js', 'e' + i, { stack: 'x'.repeat(400) });
  const b = small.takeBatch({ sid: 'a' });
  assert.ok(JSON.stringify(b).length <= 700 + 450, 'batch tidak boleh jauh melebihi batas');
  assert.ok(b.entries.length >= 1 && b.entries.length < 6);
  let rest = 0; for (let x; (x = small.takeBatch());) rest += x.entries.length;
  assert.equal(b.entries.length + rest, 6);           // tidak ada yang hilang
});

test('pesan dan stack dipangkas', () => {
  assert.equal(trim('a'.repeat(10), 5), 'aaaa…');
  const core = createLogCore({ now: clock(), limits: { maxMsg: 20, maxStack: 30 } });
  const e = core.add('error', 'js', 'm'.repeat(100), { stack: 's'.repeat(100) });
  assert.equal(e.msg.length, 20);
  assert.equal(e.stack.length, 30);
});

test('ring dibatasi, hitung per level, clear, seed, subscribe', () => {
  const core = createLogCore({ now: clock(), limits: { ring: 3, perMin: 100 } });
  const seen = [];
  const off = core.subscribe((e) => seen.push(e.msg));
  for (let i = 0; i < 5; i++) core.add(i % 2 ? 'warn' : 'error', 'js', 'e' + i);
  assert.deepEqual(core.entries().map((e) => e.msg), ['e2', 'e3', 'e4']);
  assert.equal(core.count('error'), 2);
  assert.equal(core.count('warn'), 1);
  assert.equal(seen.length, 5);
  off(); core.add('error', 'js', 'x'); assert.equal(seen.length, 5);
  core.clear(); assert.equal(core.entries().length, 0); assert.equal(core.takeBatch(), null);
  core.seed([{ msg: 'lama', lvl: 'error', count: 1 }]);
  assert.equal(core.entries()[0].msg, 'lama');
  assert.equal(core.takeBatch(), null);              // seed tidak dikirim ulang
});

test('subscriber yang melempar error tidak merusak pencatat', () => {
  const core = createLogCore({ now: clock() });
  core.subscribe(() => { throw new Error('x'); });
  assert.doesNotThrow(() => core.add('error', 'js', 'a'));
});

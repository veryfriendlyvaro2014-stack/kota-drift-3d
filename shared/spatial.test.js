import test from 'node:test';
import assert from 'node:assert/strict';
import { CellStreamer } from './spatial.js';

function make(opts = {}) {
  const live = new Set(), log = [];
  const s = new CellStreamer({ cell: 60, reach: 1, onAdd: (i) => { assert.ok(!live.has(i), `${i} ditambah dua kali`); live.add(i); log.push(['+', i]); }, onRemove: (i) => { assert.ok(live.has(i), `${i} dihapus padahal tidak aktif`); live.delete(i); log.push(['-', i]); }, ...opts });
  return { s, live, log };
}

test('hanya item di 3x3 sel sekitar pusat yang aktif', () => {
  const { s, live } = make();
  s.register('dekat', 10, 10);          // sel (0,0)
  s.register('tetangga', 70, 10);       // sel (1,0): masih dalam jangkauan
  s.register('jauh', 300, 10);          // sel (5,0)
  s.register('jauh2', -200, -200);
  s.update(5, 5);
  assert.deepEqual([...live].sort(), ['dekat', 'tetangga']);
  assert.equal(s.activeCount, 2);
  assert.equal(s.isActive('jauh'), false);
});

test('pindah sel: item baru ditambah, yang terlalu jauh dilepas, yang masih dekat tidak disentuh', () => {
  const { s, live, log } = make();
  for (let i = -5; i <= 5; i++) s.register(`i${i}`, i * 60 + 30, 30);   // satu deret di sel x = -5..5, z = 0
  s.update(30, 30);                                   // pusat sel (0,0): aktif sel -1..1
  assert.deepEqual([...live].sort(), ['i-1', 'i0', 'i1']);
  log.length = 0;
  const r = s.update(90, 30);                         // pindah ke sel (1,0): aktif sel 0..2
  assert.deepEqual(r, { added: 1, removed: 1 });
  assert.deepEqual(log.sort(), [['+', 'i2'], ['-', 'i-1']].sort());
  assert.deepEqual([...live].sort(), ['i0', 'i1', 'i2']);
});

test('tetap di sel yang sama: tidak ada pekerjaan (null)', () => {
  const { s } = make();
  s.register('a', 0, 0);
  assert.ok(s.update(1, 1));
  assert.equal(s.update(2, 3), null);
  assert.equal(s.update(59, 59), null);
  assert.ok(s.update(61, 59));
});

test('item besar yang menjorok ke sel mobil aktif walau pusatnya di sel tetangga yang jauh', () => {
  const { s, live } = make();
  s.register('besar', 400, 0, 380);     // lingkaran x: 20..780: menyentuh sel 0 sampai 13
  s.register('kecil', 400, 0, 5);       // hanya sel 6
  s.update(30, 0);                       // mobil di sel 0
  assert.ok(live.has('besar'));
  assert.ok(!live.has('kecil'));
});

test('item di banyak sel: ditambah sekali, dilepas hanya saat tidak ada sel aktif yang memuatnya', () => {
  const { s, live, log } = make();
  s.register('lebar', 60, 30, 30);       // x: 30..90 -> sel 0 dan 1
  s.update(-30, 30);                      // pusat sel (-1,0): aktif -2..0 -> memuat sel 0
  assert.ok(live.has('lebar'));
  log.length = 0;
  s.update(30, 30);                       // pusat sel (0,0): aktif -1..1 -> masih memuat
  assert.deepEqual(log, []);
  s.update(150, 30);                      // pusat sel (2,0): aktif 1..3 -> sel 1 masih memuatnya
  assert.ok(live.has('lebar'));
  s.update(250, 30);                      // pusat sel (4,0): aktif 3..5 -> tidak lagi
  assert.ok(!live.has('lebar'));
  assert.equal(log.filter(([t, i]) => i === 'lebar' && t === '+').length, 0, 'tidak ditambah ulang');
});

test('kembali ke area lama menambahkan item lagi (tanpa duplikat)', () => {
  const { s, live } = make();
  s.register('x', 0, 0);
  s.update(0, 0); assert.ok(live.has('x'));
  s.update(1000, 0); assert.ok(!live.has('x'));
  s.update(0, 0); assert.ok(live.has('x'));
  assert.equal(live.size, 1);
});

test('mendaftar item baru setelah update: ikut aktif pada update berikutnya', () => {
  const { s, live } = make();
  s.update(0, 0);
  s.register('baru', 20, 20);
  assert.ok(live.has('baru'));           // sel pusat sudah aktif: langsung ikut aktif
  s.update(0, 0);                         // posisi sama: sudah aktif sejak didaftarkan
  assert.ok(live.has('baru'));
});

test('jangkauan dapat diatur (reach = 2 -> 5x5 sel) dan koordinat negatif benar', () => {
  const { s, live } = make({ reach: 2 });
  s.register('a', -130, -130);           // sel (-3,-3)
  s.register('b', -190, -130);           // sel (-4,-3)
  s.update(-10, -10);                     // sel (-1,-1): aktif -3..1
  assert.ok(live.has('a'));
  assert.ok(!live.has('b'));
});

test('skala peta: ribuan item, hanya sebagian kecil aktif dan berpindah cepat', () => {
  const { s } = make();
  let n = 0;
  for (let x = -330; x <= 330; x += 30) for (let z = -330; z <= 330; z += 30) { s.register(`b${n++}`, x, z, 10); }
  assert.ok(n > 400);
  s.update(0, 0);
  assert.ok(s.activeCount < n / 4, `aktif ${s.activeCount} dari ${n}`);
  let total = 0;
  for (let x = -300; x <= 300; x += 15) { const r = s.update(x, 0); if (r) total += r.added + r.removed; }
  assert.ok(total < n * 2, 'pergantian wajar sepanjang satu jalan');
});

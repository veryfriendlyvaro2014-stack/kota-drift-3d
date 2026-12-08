import test from 'node:test';
import assert from 'node:assert/strict';
import { computeView, rotationStyle, toViewDelta, SHORT_MAX_H, NARROW_MAX_W } from './viewport.js';

test('HP tegak: tampilan diputar, lebar/tinggi ditukar, mode ringkas', () => {
  const v = computeView({ iw: 360, ih: 800, touch: true });
  assert.equal(v.rotated, true);
  assert.deepEqual([v.w, v.h], [800, 360]);
  assert.equal(v.short, true);
  assert.equal(v.narrow, false);                 // 800 > 700: bukan layout sempit
  assert.equal(v.touch, true);
});

test('HP sudah mendatar: tidak diputar, ukuran apa adanya, mode ringkas karena pendek', () => {
  const v = computeView({ iw: 812, ih: 375, touch: true });
  assert.equal(v.rotated, false);
  assert.deepEqual([v.w, v.h], [812, 375]);
  assert.equal(v.short, true);
});

test('HP kecil mendatar (640x360): ringkas dan sempit sekaligus', () => {
  const v = computeView({ iw: 640, ih: 360, touch: true });
  assert.equal(v.short, true);
  assert.equal(v.narrow, true);
});

test('tablet mendatar tinggi (1024x768) bukan ringkas; tablet tegak diputar tetapi tidak ringkas', () => {
  assert.equal(computeView({ iw: 1024, ih: 768, touch: true }).short, false);
  const t = computeView({ iw: 768, ih: 1024, touch: true });
  assert.equal(t.rotated, true);
  assert.deepEqual([t.w, t.h], [1024, 768]);
  assert.equal(t.short, false);
});

test('desktop (bukan sentuh) tidak pernah diputar atau diringkas, walau jendela tegak/pendek', () => {
  for (const [iw, ih] of [[1920, 1080], [600, 900], [1200, 400]]) {
    const v = computeView({ iw, ih, touch: false });
    assert.equal(v.rotated, false); assert.equal(v.short, false);
    assert.deepEqual([v.w, v.h], [iw, ih]);
  }
  assert.equal(computeView({ iw: 600, ih: 900, touch: false }).narrow, true);   // jendela desktop sempit tetap layout sempit
});

test('layar hampir persegi tidak bolak-balik: ambang 1,05', () => {
  assert.equal(computeView({ iw: 800, ih: 820, touch: true }).rotated, false);   // 1,025
  assert.equal(computeView({ iw: 800, ih: 850, touch: true }).rotated, true);    // 1,0625
  assert.equal(computeView({ iw: 800, ih: 800, touch: true }).rotated, false);
});

test('papan ketik terbuka (bidang isian fokus) mempertahankan hasil sebelumnya persis', () => {
  const before = computeView({ iw: 360, ih: 800, touch: true });         // HP tegak, tampilan diputar 800x360
  assert.equal(before.rotated, true);
  // papan ketik mengecilkan tinggi viewport menjadi 300: tampak "mendatar" bila dihitung ulang
  const kb = computeView({ iw: 360, ih: 300, touch: true, prev: before, inputFocused: true });
  assert.deepEqual(kb, before, 'tidak berubah selama mengetik');
  assert.equal(computeView({ iw: 360, ih: 300, touch: true, prev: before, inputFocused: false }).rotated, false);   // tanpa fokus: dihitung ulang
  // tanpa hasil sebelumnya (pemuatan pertama) tetap dihitung
  assert.equal(computeView({ iw: 360, ih: 800, touch: true, prev: null, inputFocused: true }).rotated, true);
  // desktop tak terpengaruh
  const d = computeView({ iw: 400, ih: 300, touch: false });
  assert.deepEqual(computeView({ iw: 1000, ih: 700, touch: false, prev: d, inputFocused: true }).w, 1000);
});

test('gaya putar body: pas menutupi viewport tegak', () => {
  assert.deepEqual(rotationStyle({ iw: 360, ih: 800 }), { width: '800px', height: '360px', transform: 'translateX(360px) rotate(90deg)' });
});

test('seret jari saat diputar: sumbu ditukar sesuai rotasi 90° searah jarum jam', () => {
  assert.deepEqual(toViewDelta(false, 5, 7), { x: 5, y: 7 });
  assert.deepEqual(toViewDelta(true, 5, 7), { x: 7, y: -5 });
  // titik di layar (x, y) setelah rotasi 90 deg CW di sekitar (iw,0)+translasi: tampilan.x = y_layar, tampilan.y = iw - x_layar
  const iw = 360, p0 = [100, 200], p1 = [130, 260];
  const view = (p) => ({ x: p[1], y: iw - p[0] });
  const d = { x: view(p1).x - view(p0).x, y: view(p1).y - view(p0).y };
  assert.deepEqual(toViewDelta(true, p1[0] - p0[0], p1[1] - p0[1]), d);
});

test('konstanta ambang masuk akal', () => {
  assert.ok(SHORT_MAX_H >= 400 && SHORT_MAX_H <= 600);
  assert.ok(NARROW_MAX_W >= 600 && NARROW_MAX_W <= 800);
});

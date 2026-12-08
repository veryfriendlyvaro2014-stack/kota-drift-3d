import test from 'node:test';
import assert from 'node:assert/strict';
import { cycleState, fmtClock, fmtLeft, PHASES, PHASE_SECONDS, CYCLE_SECONDS, BLEND_SECONDS } from './daycycle.js';

test('tiga fase masing-masing 5 menit, siklus 15 menit', () => {
  assert.deepEqual(PHASES, ['Pagi', 'Siang', 'Malam']);
  assert.equal(PHASE_SECONDS, 300);
  assert.equal(CYCLE_SECONDS, 900);
  assert.equal(cycleState(0).name, 'Pagi');
  assert.equal(cycleState(299).name, 'Pagi');
  assert.equal(cycleState(300).name, 'Siang');
  assert.equal(cycleState(599).name, 'Siang');
  assert.equal(cycleState(600).name, 'Malam');
  assert.equal(cycleState(899).name, 'Malam');
  assert.equal(cycleState(900).name, 'Pagi');          // ulang
  assert.equal(cycleState(900 * 7 + 301).name, 'Siang');
});

test('sisa waktu fase menghitung mundur', () => {
  assert.equal(cycleState(0).left, 300);
  assert.equal(cycleState(100).left, 200);
  assert.equal(cycleState(299).left, 1);
  assert.equal(cycleState(300).left, 300);
  assert.equal(fmtLeft(272), '4:32');
  assert.equal(fmtLeft(5), '0:05');
});

test('peralihan hanya di 30 detik terakhir dan mulus (0 -> 1)', () => {
  assert.equal(cycleState(0).blend, 0);
  assert.equal(cycleState(269.9).blend, 0);
  const mid = cycleState(285).blend;
  assert.ok(Math.abs(mid - 0.5) < 1e-9, `tengah peralihan = ${mid}`);
  assert.ok(cycleState(299.99).blend > 0.99);
  assert.equal(cycleState(300).blend, 0);               // fase baru mulai penuh
  assert.equal(cycleState(300).next, 2);
  assert.equal(cycleState(899.99).next, 0);             // malam -> pagi
  let prev = -1;
  for (let s = 300 - BLEND_SECONDS; s < 300; s += 0.5) { const b = cycleState(s).blend; assert.ok(b >= prev); prev = b; }
});

test('jam game: 06:00 saat mulai, naik per fase, 00:00 di akhir siklus', () => {
  assert.equal(cycleState(0).clock, '06:00');
  assert.equal(cycleState(300).clock, '12:00');
  assert.equal(cycleState(600).clock, '18:00');
  assert.equal(cycleState(899.9).clock, '23:59');
  assert.equal(cycleState(150).clock, '09:00');
  assert.equal(fmtClock(0), '00:00');
  assert.equal(fmtClock(605), '10:05');
});

test('epoch negatif tidak merusak hasil', () => {
  assert.equal(cycleState(-1).name, 'Malam');
  assert.equal(cycleState(-900).name, 'Pagi');
});

test('semua perangkat dengan epoch sama melihat waktu sama', () => {
  const a = cycleState(1_800_000_123.4), b = cycleState(1_800_000_123.4);
  assert.deepEqual(a, b);
});

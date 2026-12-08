import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RaceDirector } from './race.js';
import { RACE, gridPos } from '../../shared/race.js';
import { E } from '../../shared/map.js';

const BASE = 60000 * 1_000_000;   // awal sebuah menit
const players = (...ids) => new Map(ids.map((id) => [id, { name: `P${id}` }]));
const e = (events, name) => events.filter((x) => x.msg.e === name);

// siapkan sebuah race: n peserta, sudah di fase balapan (GO terkirim). Mengembalikan { d, P }.
function startRace(n = 3) {
  const d = new RaceDirector(), ids = Array.from({ length: n }, (_, i) => i + 1), P = players(...ids);
  d.update(BASE + 100, P);
  for (const id of ids) d.join(id, BASE + 200, `P${id}`);
  d.update(BASE + RACE.INVITE_MS, P);                         // grid + hitung mundur
  d.update(BASE + RACE.INVITE_MS + RACE.COUNTDOWN_MS, P);     // GO
  assert.equal(d.phase, 'race');
  return { d, P, ids, goAt: d.goAt };
}

test('undangan dibuka di awal siklus sekali saja, memuat sisa waktu & hadiah', () => {
  const d = new RaceDirector(), P = players(1, 2);
  const ev = d.update(BASE + 100, P);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].ids, null);                              // semua pemain
  assert.equal(ev[0].msg.e, 'open');
  assert.equal(ev[0].msg.closeIn, RACE.INVITE_MS - 100);
  assert.deepEqual(ev[0].msg.rewards, [100, 50, 25]);
  assert.equal(ev[0].msg.part, 5);
  assert.deepEqual(d.update(BASE + 5000, P), []);             // tidak diulang dalam siklus yang sama
  assert.equal(d.msToNext(BASE + 5000), 55000);
});

test('mendaftar hanya saat undangan, tanpa duplikat', () => {
  const d = new RaceDirector(), P = players(1, 2);
  assert.deepEqual(d.join(1, BASE - 1000), []);               // belum dibuka
  d.update(BASE + 100, P);
  assert.equal(d.join(1, BASE + 200)[0].msg.n, 1);
  assert.deepEqual(d.join(1, BASE + 300), []);                // dobel
  assert.equal(d.join(2, BASE + 400)[0].msg.n, 2);
  d.update(BASE + RACE.INVITE_MS, P);
  assert.deepEqual(d.join(3, BASE + RACE.INVITE_MS + 1), []); // sudah ditutup
});

test('peserta kurang dari 2: dibatalkan, tidak ada teleport, menunggu siklus berikutnya', () => {
  const d = new RaceDirector(), P = players(1, 2, 3);
  d.update(BASE + 100, P);
  d.join(1, BASE + 200);
  const ev = d.update(BASE + RACE.INVITE_MS, P);
  assert.equal(e(ev, 'cancel').length, 1);
  assert.equal(e(ev, 'cancel')[0].msg.n, 1);
  assert.equal(e(ev, 'grid').length, 0);
  assert.equal(d.phase, 'idle');
  assert.deepEqual(d.update(BASE + 40000, P), []);
  assert.equal(e(d.update(BASE + RACE.CYCLE_MS + 50, P), 'open').length, 1);   // menit berikutnya dibuka lagi
});

test('peserta yang sudah keluar sebelum undangan ditutup tidak dihitung', () => {
  const d = new RaceDirector(), P = players(1, 2);
  d.update(BASE + 100, P); d.join(1, BASE + 200); d.join(2, BASE + 300);
  P.delete(2);                                                // pemain 2 putus
  d.leave(2, BASE + 400);
  const ev = d.update(BASE + RACE.INVITE_MS, P);
  assert.equal(e(ev, 'cancel').length, 1);
});

test('grid: tiap peserta mendapat slot unik, token teleport, hitung mundur 5 detik', () => {
  const d = new RaceDirector(), P = players(1, 2, 3);
  d.update(BASE + 100, P);
  d.join(3, BASE + 200); d.join(1, BASE + 300); d.join(2, BASE + 400);
  const ev = d.update(BASE + RACE.INVITE_MS + 20, P);          // tick sedikit terlambat
  const grids = e(ev, 'grid');
  assert.equal(grids.length, 3);
  assert.ok(grids.every((g) => g.tp === true && g.ids.length === 1));
  assert.deepEqual(grids.map((g) => g.ids[0]), [3, 1, 2]);     // urutan daftar = urutan grid
  assert.deepEqual(grids.map((g) => g.msg.i), [0, 1, 2]);
  const pos = new Set(grids.map((g) => `${g.msg.x},${g.msg.z}`));
  assert.equal(pos.size, 3);
  for (const g of grids) {
    const [x, z] = gridPos(g.msg.i);
    assert.deepEqual([g.msg.x, g.msg.z, g.msg.yaw], [x, z, 0]);
    assert.equal(g.msg.goIn, RACE.COUNTDOWN_MS - 20);
    assert.equal(g.msg.racers.length, 3);
  }
  assert.equal(d.phase, 'countdown');
  const go = d.update(BASE + RACE.INVITE_MS + RACE.COUNTDOWN_MS, P);
  assert.equal(e(go, 'go').length, 1);
  assert.deepEqual(e(go, 'go')[0].ids.sort(), [1, 2, 3]);
  assert.equal(d.phase, 'race');
});

test('posisi sebelum GO atau di luar lintasan tidak dihitung finish', () => {
  const d = new RaceDirector(), P = players(1, 2);
  d.update(BASE + 100, P); d.join(1, BASE + 200); d.join(2, BASE + 300);
  d.update(BASE + RACE.INVITE_MS, P);
  assert.deepEqual(d.position(1, RACE.FINISH_X - 10, RACE.TRACK_Z, BASE + 16000), []);   // masih hitung mundur
  d.update(BASE + RACE.INVITE_MS + RACE.COUNTDOWN_MS, P);
  assert.deepEqual(d.position(1, RACE.FINISH_X - 10, RACE.TRACK_Z + 80, BASE + 21000), []);   // jauh di luar jalan
  assert.deepEqual(d.position(1, RACE.FINISH_X + 50, RACE.TRACK_Z, BASE + 21100), []);        // belum sampai
  assert.deepEqual(d.position(1, NaN, 0, BASE + 21200), []);
  assert.deepEqual(d.position(99, RACE.FINISH_X - 10, RACE.TRACK_Z, BASE + 21300), []);       // bukan peserta
  assert.equal(d.racers.get(1).cross, null);
});

test('juara ditentukan waktu melintas (interpolasi), bukan urutan paket tiba', () => {
  const { d, P, goAt } = startRace(2);
  const t = goAt + 10000, F = RACE.FINISH_X, z = RACE.TRACK_Z;
  d.position(1, F + 1, z, t); d.position(2, F + 15, z, t);     // sampel sebelum garis
  // pemain 2: melintas ±30 ms setelah sampel, paketnya tiba lebih dulu
  const evB = d.position(2, F - 15, z, t + 60);
  assert.equal(e(evB, 'fin')[0].msg.rank, 1);                  // sementara: baru dia yang finish
  // pemain 1: sebenarnya melintas ±2 ms setelah sampel (sudah 1 m dari garis), paketnya tiba belakangan
  d.position(1, F - 45, z, t + 100);
  const ev = d.update(t + 101, P);
  const res = e(ev, 'result')[0].msg.ranking;
  assert.deepEqual(res.map((r) => [r.id, r.rank]), [[1, 1], [2, 2]]);
  assert.ok(res[0].ms < res[1].ms);
});

test('hadiah 100/50/25 lalu 5 untuk sisanya; yang tidak finish 0', () => {
  const { d, P, ids, goAt } = startRace(6);
  const F = RACE.FINISH_X, z = RACE.TRACK_Z;
  [1, 2, 3, 4, 5].forEach((id, i) => { d.position(id, F + 5, z, goAt + 12000 + i * 500); d.position(id, F - 5, z, goAt + 12100 + i * 500); });
  assert.equal(d.phase, 'race');                               // pemain 6 belum finish: ada waktu tambahan
  const ev = d.update(goAt + 12100 + 4 * 500 + RACE.FINISH_GRACE_MS + 10, P);
  const res = e(ev, 'result')[0].msg.ranking;
  assert.deepEqual(res.map((r) => r.rank), [1, 2, 3, 4, 5, 0]);
  assert.deepEqual(res.map((r) => r.reward), [100, 50, 25, 5, 5, 0]);
  assert.equal(res[5].id, 6);
  assert.equal(res[5].ms, null);
  assert.equal(ids.length, 6);
});

test('semua finish: hasil langsung keluar tanpa menunggu waktu tambahan', () => {
  const { d, P, goAt } = startRace(2);
  const F = RACE.FINISH_X, z = RACE.TRACK_Z;
  d.position(1, F + 5, z, goAt + 9000); d.position(1, F - 5, z, goAt + 9100);
  d.position(2, F + 5, z, goAt + 9400); d.position(2, F - 5, z, goAt + 9500);
  const ev = d.update(goAt + 9501, P);
  assert.equal(e(ev, 'result').length, 1);
  assert.equal(d.phase, 'result');
});

test('batas waktu lomba: tidak ada yang finish -> semua 0 koin', () => {
  const { d, P, goAt } = startRace(2);
  const ev = d.update(goAt + RACE.MAX_RACE_MS, P);
  const res = e(ev, 'result')[0].msg.ranking;
  assert.deepEqual(res.map((r) => [r.rank, r.reward]), [[0, 0], [0, 0]]);   // tidak bisa farming 5 koin dengan diam
});

test('hanya satu pemain finish: dapat juara 1, sisanya DNF setelah waktu tambahan', () => {
  const { d, P, goAt } = startRace(3);
  const F = RACE.FINISH_X, z = RACE.TRACK_Z;
  d.position(2, F + 5, z, goAt + 14000); d.position(2, F - 5, z, goAt + 14100);
  assert.equal(d.update(goAt + 14100 + RACE.FINISH_GRACE_MS - 1, P).length, 0);
  const ev = d.update(goAt + 14100 + RACE.FINISH_GRACE_MS, P);
  const res = e(ev, 'result')[0].msg.ranking;
  assert.deepEqual(res.map((r) => [r.id, r.rank, r.reward]), [[2, 1, 100], [1, 0, 0], [3, 0, 0]]);
});

test('provisional: event fin dikirim ke semua peserta dengan peringkat sementara', () => {
  const { d, goAt } = startRace(3);
  const F = RACE.FINISH_X, z = RACE.TRACK_Z;
  d.position(1, F + 5, z, goAt + 10000);
  const ev1 = d.position(1, F - 5, z, goAt + 10100);
  assert.deepEqual(ev1[0].ids.sort(), [1, 2, 3]);
  assert.equal(ev1[0].msg.id, 1); assert.equal(ev1[0].msg.rank, 1);
  d.position(3, F + 5, z, goAt + 11000);
  const ev3 = d.position(3, F - 5, z, goAt + 11100);
  assert.equal(ev3[0].msg.rank, 2);
  assert.deepEqual(d.position(1, F - 50, z, goAt + 12000), []);   // sudah finish: tidak dihitung lagi
});

test('pemain keluar di tengah lomba: tidak masuk hasil, lomba tetap selesai bila sisanya finish', () => {
  const { d, P, goAt } = startRace(3);
  const F = RACE.FINISH_X, z = RACE.TRACK_Z;
  d.leave(3, goAt + 3000); P.delete(3);
  d.position(1, F + 5, z, goAt + 9000); d.position(1, F - 5, z, goAt + 9100);
  d.position(2, F + 5, z, goAt + 9500); d.position(2, F - 5, z, goAt + 9600);
  const ev = d.update(goAt + 9601, P);
  const res = e(ev, 'result')[0].msg.ranking;
  assert.deepEqual(res.map((r) => r.id), [1, 2]);
  const back = d.update(goAt + 9601 + RACE.RESULT_MS, P);
  assert.deepEqual(e(back, 'back')[0].ids.sort(), [1, 2]);       // pemain 3 tidak diberi token kembali
});

test('setelah hasil ditampilkan, peserta dikembalikan dengan token teleport lalu kembali idle', () => {
  const { d, P, goAt } = startRace(2);
  const F = RACE.FINISH_X, z = RACE.TRACK_Z;
  d.position(1, F + 5, z, goAt + 8000); d.position(1, F - 5, z, goAt + 8100);
  d.position(2, F + 5, z, goAt + 8200); d.position(2, F - 5, z, goAt + 8300);
  const tEnd = goAt + 8301;
  d.update(tEnd, P);
  assert.deepEqual(d.update(tEnd + RACE.RESULT_MS - 1, P), []);
  const back = d.update(tEnd + RACE.RESULT_MS, P);
  assert.equal(back.length, 1);
  assert.equal(back[0].tp, true);
  assert.equal(back[0].msg.e, 'back');
  assert.equal(d.phase, 'idle');
  assert.equal(d.racers.size, 0);
});

test('siklus baru saat masih ada lomba berjalan: peserta dikembalikan dulu, lalu undangan baru', () => {
  const { d, P } = startRace(2);
  const ev = d.update(BASE + RACE.CYCLE_MS + 10, P);               // lomba belum selesai tapi sudah menit berikutnya
  assert.equal(e(ev, 'back').length, 1);
  assert.equal(e(ev, 'back')[0].tp, true);
  assert.equal(e(ev, 'open').length, 1);
  assert.equal(d.phase, 'invite');
  assert.equal(d.racers.size, 0);
});

test('server baru menyala di tengah siklus: tidak ada undangan tengah jalan, siklus berikutnya normal', () => {
  const d = new RaceDirector(), P = players(1, 2);
  assert.deepEqual(d.update(BASE + 30000, P), []);
  assert.equal(d.phase, 'idle');
  assert.equal(e(d.update(BASE + RACE.CYCLE_MS + 1, P), 'open').length, 1);
});

test('tick sangat terlambat melompati beberapa fase tanpa error', () => {
  const d = new RaceDirector(), P = players(1, 2);
  d.update(BASE + 100, P); d.join(1, BASE + 200); d.join(2, BASE + 300);
  const ev = d.update(BASE + RACE.INVITE_MS + RACE.COUNTDOWN_MS + 500, P);   // langsung lewat GO
  assert.equal(e(ev, 'grid').length, 2);
  assert.equal(e(ev, 'go').length, 1);
  assert.equal(d.phase, 'race');
});

test('shared/race: hadiah per peringkat & grid di atas aspal', async () => {
  const { rewardFor } = await import('../../shared/race.js');
  assert.deepEqual([1, 2, 3, 4, 10].map(rewardFor), [100, 50, 25, 5, 5]);
  assert.equal(rewardFor(0), 0);
  assert.equal(rewardFor(null), 0);
  assert.equal(rewardFor(1.5), 0);
  const slots = Array.from({ length: 10 }, (_, i) => gridPos(i));
  assert.equal(new Set(slots.map((s) => `${s[0]},${s[1]}`)).size, 10);
  for (const [x, z] of slots) {
    assert.ok(x <= E && x >= -E, `x ${x} di atas jalan`);
    assert.ok(Math.abs(z - RACE.TRACK_Z) <= 9, `z ${z} di dalam lebar jalan`);
    assert.ok(x > RACE.FINISH_X);
  }
});

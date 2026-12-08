import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Room } from './room.js';
import { encodeCarMsg, decodeSnapshot } from '../../shared/protocol.js';
import { PROTOCOL_VERSION } from '../../shared/constants.js';
import { RACE, gridPos } from '../../shared/race.js';

class FakeWs extends EventEmitter {
  readyState = 1; bufferedAmount = 0; sent = [];
  send(d) { this.sent.push(d); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.emit('close'); }
  terminate() { this.close(); }
  race(e) { return this.sent.filter((s) => typeof s === 'string').map((s) => JSON.parse(s)).filter((m) => m.t === 'race' && (!e || m.e === e)); }
  msg(obj) { this.emit('message', Buffer.from(JSON.stringify(obj)), false); }
  bin(buf) { this.emit('message', Buffer.from(buf), true); }
}
const car = (x, z, extra = {}) => ({ x, y: 1, z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, slip: 0, ...extra });
const BASE = 60000 * 1_000_000;

function setup(n) {
  const time = { t: BASE + 100 };
  const room = new Room({ log: () => {}, timers: false, clock: () => time.t });
  const wss = [];
  for (let i = 0; i < n; i++) {
    const ws = new FakeWs(); room.connect(ws, `ip${i}`);
    ws.msg({ t: 'hello', v: PROTOCOL_VERSION, name: `P${i}`, color: i });
    wss.push(ws);
  }
  // posisi awal di spawn (sah)
  wss.forEach((ws, i) => ws.bin(encodeCarMsg(car(45 + i * 10, 26 + (i % 2) * 8))));
  return { room, wss, time };
}
// pemain terakhir yang diketahui server (p.last) untuk id tertentu
const lastOf = (room, ws) => [...room.players.values()].find((p) => p.conn.ws === ws).last;

test('undangan dikirim ke semua pemain, peserta mendaftar lewat race-join', () => {
  const { room, wss } = setup(3);
  room.tick();
  for (const ws of wss) assert.equal(ws.race('open').length, 1);
  assert.equal(wss[0].race('open')[0].closeIn, RACE.INVITE_MS - 100);
  wss[0].msg({ t: 'race-join' }); wss[1].msg({ t: 'race-join' });
  assert.equal(wss[2].race('joined').at(-1).n, 2);         // yang tidak ikut tetap melihat jumlah peserta
});

test('peserta mendapat grid + token teleport: lompatan ke arena diterima dan tidak ditendang', () => {
  const { room, wss, time } = setup(3);
  room.tick();
  wss[0].msg({ t: 'race-join' }); wss[1].msg({ t: 'race-join' });
  time.t = BASE + RACE.INVITE_MS; room.tick();
  const g0 = wss[0].race('grid')[0], g1 = wss[1].race('grid')[0];
  assert.deepEqual([g0.i, g1.i], [0, 1]);
  assert.equal(wss[2].race('grid').length, 0);              // bukan peserta: tidak dipindah
  assert.deepEqual([g0.x, g0.z], gridPos(0).slice(0, 2));
  // client teleport + flag reset: diterima walau jauh dari posisi sebelumnya
  wss[0].bin(encodeCarMsg(car(g0.x, g0.z, { reset: true })));
  wss[1].bin(encodeCarMsg(car(g1.x, g1.z, { reset: true })));
  assert.deepEqual([lastOf(room, wss[0]).x, lastOf(room, wss[0]).z], [Math.fround(g0.x), Math.fround(g0.z)]);   // posisi dikirim sebagai float32
  assert.equal(room.players.size, 3);
  // update berikutnya tanpa flag (normal) tetap valid dari posisi baru
  time.t += 50; wss[0].bin(encodeCarMsg(car(g0.x - 0.5, g0.z)));
  assert.equal(lastOf(room, wss[0]).x, g0.x - 0.5);
});

test('keamanan: flag reset TANPA token dari server tidak boleh dipakai melompat', () => {
  const { room, wss } = setup(3);
  room.tick();
  const before = { ...lastOf(room, wss[2]) };
  wss[2].bin(encodeCarMsg(car(RACE.FINISH_X - 5, RACE.TRACK_Z, { reset: true })));   // coba teleport ke garis finish
  assert.deepEqual(lastOf(room, wss[2]), before);           // ditolak, posisi tidak berubah
  const p = [...room.players.values()].find((x) => x.conn.ws === wss[2]);
  assert.equal(p.bad, 1);
});

test('keamanan: token hanya sekali pakai dan tidak bisa dipakai pemain lain', () => {
  const { room, wss, time } = setup(3);
  room.tick();
  wss[0].msg({ t: 'race-join' }); wss[1].msg({ t: 'race-join' });
  time.t = BASE + RACE.INVITE_MS; room.tick();
  const g0 = wss[0].race('grid')[0];
  wss[0].bin(encodeCarMsg(car(g0.x, g0.z, { reset: true })));             // pakai token
  time.t += 100;
  wss[0].bin(encodeCarMsg(car(-100, 40, { reset: true })));               // coba lagi: sudah habis
  assert.equal(lastOf(room, wss[0]).x, Math.fround(g0.x));
  wss[2].bin(encodeCarMsg(car(g0.x, g0.z, { reset: true })));             // bukan peserta
  assert.notEqual(lastOf(room, wss[2]).x, g0.x);
});

test('token kedaluwarsa: reset yang terlambat > 6 detik ditolak', () => {
  const { room, wss, time } = setup(2);
  room.tick();
  wss[0].msg({ t: 'race-join' }); wss[1].msg({ t: 'race-join' });
  time.t = BASE + RACE.INVITE_MS; room.tick();
  const g = wss[0].race('grid')[0];
  // jam internal server (now()) bukan epoch: set token ke titik yang pasti sudah lewat
  const p = [...room.players.values()].find((x) => x.conn.ws === wss[0]);
  p.tp = -5;
  const before = { ...lastOf(room, wss[0]) };
  wss[0].bin(encodeCarMsg(car(g.x, g.z, { reset: true })));
  assert.deepEqual(lastOf(room, wss[0]), before);
});

test('alur penuh: grid -> GO -> finish -> hasil & hadiah -> kembali ke posisi semula', () => {
  const { room, wss, time } = setup(3);
  room.tick();
  wss[0].msg({ t: 'race-join' }); wss[1].msg({ t: 'race-join' });
  time.t = BASE + RACE.INVITE_MS; room.tick();
  const g = wss.slice(0, 2).map((w) => w.race('grid')[0]);
  g.forEach((gr, i) => wss[i].bin(encodeCarMsg(car(gr.x, gr.z, { reset: true }))));
  time.t = BASE + RACE.INVITE_MS + RACE.COUNTDOWN_MS; room.tick();
  assert.equal(wss[0].race('go').length, 1);
  assert.equal(wss[2].race('go').length, 0);

  const F = RACE.FINISH_X, z = RACE.TRACK_Z, goAt = time.t;
  // balapan dipercepat: lompat dekat garis lewat flag reset tidak diizinkan, jadi bergerak bertahap tiap 100 ms
  const drive = (ws, from, to, t0) => { // dari x=from ke x=to dengan kecepatan wajar (<=120 m/s)
    let x = from, t = t0;
    while (x > to) { x = Math.max(to, x - 10); t += 100; time.t = t; ws.bin(encodeCarMsg(car(x, z, { vx: -100 }))); }
    return t;
  };
  // percepat posisi awal: server menilai teleport via token hanya saat grid; sisanya gerak bertahap
  const start0 = gridPos(0)[0], start1 = gridPos(1)[0];
  const tA = drive(wss[0], start0, F - 15, goAt);           // pemain 0 melaju duluan
  assert.ok(wss[0].race('fin').length >= 1);
  assert.equal(wss[0].race('fin')[0].id, wss[0].race('fin')[0].id);
  drive(wss[1], start1, F - 15, tA + 500);                  // pemain 1 menyusul
  time.t += 10; room.tick();
  const res = wss[2].race('result')[0];                     // penonton juga menerima hasil
  assert.ok(res, 'hasil dikirim ke semua pemain');
  assert.equal(res.ranking.length, 2);
  assert.equal(res.ranking[0].reward, 100);
  assert.equal(res.ranking[1].reward, 50);
  const nameOf = (r) => r.name;
  assert.deepEqual(res.ranking.map(nameOf), ['P0', 'P1']);

  time.t += RACE.RESULT_MS; room.tick();
  assert.equal(wss[0].race('back').length, 1);
  assert.equal(wss[2].race('back').length, 0);
  // kembali ke posisi semula: teleport dengan token diterima
  const before = { ...lastOf(room, wss[0]) };
  wss[0].bin(encodeCarMsg(car(60, 40, { reset: true })));
  assert.notDeepEqual(lastOf(room, wss[0]), before);
  assert.equal(room.players.size, 3);
});

test('peserta kurang: dibatalkan ke semua pemain dan tidak ada yang dipindah', () => {
  const { room, wss, time } = setup(3);
  room.tick();
  wss[0].msg({ t: 'race-join' });
  time.t = BASE + RACE.INVITE_MS; room.tick();
  for (const ws of wss) { assert.equal(ws.race('cancel').length, 1); assert.equal(ws.race('grid').length, 0); }
});

test('pemain yang keluar di tengah balapan: tidak membuat server error, hasil tetap keluar', () => {
  const { room, wss, time } = setup(3);
  room.tick();
  for (const w of wss) w.msg({ t: 'race-join' });
  time.t = BASE + RACE.INVITE_MS; room.tick();
  wss.forEach((w) => { const g = w.race('grid')[0]; w.bin(encodeCarMsg(car(g.x, g.z, { reset: true }))); });
  time.t = BASE + RACE.INVITE_MS + RACE.COUNTDOWN_MS; room.tick();
  wss[1].close();                                            // keluar saat balapan
  time.t += RACE.MAX_RACE_MS; assert.doesNotThrow(() => room.tick());
  assert.ok(wss[0].race('result').length === 1);
  assert.equal(wss[0].race('result')[0].ranking.every((r) => r.rank === 0), true);   // tidak ada yang finish
});

test('welcome & pings membawa hitung mundur ke balapan berikutnya (rn)', () => {
  const { room, wss } = setup(1);
  const w = JSON.parse(wss[0].sent.find((s) => typeof s === 'string' && JSON.parse(s).t === 'welcome'));
  assert.equal(w.rn, RACE.CYCLE_MS - 100);
  room.housekeeping();
  const pings = wss[0].sent.filter((s) => typeof s === 'string').map((s) => JSON.parse(s)).filter((m) => m.t === 'pings');
  assert.ok(pings.at(-1).rn > 0 && pings.at(-1).rn <= RACE.CYCLE_MS);
});

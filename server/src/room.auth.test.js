import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Room } from './room.js';
import { Tickets } from './auth/tickets.js';
import { encodeCarMsg } from '../../shared/protocol.js';
import { PROTOCOL_VERSION } from '../../shared/constants.js';

class FakeWs extends EventEmitter {
  readyState = 1; bufferedAmount = 0; sent = [];
  send(d) { this.sent.push(d); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.emit('close'); }
  terminate() { this.close(); }
  json(type) { return this.sent.filter((s) => typeof s === 'string').map((s) => JSON.parse(s)).filter((m) => !type || m.t === type); }
  msg(obj) { this.emit('message', Buffer.from(JSON.stringify(obj)), false); }
  bin(buf) { this.emit('message', Buffer.from(buf), true); }
}
const car = (x, z, extra = {}) => ({ x, y: 1, z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, slip: 0, ...extra });
const tick = () => new Promise((r) => setImmediate(r));

function setup() {
  let mono = 0; const credits = [];
  const tickets = new Tickets();
  const room = new Room({ log: () => {}, timers: false, mono: () => mono, tickets, requireAuth: true, credit: async (uid, n) => { credits.push([uid, n]); return 1000 + credits.length; } });
  const join = (info, extra = {}) => { const ws = new FakeWs(); room.connect(ws, 'ip'); ws.msg({ t: 'hello', v: PROTOCOL_VERSION, ticket: tickets.issue(info), ...extra }); return ws; };
  return { room, tickets, credits, join, advance: (ms) => { mono += ms; } };
}
// mobil melaju lurus dengan kecepatan kmh selama detik, update tiap 100 ms
function drive(ws, adv, kmh, seconds, x0 = 0) {
  const v = kmh / 3.6; let x = x0;
  for (let i = 0; i < seconds * 10; i++) { adv(100); x += v * 0.1; ws.bin(encodeCarMsg(car(x, 0, { vx: -v }))); }
  return x;
}

test('requireAuth: tanpa/tiket salah/tiket kedaluwarsa ditolak; tiket sah menang dan nama/warna/mobil dari akun', () => {
  const { room, join, tickets } = setup();
  const noTicket = new FakeWs(); room.connect(noTicket, 'ip'); noTicket.msg({ t: 'hello', v: PROTOCOL_VERSION, name: 'Penyusup', color: 2 });
  assert.equal(noTicket.json('reject')[0].reason, 'auth'); assert.equal(room.players.size, 0);
  const bad = new FakeWs(); room.connect(bad, 'ip'); bad.msg({ t: 'hello', v: PROTOCOL_VERSION, ticket: 'ngawur' });
  assert.equal(bad.json('reject')[0].reason, 'auth');
  const ok = join({ userId: 7, name: 'Budi', color: 4, car: 'gtr' }, { name: 'PALSU', color: 9, car: 'kota' });   // klien mencoba menimpa
  const w = ok.json('welcome')[0]; assert.ok(w);
  const p = room.players.get(w.id);
  assert.deepEqual({ name: p.name, color: p.color, car: p.car, userId: p.userId }, { name: 'Budi', color: 4, car: 'gtr', userId: 7 });
  // tiket sekali pakai
  const t = tickets.issue({ userId: 8, name: 'X', color: 0, car: 'kota' });
  const a = new FakeWs(); room.connect(a, 'ip'); a.msg({ t: 'hello', v: PROTOCOL_VERSION, ticket: t });
  const b = new FakeWs(); room.connect(b, 'ip'); b.msg({ t: 'hello', v: PROTOCOL_VERSION, ticket: t });
  assert.ok(a.json('welcome')[0]); assert.equal(b.json('reject')[0].reason, 'auth');
});

test('Tickets: kedaluwarsa', () => {
  let t = 0; const tk = new Tickets({ ttlMs: 1000, clock: () => t });
  const x = tk.issue({ userId: 1 }); t = 999; assert.equal(tk.redeem(x).userId, 1);
  const y = tk.issue({ userId: 2 }); t = 5000; assert.equal(tk.redeem(y), null);
  assert.equal(tk.redeem(null), null); assert.equal(tk.redeem({}), null);
});

test('akun yang sama masuk lagi: koneksi lama ditendang', () => {
  const { room, join } = setup();
  const first = join({ userId: 5, name: 'A', color: 0, car: 'kota' });
  const second = join({ userId: 5, name: 'A', color: 0, car: 'kota' });
  assert.equal(first.json('kicked').length, 1); assert.equal(room.players.size, 1);
  assert.ok(second.json('welcome')[0]);
});

test('koin ngebut dihitung SERVER dari perpindahan: >100 km/j 1/dtk, >200 km/j 3/dtk, pelan 0, klaim kecepatan palsu tak berguna', async () => {
  const { room, join, credits, advance } = setup();
  const fast = join({ userId: 1, name: 'F', color: 0, car: 'kota' }), slow = join({ userId: 2, name: 'S', color: 1, car: 'kota' }), liar = join({ userId: 3, name: 'L', color: 2, car: 'kota' });
  // mereka mengemudi bersamaan: sisipkan per langkah
  const xs = { f: -350, s: -350, l: 0 };   // mulai di tepi kota
  const stepAll = (ms) => {
    advance(ms);
    xs.f += (250 / 3.6) * (ms / 1000); xs.s += (60 / 3.6) * (ms / 1000);   // l diam di tempat
    fast.bin(encodeCarMsg(car(xs.f, 10, { vx: -(250 / 3.6) })));
    slow.bin(encodeCarMsg(car(xs.s, 20, { vx: -(60 / 3.6) })));
    liar.bin(encodeCarMsg(car(0, 30, { vx: -80 })));          // melapor 288 km/j padahal tidak bergerak
  };
  for (let i = 0; i < 50; i++) stepAll(100);                    // 5 detik (347 m: tetap di dalam batas kota)
  for (const p of room.players.values()) room.flushEarnings(p);
  await tick();
  const by = (uid) => credits.filter((c) => c[0] === uid).reduce((a, c) => a + c[1], 0);
  assert.ok(by(1) >= 12 && by(1) <= 15, `250 km/j ~3/dtk selama ~5 dtk: ${by(1)}`);
  assert.equal(by(2), 0, 'di bawah 100 km/j tidak dapat koin');
  assert.equal(by(3), 0, 'melapor cepat tapi diam: tidak dapat koin');
});

test('koin dikirim ke klien sebagai pesan coins (saldo dari DB)', async () => {
  const { room, join, advance } = setup();
  const ws = join({ userId: 1, name: 'F', color: 0, car: 'kota' });
  drive(ws, advance, 150, 6);
  room.flushEarnings([...room.players.values()][0]); await tick();
  const m = ws.json('coins')[0]; assert.ok(m); assert.equal(m.why, 'speed'); assert.ok(m.delta >= 3); assert.ok(m.coins >= 1001);
});

test('hadiah balapan dikredit server per peringkat; pemain legacy (tanpa akun) tidak dikredit', async () => {
  const { room, join, credits } = setup();
  const a = join({ userId: 1, name: 'A', color: 0, car: 'kota' }), b = join({ userId: 2, name: 'B', color: 1, car: 'kota' });
  const ia = a.json('welcome')[0].id, ib = b.json('welcome')[0].id;
  room.runRace([{ ids: null, msg: { t: 'race', e: 'result', ranking: [{ id: ia, name: 'A', rank: 1, ms: 1, reward: 100 }, { id: ib, name: 'B', rank: 2, ms: 2, reward: 50 }, { id: 99, name: '?', rank: 0, ms: null, reward: 0 }] } }]);
  await tick();
  assert.deepEqual(credits.sort((x, y) => x[0] - y[0]), [[1, 100], [2, 50]]);
  assert.equal(a.json('coins')[0].why, 'race');
});

test('teleport balapan mengulang jendela kecepatan (lompatan tidak dihitung sebagai ngebut)', async () => {
  const { room, join, credits, advance } = setup();
  const ws = join({ userId: 1, name: 'A', color: 0, car: 'kota' });
  const p = [...room.players.values()][0];
  drive(ws, advance, 10, 1);
  p.tp = 1e9;   // server baru memerintahkan teleport
  advance(600); ws.bin(encodeCarMsg(car(1500, 0, { reset: true })));
  advance(600); ws.bin(encodeCarMsg(car(1500.1, 0)));
  room.flushEarnings(p); await tick();
  assert.equal(credits.length, 0);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Room, cleanName } from './room.js';
import { encodeCarMsg, encodePropsMsg, decodeSnapshot } from '../../shared/protocol.js';
import { PROTOCOL_VERSION, MAX_PLAYERS } from '../../shared/constants.js';

class FakeWs extends EventEmitter {
  readyState = 1; bufferedAmount = 0; sent = [];
  send(d) { this.sent.push(d); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.emit('close'); }
  terminate() { this.close(); }
  json(type) { return this.sent.filter((s) => typeof s === 'string').map((s) => JSON.parse(s)).filter((m) => !type || m.t === type); }
  binary() { return this.sent.filter((s) => typeof s !== 'string'); }
  msg(obj) { this.emit('message', Buffer.from(JSON.stringify(obj)), false); }
  bin(buf) { this.emit('message', Buffer.from(buf), true); }
}

const car = (x, z, extra = {}) => ({ x, y: 1, z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, slip: 0, ...extra });
const prop = (id, x, sleep = false) => ({ id, sleep, x, y: 0.5, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });

function setup(n) {
  const room = new Room({ log: () => {}, timers: false });
  const wss = [];
  for (let i = 0; i < n; i++) {
    const ws = new FakeWs(); room.connect(ws, `ip${i}`);
    ws.msg({ t: 'hello', v: PROTOCOL_VERSION, name: `P${i}`, color: i });
    wss.push(ws);
  }
  return { room, wss, id: (ws) => ws.json('welcome')[0].id };
}

test('join: welcome, join broadcast, dan room penuh di pemain ke-11', () => {
  const { room, wss } = setup(MAX_PLAYERS);
  assert.equal(room.players.size, MAX_PLAYERS);
  assert.equal(wss[0].json('join').length, MAX_PLAYERS - 1);
  assert.equal(wss[MAX_PLAYERS - 1].json('welcome')[0].players.length, MAX_PLAYERS - 1);
  const slots = wss.map((w) => w.json('welcome')[0].slot);
  assert.deepEqual([...slots].sort((a, b) => a - b), [...Array(MAX_PLAYERS).keys()]);

  const extra = new FakeWs(); room.connect(extra);
  assert.equal(extra.json('info')[0].n, MAX_PLAYERS);
  extra.msg({ t: 'hello', v: PROTOCOL_VERSION, name: 'telat' });
  assert.deepEqual(extra.json('reject')[0], { t: 'reject', reason: 'full' });
  assert.equal(room.players.size, MAX_PLAYERS);

  // slot yang kosong dipakai lagi
  wss[3].close();
  extra.msg({ t: 'hello', v: PROTOCOL_VERSION, name: 'telat' });
  assert.equal(extra.json('welcome')[0].slot, wss[3].json('welcome')[0].slot);
});

test('join: versi protokol beda ditolak', () => {
  const room = new Room({ log: () => {}, timers: false });
  const ws = new FakeWs(); room.connect(ws);
  ws.msg({ t: 'hello', v: PROTOCOL_VERSION + 1, name: 'lama' });
  assert.equal(ws.json('reject')[0].reason, 'version');
  assert.equal(room.players.size, 0);
});

test('mobil pilihan diteruskan ke pemain lain; id tak dikenal jadi mobil awal', () => {
  const room = new Room({ log: () => {}, timers: false });
  const a = new FakeWs(), b = new FakeWs(), c = new FakeWs();
  for (const w of [a, b, c]) room.connect(w);
  a.msg({ t: 'hello', v: PROTOCOL_VERSION, name: 'A', car: 'gtr' });
  b.msg({ t: 'hello', v: PROTOCOL_VERSION, name: 'B', car: '<script>' });
  c.msg({ t: 'hello', v: PROTOCOL_VERSION, name: 'C' });
  assert.equal(b.json('welcome')[0].players[0].car, 'gtr');       // B melihat mobil A
  assert.equal(a.json('join')[0].p.car, 'kota');                  // id ngawur dibersihkan
  assert.equal(c.json('welcome')[0].players.find((p) => p.name === 'C' || p.name === 'B').car, 'kota');
});

test('nama dibersihkan dan dipotong', () => {
  assert.equal(cleanName('  <b>Budi</b>\u0007  ', 1), 'bBudi/b');
  assert.equal(cleanName('', 4), 'Pemain 4');
  assert.equal(cleanName('x'.repeat(40), 1).length, 16);
});

test('state mobil diteruskan lewat snapshot; teleport & kecepatan mustahil ditolak', () => {
  const { room, wss, id } = setup(2);
  const [a, b] = wss;
  a.bin(encodeCarMsg(car(45, 26)));
  room.tick();
  const got = [];
  decodeSnapshot(new Uint8Array(b.binary().at(-1)).slice().buffer, (pid, t, s) => got.push({ pid, s }), () => {});
  assert.equal(got.length, 1);
  assert.equal(got[0].pid, id(a));
  assert.equal(got[0].s.x, 45);

  a.bin(encodeCarMsg(car(250, 26)));                 // lompat 205 m dalam sekejap
  a.bin(encodeCarMsg(car(46, 26, { vx: 300, vz: 300 })));    // 424 m/s: di atas MAX_SPEED
  a.bin(encodeCarMsg(car(999, 26)));                 // di luar kota
  assert.equal(room.players.get(id(a)).last.x, 45);
  assert.equal(room.players.get(id(a)).bad, 3);
  a.bin(encodeCarMsg(car(46, 26)));
  assert.equal(room.players.get(id(a)).last.x, 46);
  assert.equal(room.players.get(id(a)).bad, 0);

  // diam lama lalu teleport tetap ditolak
  room.players.get(id(a)).lastAt -= 5000;
  a.bin(encodeCarMsg(car(-200, -200)));
  assert.equal(room.players.get(id(a)).last.x, 46);
});

test('update tidak valid terus-menerus berujung kick', () => {
  const { room, wss } = setup(1);
  const [a] = wss;
  a.bin(encodeCarMsg(car(45, 26)));
  for (let i = 0; i < 41; i++) a.bin(encodeCarMsg(car(200, 200)));
  assert.equal(a.json('kicked').length, 1);
  assert.equal(room.players.size, 0);
});

test('props: claim, state hanya dari owner, release membawa pose akhir', () => {
  const { room, wss, id } = setup(2);
  const [a, b] = wss;
  a.msg({ t: 'claim', ids: [5, 6] });
  assert.deepEqual(b.json('own').at(-1), { t: 'own', o: id(a), ids: [5, 6] });

  // b mencoba merebut: ditolak dan diberi tahu owner sebenarnya
  b.msg({ t: 'claim', ids: [5] });
  assert.equal(b.json('own').at(-1).o, id(a));
  assert.equal(room.props.get(5).owner, id(a));

  b.bin(encodePropsMsg([prop(5, 99)]));              // bukan owner: diabaikan
  assert.equal(room.props.get(5).s, null);
  a.bin(encodePropsMsg([prop(5, 10), prop(6, 11, true)]));
  assert.equal(room.props.get(5).s[0], 10);
  room.tick();
  let n = 0; decodeSnapshot(new Uint8Array(b.binary().at(-1)).slice().buffer, () => {}, () => n++);
  assert.equal(n, 2);

  a.msg({ t: 'release', ids: [6] });
  const rel = b.json('own').at(-1);
  assert.equal(rel.o, 0); assert.deepEqual(rel.ids, [6]); assert.equal(rel.s[0][0], 6); assert.equal(rel.s[0][1], 11);

  // pemain baru melihat state props yang sudah berpindah
  const c = new FakeWs(); room.connect(c); c.msg({ t: 'hello', v: PROTOCOL_VERSION, name: 'C' });
  const snap = c.json('welcome')[0].props;
  assert.deepEqual(snap.find((p) => p.i === 5).o, id(a));
  assert.equal(snap.find((p) => p.i === 6).s[0], 11);
});

test('props owner yang diam lebih dari batas boleh direbut', () => {
  const { room, wss, id } = setup(2);
  const [a, b] = wss;
  a.msg({ t: 'claim', ids: [1] });
  room.props.get(1).t -= 10_000;
  b.msg({ t: 'claim', ids: [1] });
  assert.equal(room.props.get(1).owner, id(b));
});

test('pemain keluar: props miliknya dilepas dan leave dibroadcast', () => {
  const { room, wss, id } = setup(2);
  const [a, b] = wss;
  a.msg({ t: 'claim', ids: [2] });
  a.bin(encodePropsMsg([prop(2, 7)]));
  const aid = id(a);
  a.close();
  assert.equal(room.props.get(2).owner, 0);
  const own = b.json('own').at(-1);
  assert.equal(own.o, 0); assert.equal(own.s[0][1], 7);
  assert.deepEqual(b.json('leave').at(-1), { t: 'leave', id: aid });
});

test('spam pesan berujung kick', () => {
  const { room, wss } = setup(1);
  for (let i = 0; i < 401; i++) wss[0].msg({ t: 'noop' });
  assert.equal(room.players.size, 0);
});

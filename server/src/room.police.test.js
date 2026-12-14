import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Room } from './room.js';
import { encodeCarMsg, decodeSnapshot } from '../../shared/protocol.js';
import { PROTOCOL_VERSION } from '../../shared/constants.js';
import { POLICE, STATION, BRIDGE, ISLAND, ROAD_END_X } from '../../shared/bridge.js';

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

function setup(n = 2) {
  let mono = 0;
  const room = new Room({ log: () => {}, timers: false, mono: () => mono, wall: () => mono });   // jam wall ikut waktu simulasi: pembatas pesan/detik tidak terpicu
  const wss = [];
  for (let i = 0; i < n; i++) { const ws = new FakeWs(); room.connect(ws, `ip${i}`); ws.msg({ t: 'hello', v: PROTOCOL_VERSION, name: `P${i}`, color: i }); wss.push(ws); }
  return { room, wss, adv: (ms) => { mono += ms; }, id: (ws) => ws.json('welcome')[0].id, now: () => mono };
}
// pemain 0 melaju ke TIMUR di jalan jembatan (z=30) selama `sec` detik pada `kmh`; pemain lain diam. tiap 50 ms: update + tick
function run(S, sec, kmh, { x0 = 400, z = BRIDGE.Z, stopAt = null } = {}) {
  const v = kmh / 3.6; let x = S.x ?? x0, zz = S.z ?? z;   // lanjut dari posisi terakhir (lompatan = ditolak server)
  for (let t = 0; t < sec; t += 0.05) {
    S.adv(50);
    if (stopAt === null || x < stopAt) x = Math.min(ROAD_END_X, x + v * 0.05);
    S.wss[0].bin(encodeCarMsg(car(x, zz, { vx: v })));
    for (let i = 1; i < S.wss.length; i++) S.wss[i].bin(encodeCarMsg(car(0, 0)));
    S.room.tick();
  }
  S.x = x; S.z = zz;
  return x;
}

test('ngebut > 100 km/j di jembatan: semua pemain menerima pesan chase + state (siapa yang dikejar) dan snapshot memuat mobil polisi 250-253', () => {
  const S = setup(3);
  run(S, 3.0, 95);
  assert.equal(S.wss[1].json('police').filter((m) => m.e === 'chase').length, 0, '95 km/j aman');
  run(S, 5, 160);
  for (const ws of S.wss) {
    const chase = ws.json('police').find((m) => m.e === 'chase');
    assert.ok(chase, 'semua pemain diberi tahu'); assert.equal(chase.name, 'P0');
    const st = ws.json('police').filter((m) => m.e === 'state').at(-1);
    assert.deepEqual(st.chases.map((c) => c.name), ['P0']); assert.equal(st.cars.length, 4);
  }
  const ids = new Set();
  const snap = S.wss[2].binary().at(-1);
  decodeSnapshot(new Uint8Array(snap).slice().buffer, (id) => ids.add(id), () => {});
  for (const pid of [250, 251, 252, 253]) assert.ok(ids.has(pid), `snapshot memuat ${pid}`);
  assert.ok(![...ids].some((i) => i > 199 && i < 250), 'id pemain tidak menabrak id polisi');
});

test('pemain baru yang masuk saat pengejaran langsung melihat keadaan polisi (welcome.police)', () => {
  const S = setup(2);
  run(S, 6, 160);
  const ws = new FakeWs(); S.room.connect(ws, 'ipX'); ws.msg({ t: 'hello', v: PROTOCOL_VERSION, name: 'Baru' });
  const w = ws.json('welcome')[0];
  assert.deepEqual(w.police.chases.map((c) => c.name), ['P0']); assert.equal(w.police.cars.length, 4);
});

test('ditangkap: berhenti -> hanya target menerima busted, lainnya arrest; setelah ARREST_MS dilepas di depan Pos Polisi dan teleport diterima', () => {
  const S = setup(2);
  const x = run(S, 5, 160);
  assert.ok(S.wss[0].json('police').some((m) => m.e === 'chase'));
  // berhenti total di jalan
  let arrested = null;
  for (let t = 0; t < 90 && !arrested; t += 0.05) {
    S.adv(50); S.wss[0].bin(encodeCarMsg(car(x, BRIDGE.Z))); S.wss[1].bin(encodeCarMsg(car(0, 0))); S.room.tick();
    arrested = S.wss[0].json('police').find((m) => m.e === 'busted');
  }
  assert.ok(arrested, 'target menerima busted'); assert.equal(arrested.ms, POLICE.ARREST_MS);
  assert.ok(S.wss[1].json('police').some((m) => m.e === 'arrest' && m.name === 'P0'), 'pemain lain melihat penangkapan');
  assert.ok(!S.wss[0].json('police').some((m) => m.e === 'arrest'), 'target tidak menerima broadcast ganda');
  assert.equal(S.room.police.active().length, 0);
  const p0 = [...S.room.players.values()][0];
  assert.ok(p0.arrest);
  // sebelum waktunya: belum ada release
  for (let t = 0; t < POLICE.ARREST_MS / 1000 - 1; t += 0.05) { S.adv(50); S.room.tick(); }
  assert.equal(S.wss[0].json('police').filter((m) => m.e === 'release').length, 0);
  for (let t = 0; t < 2; t += 0.05) { S.adv(50); S.room.tick(); }
  const rel = S.wss[0].json('police').find((m) => m.e === 'release');
  assert.ok(rel, 'dilepas'); assert.deepEqual([rel.x, rel.z], [STATION.RELEASE.x, STATION.RELEASE.z]);
  // klien teleport (flag reset) ke pos polisi: diterima karena server memberi izin
  S.wss[0].bin(encodeCarMsg(car(rel.x, rel.z, { reset: true })));
  assert.equal(p0.last.x, rel.x, 'teleport diterima'); assert.equal(p0.bad, 0);
  // kebal sementara: ngebut lagi tidak langsung dikejar
  S.x = rel.x; S.z = rel.z; run(S, 3, 170);   // di pulau, tepat setelah dilepas
  assert.equal(S.room.police.chases.size, 0);
});

test('area sah: jembatan & pulau diterima, laut & luar peta ditolak; jatuh ke laut -> respawn boleh melompat', () => {
  const S = setup(1);
  const p = [...S.room.players.values()][0];
  let cx = 380, cz = BRIDGE.Z;
  const hop = (x, z, y = 1, extra = {}) => { S.adv(100); S.wss[0].bin(encodeCarMsg({ ...car(x, z, { vx: -150, ...extra }), y })); };
  // bergerak bertahap (<= 12 m per update) supaya aturan lompatan tidak ikut campur
  const go = (x, z, y = 1) => { while (Math.hypot(x - cx, z - cz) > 0.01) { const d = Math.hypot(x - cx, z - cz), k = Math.min(1, 12 / d); const nx = cx + (x - cx) * k, nz = cz + (z - cz) * k; hop(nx, nz, y); if (Math.abs(p.last.x - nx) > 1e-3 || Math.abs(p.last.z - nz) > 1e-3) return false;   cx = nx; cz = nz; } return true; };
  hop(cx, cz);
  assert.ok(go(460, BRIDGE.Z), 'di jembatan');
  assert.equal(go(460, BRIDGE.Z + 40), false, 'laut di samping jembatan ditolak');
  assert.ok(p.last.z < BRIDGE.Z + 15);
  cz = p.last.z;
  assert.ok(go(ISLAND.X0 + 30, BRIDGE.Z), 'sampai di pulau');
  assert.ok(go(ISLAND.X0 + 40, BRIDGE.Z + 60), 'di dalam pulau');
  assert.equal(go(ISLAND.X1 + 60, BRIDGE.Z + 60), false, 'luar pulau ditolak (laut)');
  cx = p.last.x; cz = p.last.z;
  hop(cx, cz, -15); assert.equal(p.last.y, -15, 'jatuh ke laut masih sah sampai y -20');
  hop(40, 30, 1, { reset: true });
  assert.equal(p.last.x, 40, 'respawn setelah jatuh diterima');
  hop(300, -300, 1, { reset: true });
  assert.equal(p.last.x, 40, 'reset biasa tanpa izin: lompatan jauh ditolak');
});

test('balapan: pemain peserta balapan tidak dikejar', () => {
  const S = setup(2);
  const p0 = [...S.room.players.values()][0];
  void p0; S.room.racing = () => true;   // peserta balapan
  run(S, 8, 200);
  assert.equal(S.room.police.chases.size, 0);
});

test('kota aman: ngebut 200 km/j di dalam kota tidak pernah dikejar; masuk jembatan baru dikejar', () => {
  const S = setup(2);
  const p0 = [...S.room.players.values()][0];
  // di kota: jalan lingkar utara dari x=-300 ke timur (kecepatan terukur server > 100 km/j)
  S.x = -300; S.z = -330; run(S, 10, 200);
  assert.ok(p0.kmh > 150, 'kecepatan terukur tinggi');
  assert.equal(S.room.police.chases.size, 0, 'kota aman');
  assert.equal(S.wss[1].json('police').filter((m) => m.e === 'chase').length, 0);
  // gerbang: teleport tidak ada, jadi mulai langsung di pangkal jembatan (pemain lain mulai di sana)
  const T = setup(1); T.x = BRIDGE.X0 + 5; T.z = BRIDGE.Z; run(T, 4, 200);
  assert.equal(T.room.police.chases.size, 1, 'di jembatan dikejar');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Room } from './room.js';
import { encodeCarMsg, decodeSnapshot } from '../../shared/protocol.js';
import { PROTOCOL_VERSION } from '../../shared/constants.js';
import { POLICE, STATION, BRIDGE, ISLAND, ROAD_END_X, QUEST } from '../../shared/bridge.js';
import { Tickets } from './auth/tickets.js';
import { ROBBER } from '../../shared/robber.js';
import { GRANNY } from '../../shared/granny.js';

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
  assert.ok(rel, 'dilepas'); assert.equal(rel.mode, 'jail'); assert.deepEqual([rel.x, rel.z], [QUEST.JAIL.x, QUEST.JAIL.z], 'dikurung di dalam garasi');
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


/* ---------------- misi: penjara garasi, kabur, hadiah ---------------- */
function setupQuest(info, n = 1, adminCode = 'KODE-ADMIN-UJI') {
  let mono = 0; const calls = { stage: [], fine: [], complete: [] };
  const tickets = new Tickets();
  const quest = {
    setStage: async (u, st) => { calls.stage.push([u, st]); },
    fine: async (u) => { calls.fine.push(u); return { fine: 250, coins: 250, save: {} }; },
    complete: async (u) => { calls.complete.push(u); return { first: true, coins: 1250, save: { skins: ['police'], skin: null, coins: 1250 } }; },
  };
  const robber = {
    accept: async (u) => { calls.rAccept = (calls.rAccept || 0) + 1; return { stage: 'active', n: 0 }; },
    caught: async (u) => { calls.rn = (calls.rn || 0) + 1; return { stage: calls.rn >= ROBBER.NEED ? 'ready' : 'active', n: calls.rn }; },
    claim: async (u) => { calls.rClaim = (calls.rClaim || 0) + 1; return { coins: 4000, robber: { stage: 'done', n: ROBBER.NEED } }; },
  };
  const granny = {
    accept: async () => { calls.gAccept = (calls.gAccept || 0) + 1; return { stage: 'search' }; },
    found: async () => { calls.gFound = (calls.gFound || 0) + 1; return { stage: 'chase' }; },
    complete: async () => { calls.gDone = (calls.gDone || 0) + 1; return { save: { cars: ['kota', 'f40'], car: 'kota' }, granny: { stage: 'done' } }; },
  };
  const admin = { code: adminCode, grant: async (u) => { calls.admin = (calls.admin || 0) + 1; return { coins: 1000000000, cars: ['kota', 'coupe', 'muscle', 'gtr'], skins: ['police'] }; } };
  const room = new Room({ log: () => {}, timers: false, mono: () => mono, wall: () => mono, tickets, requireAuth: true, quest, admin, robber, granny, credit: async (u, n) => { (calls.credit = calls.credit || []).push([u, n]); return 5000 + n; } });
  const ws = new FakeWs(); room.connect(ws, 'ip0');
  ws.msg({ t: 'hello', v: PROTOCOL_VERSION, ticket: tickets.issue({ userId: 7, name: 'Q', color: 0, car: 'kota', skin: null, stage: null, done: false, ...info }) });
  const others = [];
  for (let i = 1; i < n; i++) { const o = new FakeWs(); room.connect(o, `ip${i}`); o.msg({ t: 'hello', v: PROTOCOL_VERSION, ticket: tickets.issue({ userId: 100 + i, name: `O${i}`, color: i, car: 'kota' }) }); others.push(o); }
  const p = [...room.players.values()][0];
  const S = { room, ws, p, others, calls, adv: (ms) => { mono += ms; }, now: () => mono };
  S.send = (x, z, extra = {}) => { S.adv(50); ws.bin(encodeCarMsg(car(x, z, extra))); room.tick(); };
  S.tick = (sec) => { for (let t = 0; t < sec; t += 0.05) { S.adv(50); room.tick(); } };
  S.msgs = (e) => ws.json('police').filter((m) => m.e === e);
  return S;
}
const flush = () => new Promise((r) => setImmediate(r));

test('misi: ditangkap pertama kali -> sinematik -> dikurung di dalam garasi (tahap jail, tersimpan), tidak dikejar selama di penjara', async () => {
  const S = setupQuest({});
  S.p.last = { x: 600, y: 0.5, z: BRIDGE.Z };
  S.room.police.chases.set(S.p.id, { since: 0, arrestT: 0, farT: 0, calmT: 0, name: 'Q', forced: false });
  await S.room.arrest({ id: S.p.id });
  assert.equal(S.p.arrest.mode, 'jail'); assert.equal(S.p.quest, 'jail');
  const busted = S.msgs('busted')[0]; assert.equal(busted.mode, 'jail'); assert.equal(busted.quest, true); assert.equal(busted.fine, 0);
  assert.deepEqual(S.calls.stage.at(-1), [7, 'jail']);
  S.tick(POLICE.ARREST_MS / 1000 + 0.2);
  const rel = S.msgs('release')[0]; assert.equal(rel.mode, 'jail'); assert.deepEqual([rel.x, rel.z], [QUEST.JAIL.x, QUEST.JAIL.z]);
  S.ws.bin(encodeCarMsg(car(rel.x, rel.z, { reset: true }))); assert.equal(S.p.last.x, rel.x, 'teleport ke dalam garasi diterima');
  // ngebut di dalam garasi tidak memicu polisi
  S.tick(1);
  assert.equal(S.room.police.chases.size, 0);
});

test('misi: pintu garasi harus ditabrak 5 kali dengan >= 7 km/jam; pelan/jauh/terlalu cepat berturut-turut tidak dihitung', async () => {
  const S = setupQuest({ stage: 'jail' });
  const jail = S.msgs('resume')[0]; assert.equal(jail.stage, 'jail'); assert.equal(jail.need, QUEST.DOOR_HITS);
  S.ws.bin(encodeCarMsg(car(jail.x, jail.z, { reset: true })));   // resume memberi izin teleport
  const hit = (kmh) => { S.adv(700); S.room.onPolice(S.p, { e: 'door-hit', kmh }); };
  S.ws.bin(encodeCarMsg(car(QUEST.JAIL.x, 5)));                    // jauh dari pintu
  S.send(QUEST.JAIL.x, 5); hit(30); assert.equal(S.p.hits, 0, 'jauh dari pintu: tidak dihitung');
  S.send(QUEST.JAIL.x, 13);                                         // dekat pintu
  hit(6.9); assert.equal(S.p.hits, 0, 'di bawah 7 km/jam tidak dihitung');
  hit(7); assert.equal(S.p.hits, 1);
  S.room.onPolice(S.p, { e: 'door-hit', kmh: 40 }); assert.equal(S.p.hits, 1, 'terlalu rapat dengan tabrakan sebelumnya');
  hit(25); hit(12); hit(9);
  assert.equal(S.msgs('door').map((m) => m.hits).join(','), '1,2,3,4');
  assert.equal(S.msgs('exit').length, 0);
  hit(50);
  assert.equal(S.p.quest, 'escape'); const ex = S.msgs('exit')[0];
  assert.ok(ex); assert.deepEqual([ex.x, ex.z], [QUEST.EXIT.x, QUEST.EXIT.z]); assert.equal(ex.ms, QUEST.EXIT_MS);
  assert.deepEqual(S.calls.stage.at(-1), [7, 'escape']);
  // tahap lain tidak bisa mengklaim tabrakan pintu
  const N = setupQuest({}); N.room.onPolice(N.p, { e: 'door-hit', kmh: 30 }); assert.equal(N.p.hits, 0);
});

test('misi: tahap kabur = pengejaran PAKSA (tetap dikejar walau pelan/jauh), baru mulai setelah sinematik keluar', () => {
  const S = setupQuest({ stage: 'escape' });
  const r = S.msgs('resume')[0]; assert.equal(r.stage, 'escape'); assert.deepEqual([r.x, r.z], [QUEST.EXIT.x, QUEST.EXIT.z]);
  S.ws.bin(encodeCarMsg(car(r.x, r.z, { reset: true })));
  S.tick(2);
  const ch = S.room.police.chases.get(S.p.id); assert.ok(ch && ch.forced, 'pengejaran paksa'); assert.ok(S.room.police.carsOf(S.p.id).length >= 1);
  // pelan 30 detik: pengejaran paksa tidak berhenti karena "tenang"
  for (let t = 0; t < POLICE.CALM_S + 3; t += 0.05) { S.adv(50); S.room.tick(); for (const c of S.room.police.carsOf(S.p.id)) { c.x = 600; c.speed = 0; } }   // polisi dibekukan jauh: tidak ada penangkapan, hanya diuji bahwa tidak 'lolos'
  assert.ok(S.room.police.chases.has(S.p.id), 'tidak lolos karena tenang');
});

test('misi: tertangkap lagi saat kabur -> koin dipotong setengah, sinematik escort, dibawa ke kota, tahap dihapus', async () => {
  const S = setupQuest({ stage: 'escape' });
  S.p.last = { x: 700, y: 0.5, z: BRIDGE.Z };
  await S.room.arrest({ id: S.p.id });
  const b = S.msgs('busted')[0]; assert.equal(b.mode, 'escort'); assert.equal(b.fine, 250); assert.equal(b.quest, false);
  assert.deepEqual(S.calls.fine, [7]); assert.equal(S.ws.json('coins').find((m) => m.why === 'fine').delta, -250);
  assert.equal(S.p.quest, null); assert.deepEqual(S.calls.stage.at(-1), [7, null]);
  S.tick(QUEST.ESCORT_MS / 1000 + 0.2);
  const rel = S.msgs('release')[0]; assert.equal(rel.mode, 'escort'); assert.deepEqual([rel.x, rel.z], [QUEST.CITY.x, QUEST.CITY.z]);
});

test('misi: sampai kota -> complete: pengejaran berhenti, 1.000 koin + Skin Polisi, pemain lain diberi tahu, kebal sementara', async () => {
  const S = setupQuest({ stage: 'escape' }, 2);
  S.send(700, BRIDGE.Z); S.p.last = { x: 700, y: 0.5, z: BRIDGE.Z };
  S.p.cine = 0; S.tick(1);
  assert.ok(S.room.police.chases.has(S.p.id));
  S.p.last = { x: QUEST.WIN_X - 5, y: 0.5, z: BRIDGE.Z };
  S.room.tick(); await flush();
  const c = S.msgs('complete')[0]; assert.ok(c); assert.equal(c.first, true); assert.equal(c.reward, 1000); assert.deepEqual(c.save.skins, ['police']);
  assert.equal(S.room.police.chases.size, 0); assert.equal(S.p.quest, null); assert.equal(S.p.done, true);
  assert.deepEqual(S.calls.complete, [7]); assert.equal(S.ws.json('coins').find((m) => m.why === 'quest').delta, 1000);
  assert.ok(S.others[0].json('police').some((m) => m.e === 'won' && m.name === 'Q'));
  S.tick(2); assert.equal(S.room.police.chases.size, 0, 'tidak langsung dikejar lagi');
});

test('misi selesai: ditangkap lagi tanpa skin -> escort tanpa denda & tanpa misi; berskin polisi -> tidak dikejar sama sekali', async () => {
  const D = setupQuest({ done: true });
  D.p.last = { x: 650, y: 0.5, z: BRIDGE.Z };
  await D.room.arrest({ id: D.p.id });
  const b = D.msgs('busted')[0]; assert.equal(b.mode, 'escort'); assert.equal(b.fine, 0); assert.equal(D.calls.fine.length, 0); assert.equal(D.p.quest, null);
  const K = setupQuest({ done: true, skin: 'police' });
  K.p.last = { x: 600, y: 0.5, z: BRIDGE.Z }; K.send(520, BRIDGE.Z, { vx: 60 });
  let x = 520; for (let t = 0; t < 8; t += 0.05) { x += 55 * 0.05; K.adv(50); K.ws.bin(encodeCarMsg(car(Math.min(x, 940), BRIDGE.Z, { vx: 55 }))); K.room.tick(); }
  assert.equal(K.room.police.chases.size, 0, 'skin polisi: tidak dikejar');
  assert.equal(K.p.skin, 'police');
});


/* ---------------- peralatan admin (kode di env VPS; di tes memakai kode palsu) ---------------- */
async function tryAdmin(S, code) {
  const c = [...S.room.conns][0];
  S.ws.sent.length = 0;
  await S.room.onAdmin(c, S.p, { code });
  await flush();
  return S.ws.json('admin').at(-1);
}
const GARAGE = { x: QUEST.JAIL.x, y: 0.5, z: -6 };

test('admin: selesai misi + di dalam garasi + kode benar -> peralatan diberikan', async () => {
  const S = setupQuest({ done: true }); S.p.last = { ...GARAGE };
  const r = await tryAdmin(S, 'KODE-ADMIN-UJI');
  assert.equal(r.ok, true); assert.equal(r.save.coins, 1000000000); assert.equal(S.calls.admin, 1);
});

test('admin: semua kegagalan dijawab sama (invalid): kode salah, belum selesai misi, di luar garasi, fitur mati', async () => {
  const S = setupQuest({ done: true }); S.p.last = { ...GARAGE };
  assert.deepEqual(await tryAdmin(S, 'salah'), { t: 'admin', ok: false, reason: 'invalid' });
  assert.equal((await tryAdmin(S, { x: 1 })).reason, 'invalid', 'bukan string');
  const N = setupQuest({ done: false }); N.p.last = { ...GARAGE };
  assert.deepEqual(await tryAdmin(N, 'KODE-ADMIN-UJI'), { t: 'admin', ok: false, reason: 'invalid' });
  const O = setupQuest({ done: true }); O.p.last = { x: QUEST.JAIL.x, y: 0.5, z: 30 };   // di jalan, bukan di dalam garasi
  assert.equal((await tryAdmin(O, 'KODE-ADMIN-UJI')).reason, 'invalid');
  const F = setupQuest({ done: true }, 1, ''); F.p.last = { ...GARAGE };   // ADMIN_CODE tidak diatur
  assert.equal((await tryAdmin(F, '')).reason, 'invalid'); assert.equal((await tryAdmin(F, 'KODE-ADMIN-UJI')).reason, 'invalid');
  assert.equal((S.calls.admin || 0) + (N.calls.admin || 0) + (O.calls.admin || 0) + (F.calls.admin || 0), 0, 'tidak ada pemberian');
});

test('admin: percobaan dibatasi (5 per 10 menit); kode benar tetap ditolak sementara', async () => {
  const S = setupQuest({ done: true }); S.p.last = { ...GARAGE };
  for (let i = 0; i < 5; i++) assert.equal((await tryAdmin(S, 'tebak' + i)).reason, 'invalid');
  assert.equal((await tryAdmin(S, 'KODE-ADMIN-UJI')).reason, 'slow');
  assert.ok(!S.calls.admin);
});


/* ---------------- misi Tangkap Perampok ---------------- */
const rob = (S) => S.msgs ? S.ws.json('robber') : [];
function spawnRobber(S) { S.room.robbers.hadHunters = true; S.room.robbers.nextAt = 0; S.tick(0.1); return S.room.robbers.active()[0]; }

test('perampok: muncul hanya bila ada pemain bermisi aktif; tanpa pemberitahuan; ikut snapshot (id 240+); semua pemain melihat', () => {
  const S = setupQuest({ done: true, rq: null }, 2);
  S.p.last = { x: 0, y: 0.5, z: 0 }; S.tick(130);
  assert.equal(S.room.robbers.active().length, 0, 'tidak ada misi aktif: tidak ada perampok');
  const A = setupQuest({ done: true, rq: 'active', rn: 3 }, 2);
  A.p.last = { x: 0, y: 0.5, z: 0 }; A.send(0, 0); A.tick(14);
  assert.ok(A.room.robbers.active().length >= 1, 'perampok pertama muncul ~12 dtk setelah ada pemburu');
  for (const w of [A.ws, ...A.others]) assert.equal(w.json('robber').filter((m) => m.e !== 'state').length, 0, 'tidak ada notifikasi muncul');
  const seen = new Set(); decodeSnapshot(new Uint8Array(A.others[0].binary().at(-1)).slice().buffer, (id) => seen.add(id), () => {});
  assert.ok([...seen].some((id) => id >= ROBBER.ID0 && id < ROBBER.ID0 + ROBBER.MAX_ALIVE), 'pemain lain melihat perampok di snapshot');
});

test('perampok: ditabrak (jalur mobil) saat misi aktif -> tertangkap, dihitung, sinematik; pelan/jeda/non-pemburu tidak', async () => {
  const S = setupQuest({ done: true, rq: 'active', rn: 0 }, 2);
  S.p.last = { x: 0, y: 0.5, z: 0 }; S.send(0, 0);
  const r = spawnRobber(S); assert.ok(r);
  const hit = (kmh = 60) => { S.p.prevPos = { x: r.x - 12, y: 0.5, z: r.z }; S.p.last = { x: r.x + 12, y: 0.5, z: r.z }; S.p.kmh = kmh; S.p.lastV = kmh / 3.6; S.room.tickRobbers(); };
  hit(3); assert.equal(S.room.robbers.active().length >= 1 && r.on, true, 'terlalu pelan: tidak tertangkap');
  hit(60); await flush();
  assert.equal(r.on, false, 'perampok hilang'); const c = S.ws.json('robber').find((m) => m.e === 'caught');
  assert.ok(c); assert.equal(c.n, 1); assert.equal(c.need, 10); assert.equal(c.ready, false); assert.ok(Number.isFinite(c.x) && Number.isFinite(c.yaw));
  assert.equal(S.calls.rn, 1);
  // jeda antar tangkapan (sinematik): perampok lain di jalur tidak langsung tertangkap
  const r2 = spawnRobber(S) || S.room.robbers.spawn([{ x: 0, z: 0 }], 5);
  r2.x = r.x; r2.z = r.z; S.p.prevPos = { x: r.x - 12, y: 0.5, z: r.z }; S.p.last = { x: r.x + 12, y: 0.5, z: r.z }; S.p.kmh = 60; S.p.lastV = 17;
  S.room.tickRobbers(); await flush(); assert.equal(r2.on, true, 'dalam jeda sinematik'); assert.equal(S.calls.rn, 1);
  // pemain yang tidak bermisi tidak menangkap
  const N = setupQuest({ done: true, rq: null }, 1); N.p.last = { x: 0, y: 0.5, z: 0 };
  N.room.robbers.hadHunters = true; N.room.robbers.nextAt = 0; N.room.robbers.update(0.05, 1000, [{ id: 9, x: 0, z: 0 }]); const nr = N.room.robbers.active()[0];
  N.p.prevPos = { x: nr.x - 12, y: 0.5, z: nr.z }; N.p.last = { x: nr.x + 12, y: 0.5, z: nr.z }; N.p.kmh = 60; N.room.tickRobbers(); await flush();
  assert.equal(nr.on, true); assert.equal(N.calls.rn, undefined);
});

test('perampok: 10 tertangkap -> siap diklaim; hadiah hanya dekat NPC, hanya sekali; terima misi butuh selesai misi polisi', async () => {
  const S = setupQuest({ done: true, rq: 'active', rn: 9 });
  S.p.last = { x: 0, y: 0.5, z: 0 }; S.send(0, 0);
  const r = spawnRobber(S);
  S.calls.rn = 9;   // stub layanan: sudah 9 tersimpan di DB
  S.p.prevPos = { x: r.x - 12, y: 0.5, z: r.z }; S.p.last = { x: r.x + 12, y: 0.5, z: r.z }; S.p.kmh = 60; S.room.tickRobbers(); await flush();
  const done = S.ws.json('robber').find((m) => m.e === 'caught'); assert.ok(done); assert.equal(S.p.rq, 'ready');
  // klaim jauh dari NPC ditolak
  S.p.last = { x: 300, y: 0.5, z: 300 }; await S.room.onRobber(S.p, { e: 'claim' });
  assert.ok(S.ws.json('robber').some((m) => m.e === 'deny')); assert.equal(S.calls.rClaim, undefined);
  S.p.last = { x: ROBBER.NPC.x, y: 0.5, z: ROBBER.NPC.z + 2 }; await S.room.onRobber(S.p, { e: 'claim' });
  assert.equal(S.calls.rClaim, 1); assert.equal(S.ws.json('coins').find((m) => m.why === 'robber').delta, ROBBER.REWARD_COINS); assert.equal(S.p.rq, 'done');
  assert.ok(S.ws.json('granny').some((m) => m.e === 'state' && m.stage === null), 'misi Nenek & Kucing terbuka setelah hadiah diambil');
  await S.room.onRobber(S.p, { e: 'claim' }); assert.equal(S.calls.rClaim, 1, 'hanya sekali');
  const N = setupQuest({ done: false, rq: null }); N.p.last = { x: ROBBER.NPC.x, y: 0.5, z: ROBBER.NPC.z };
  await N.room.onRobber(N.p, { e: 'accept' }); assert.equal(N.calls.rAccept, undefined, 'belum selesai misi polisi');
  const M = setupQuest({ done: true, rq: null }); M.p.last = { x: ROBBER.NPC.x, y: 0.5, z: ROBBER.NPC.z };
  await M.room.onRobber(M.p, { e: 'accept' }); assert.equal(M.calls.rAccept, 1); assert.equal(M.p.rq, 'active');
  await M.room.onRobber(M.p, { e: 'accept' }); assert.equal(M.calls.rAccept, 1, 'tidak bisa terima dua kali');
});


/* ---------------- panel admin: hadiah koin ke pemain online ---------------- */
const adminMsg = async (S, m) => { const c = [...S.room.conns][0]; S.ws.sent.length = 0; await S.room.onAdmin(c, S.p, m); await flush(); return S.ws.json('admin').at(-1); };
const idOf = (S) => S.p.id;

test('panel admin: login dengan kode benar membuka sesi; kode salah/tanpa akun ditolak; dibatasi 5 percobaan', async () => {
  const S = setupQuest({}, 2);
  assert.deepEqual(await adminMsg(S, { e: 'login', code: 'salah' }), { t: 'admin', e: 'login', ok: false, reason: 'invalid' });
  assert.equal(S.p.adminUntil, 0);
  assert.deepEqual(await adminMsg(S, { e: 'login', code: 'KODE-ADMIN-UJI' }), { t: 'admin', e: 'login', ok: true });   // di mana saja: tidak perlu selesai misi / di garasi
  assert.ok(S.p.adminUntil > S.now());
  const F = setupQuest({}, 1, ''); assert.equal((await adminMsg(F, { e: 'login', code: '' })).reason, 'invalid', 'fitur mati tanpa ADMIN_CODE');
  const L = setupQuest({}); for (let i = 0; i < 5; i++) await adminMsg(L, { e: 'login', code: 'x' + i });
  assert.equal((await adminMsg(L, { e: 'login', code: 'KODE-ADMIN-UJI' })).reason, 'slow');
});

test('panel admin: hadiah koin ke pemain online (berapa pun 1..1 miliar); tanpa sesi / kedaluwarsa / jumlah tidak valid / target offline ditolak', async () => {
  const S = setupQuest({}, 2);
  const [other] = S.others; const target = [...S.room.players.values()][1];
  assert.equal((await adminMsg(S, { e: 'gift', to: target.id, amount: 777 })).reason, 'expired', 'tanpa sesi admin');
  await adminMsg(S, { e: 'login', code: 'KODE-ADMIN-UJI' });
  const ok = await adminMsg(S, { e: 'gift', to: target.id, amount: 777 });
  assert.deepEqual([ok.ok, ok.amount, ok.name], [true, 777, target.name]);
  assert.deepEqual(S.calls.credit.filter((c) => c[1] === 777), [[target.userId, 777]]);
  assert.equal(other.json('coins').find((m) => m.why === 'gift').delta, 777, 'penerima mendapat koin');
  assert.equal(other.json('admin').find((m) => m.e === 'gifted').amount, 777);
  assert.ok(!other.json('admin').some((m) => m.e === 'login'), 'penerima tidak melihat pesan admin lain');
  // jumlah besar (terserah admin) sampai batas sistem
  assert.equal((await adminMsg(S, { e: 'gift', to: target.id, amount: 1_000_000_000 })).ok, true);
  for (const bad of [0, -5, 1.5, 1_000_000_001, 'abc', null, Infinity, NaN, { x: 1 }]) assert.equal((await adminMsg(S, { e: 'gift', to: target.id, amount: bad })).reason, 'amount', String(bad));
  assert.equal((await adminMsg(S, { e: 'gift', to: 250, amount: 5 })).reason, 'no_target', 'bukan pemain online');
  assert.equal((await adminMsg(S, { e: 'gift', to: 'x', amount: 5 })).reason, 'no_target');
  // sesi kedaluwarsa
  S.adv(16 * 60 * 1000); assert.equal((await adminMsg(S, { e: 'gift', to: target.id, amount: 5 })).reason, 'expired');
  // pemain biasa (bukan admin) tidak bisa memberi hadiah walau mengirim pesan yang sama
  const N = setupQuest({}, 2); const t2 = [...N.room.players.values()][1];
  assert.equal((await adminMsg(N, { e: 'gift', to: t2.id, amount: 100 })).reason, 'expired'); assert.ok(!(N.calls.credit || []).some((c) => c[1] === 100));
});

test('sinkron waktu: welcome & pong membawa jam dinding SERVER (w) supaya siklus pagi/siang/malam sama di semua pemain', () => {
  const S = setupQuest({});
  const t0 = Date.now();
  const w = S.ws.json('welcome')[0].w;
  assert.ok(w >= t0 - 5000 && w <= Date.now() + 5, 'welcome.w = Date.now() server');
  S.ws.msg({ t: 'ping', c: 1 });
  const pong = S.ws.json('pong').at(-1);
  assert.ok(Math.abs(pong.w - Date.now()) < 2000, 'pong.w = Date.now() server');
});


/* ---------------- misi Nenek & Kucing ---------------- */
const placeAt = (S, x, z, kmh = 0) => { S.p.last = { x, y: 0.5, z }; S.p.kmh = kmh; S.p.lastV = kmh / 3.6; };
const gmsgs = (S, e) => S.ws.json('granny').filter((m) => m.e === e);

test('nenek: state terkirim saat join hanya bila misi polisi+perampok selesai; terima misi hanya dekat nenek dan sekali', async () => {
  const A = setupQuest({ done: true, rq: 'done', gq: null });
  assert.equal(gmsgs(A, 'state').length, 1, 'terbuka'); assert.equal(gmsgs(A, 'state')[0].stage, null, 'tahap null = belum diterima');
  for (const info of [{ done: true, rq: 'active' }, { done: false, rq: null }, { done: true, rq: 'ready' }]) assert.equal(gmsgs(setupQuest(info), 'state').length, 0, JSON.stringify(info));
  placeAt(A, 300, 300); await A.room.onGranny(A.p, { e: 'accept' });
  assert.ok(gmsgs(A, 'deny').length >= 1); assert.equal(A.calls.gAccept, undefined, 'jauh dari nenek');
  placeAt(A, GRANNY.NPC.x, GRANNY.NPC.z + 2); await A.room.onGranny(A.p, { e: 'accept' });
  assert.equal(A.calls.gAccept, 1); assert.equal(A.p.gq, 'search'); assert.equal(gmsgs(A, 'state').at(-1).stage, 'search');
  await A.room.onGranny(A.p, { e: 'accept' }); assert.equal(A.calls.gAccept, 1, 'tidak bisa menerima dua kali');
  const N = setupQuest({ done: true, rq: 'active', gq: null }); placeAt(N, GRANNY.NPC.x, GRANNY.NPC.z);
  await N.room.onGranny(N.p, { e: 'accept' }); assert.equal(N.calls.gAccept, undefined, 'misi perampok belum selesai');
  const X = setupQuest({ done: true, rq: 'done', gq: null }); placeAt(X, GRANNY.NPC.x, GRANNY.NPC.z);
  await X.room.onGranny(X.p, { e: 'steal' }); assert.equal(X.calls.gAccept, undefined, 'pesan tak dikenal');
});

test('nenek: tahap cari: dekat kucing tapi terlalu cepat -> kucing kabur (peringatan berjeda); pelan & dekat -> ditemukan sekali, tahap chase', async () => {
  const S = setupQuest({ done: true, rq: 'done', gq: 'search' });
  const c = GRANNY.CAT1;
  placeAt(S, c.x + 200, c.z); S.room.tickGranny(); assert.equal(gmsgs(S, 'spot').length, 0, 'jauh: belum terlihat');
  placeAt(S, c.x + 30, c.z, GRANNY.SLOW_KMH + 60); S.room.tickGranny();
  assert.equal(gmsgs(S, 'spot').length, 1, 'kucing terlihat'); assert.equal(gmsgs(S, 'spook').length, 1, 'terlalu cepat: kucing kabur');
  S.room.tickGranny(); assert.equal(gmsgs(S, 'spot').length, 1, 'petunjuk tidak diulang'); assert.equal(gmsgs(S, 'spook').length, 1, 'peringatan berjeda');
  S.adv(GRANNY.SPOOK_MS + 100); placeAt(S, c.x + 3, c.z, GRANNY.SLOW_KMH + 40); S.room.tickGranny(); assert.equal(gmsgs(S, 'spook').length, 2); assert.equal(S.p.gq, 'search', 'dekat tapi cepat: tidak ditemukan');
  assert.equal(S.calls.gFound, undefined);
  placeAt(S, c.x + 3, c.z, GRANNY.SLOW_KMH - 1); S.room.tickGranny(); await flush();
  assert.equal(S.calls.gFound, 1); assert.equal(S.p.gq, 'chase'); const f = gmsgs(S, 'found')[0]; assert.ok(f && f.ms === GRANNY.WAKE_MS);
  S.room.tickGranny(); S.room.tickGranny(); await flush(); assert.equal(S.calls.gFound, 1, 'hanya sekali');
  const B = setupQuest({ done: true, rq: 'done', gq: 'search' });   // tepat di batas (SLOW_KMH) = masih terlalu cepat
  placeAt(B, c.x + 3, c.z, GRANNY.SLOW_KMH); B.room.tickGranny(); await flush(); assert.equal(B.calls.gFound, undefined);
});

test('nenek: tahap chase: ketemu kucing di Pos Polisi -> mobil F40 diberikan sekali + sinematik; terlalu cepat/jauh tidak; tahap lain tidak', async () => {
  const S = setupQuest({ done: true, rq: 'done', gq: 'chase' });
  const c = GRANNY.CAT2;
  placeAt(S, c.x - 40, c.z); S.room.tickGranny(); await flush(); assert.equal(S.calls.gDone, undefined, 'jauh');
  placeAt(S, c.x + 2, c.z + 3, 150); S.room.tickGranny(); await flush(); assert.equal(S.calls.gDone, undefined, 'terlalu cepat');
  placeAt(S, c.x + 2, c.z + 3, 20); S.room.tickGranny(); await flush();
  assert.equal(S.calls.gDone, 1); assert.equal(S.p.gq, 'done');
  const d = gmsgs(S, 'done')[0]; assert.ok(d); assert.equal(d.car, 'f40'); assert.equal(d.ms, GRANNY.FINAL_MS); assert.ok(d.save.cars.includes('f40'));
  assert.ok(S.p.cine > S.now(), 'kebal tangkap selama sinematik');
  S.room.tickGranny(); await flush(); assert.equal(S.calls.gDone, 1, 'hanya sekali');
  for (const gq of ['search', null, 'done']) { const Z = setupQuest({ done: true, rq: 'done', gq }); placeAt(Z, c.x, c.z, 10); Z.room.tickGranny(); await flush(); assert.equal(Z.calls.gDone, undefined, `tahap ${gq}`); }
  const R = setupQuest({ done: true, rq: 'active', gq: 'chase' }); placeAt(R, c.x, c.z, 10); R.room.tickGranny(); await flush(); assert.equal(R.calls.gDone, undefined, 'misi perampok belum selesai');
});

test('nenek: ditangkap polisi / sedang di misi polisi tidak memicu tahap kucing', async () => {
  const S = setupQuest({ done: true, rq: 'done', gq: 'search' });
  placeAt(S, GRANNY.CAT1.x + 3, GRANNY.CAT1.z, 5); S.p.arrest = { until: S.now() + 5000, mode: 'escort' };
  S.room.tickGranny(); await flush(); assert.equal(S.calls.gFound, undefined);
});

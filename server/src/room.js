import { MSG, CAR_BYTES, PROP_BYTES, MAX_PROP_ID, readCar, readProp, writeCar, encodeSnapshot } from '../../shared/protocol.js';
import { RaceDirector } from './race.js';
import { UnlockBook, AttemptLimiter, AdminKey } from './unlock.js';
import {
  PROTOCOL_VERSION, MAX_PLAYERS, TICK_HZ, PING_INTERVAL_MS, IDLE_KICK_MS, PROP_STALE_MS,
  CITY_LIMIT, MAX_SPEED, NAME_MAX, CAR_COLORS,
} from '../../shared/constants.js';
import { CAR_BY_ID, DEFAULT_CAR } from '../../shared/cars.js';
import { skinAllowed } from '../../shared/skins.js';
import { GRANNY, nearGranny, grannyDist } from '../../shared/granny.js';
import { createEarner, earn } from '../../shared/shop.js';
import { ROBBER, nearNpc } from '../../shared/robber.js';
import { PoliceDirector } from './police.js';
import { RobberDirector } from './robbers.js';
import { POLICE, STATION, QUEST, inBounds, inChaseZone, nearDoor, inGarage } from '../../shared/bridge.js';

const MAX_CONNECTIONS = 40;          // termasuk yang masih di menu (belum hello)
const MSG_PER_SEC = 120;             // di atas ini pesan dibuang
const KICK_MSG_PER_SEC = 400;        // di atas ini koneksi diputus
const KICK_BAD_UPDATES = 40;         // ~2 detik update mobil tidak valid berturut-turut
const MAX_BUFFERED = 256 * 1024;     // klien lambat: lewati snapshot daripada menumpuk
const PROP_LIMIT = CITY_LIMIT * 2;   // props bisa terlempar melewati tembok
const ADMIN_SESSION_MS = 15 * 60 * 1000;   // sesi panel admin setelah kode benar
const MAX_GIFT = 1_000_000_000;            // batas hadiah per pengiriman (sama dengan batas saldo)
const TP_WINDOW_MS = 6000;           // token teleport dari server berlaku sekian ms (cukup untuk 1 update berflag reset)

const t0 = performance.now();
export const now = () => Math.round(performance.now() - t0);
const finite = (...v) => v.every(Number.isFinite);
const view = (buf) => new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

export function cleanName(name, id) {
  const s = String(name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, NAME_MAX);
  return s || `Pemain ${id}`;
}

export class Room {
  // requireAuth: hello wajib membawa tiket (lihat auth/tickets.js); credit(userId, koin) -> Promise<saldo|null> menyimpan koin ke akun
  constructor({ log = console.log, timers = true, clock = Date.now, unlock = '', mono = now, wall = Date.now, tickets = null, requireAuth = false, credit = null, quest = null, admin = null, robber = null, granny = null } = {}) {
    this.log = log;
    this.police = new PoliceDirector(); this.policeAt = 0;
    this.robbers = new RobberDirector(); this.robberAt = 0;
    this.grannySvc = granny;   // layanan misi Nenek & Kucing di DB; null = hanya di memori (tes/legacy)
    this.robberSvc = robber;   // layanan misi perampok di DB; null = hanya di memori (tes/legacy)
    this.admin = admin ? { key: admin.key instanceof AdminKey ? admin.key : new AdminKey(admin.code), grant: admin.grant } : null;   // peralatan admin (kode di env VPS)
    this.adminLimit = new AttemptLimiter({ max: 5, windowMs: 10 * 60 * 1000 });
    this.quest = quest;   // layanan misi (tahap, denda, hadiah) di DB; null = hanya di memori (tes/legacy)
    this.mono = mono; this.wall = wall; this.tickets = tickets; this.requireAuth = requireAuth; this.credit = credit; this.lastFlush = 0;
    this.unlockBook = unlock instanceof UnlockBook ? unlock : new UnlockBook(unlock);   // kode dari env UNLOCK_CODES (bukan dari repo)
    this.unlockLimit = new AttemptLimiter({ max: 10, windowMs: 10 * 60 * 1000 });        // cegah tebak kode: 10 percobaan / 10 menit / IP
    this.clock = clock;           // jam dinding (ms epoch); disuntikkan agar balapan bisa dites tanpa menunggu menit sungguhan
    this.race = new RaceDirector();
    this.conns = new Set();
    this.players = new Map();     // id → player
    this.props = new Map();       // id → { id, owner, bytes, s, t }
    this.dirtyProps = new Set();
    this.nextId = 1;
    this.timers = timers ? [setInterval(() => this.tick(), 1000 / TICK_HZ), setInterval(() => this.housekeeping(), PING_INTERVAL_MS)] : [];
  }

  close() { this.timers.forEach(clearInterval); }

  connect(ws, ip = '?') {
    if (this.conns.size >= MAX_CONNECTIONS) { ws.close(1013, 'server sibuk'); return; }
    const c = { ws, ip, player: null, lastMsg: this.wall(), win: this.wall(), n: 0 };
    this.conns.add(c);
    this.send(c, this.info());
    ws.on('message', (data, isBinary) => this.onMessage(c, data, isBinary));
    ws.on('close', () => this.disconnect(c));
    ws.on('error', () => {});
  }

  /* ---------- kirim ---------- */
  info() { return { t: 'info', n: this.players.size, max: MAX_PLAYERS }; }
  send(c, obj) { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(obj)); }
  broadcast(obj, except) {
    const s = JSON.stringify(obj);
    for (const p of this.players.values()) if (p !== except && p.conn.ws.readyState === 1) p.conn.ws.send(s);
  }
  broadcastLobby() {
    const s = JSON.stringify(this.info());
    for (const c of this.conns) if (!c.player && c.ws.readyState === 1) c.ws.send(s);
  }
  kick(c, reason) {
    this.log(`kick ${c.player ? c.player.name : c.ip}: ${reason}`);
    this.send(c, { t: 'kicked', reason });
    c.ws.close(4000, reason);
  }

  /* ---------- terima ---------- */
  onMessage(c, data, isBinary) {
    const t = this.wall();
    c.lastMsg = t;
    if (t - c.win >= 1000) { c.win = t; c.n = 0; }
    if (++c.n > KICK_MSG_PER_SEC) return this.kick(c, 'spam');
    if (c.n > MSG_PER_SEC) return;
    if (Array.isArray(data)) data = Buffer.concat(data);
    if (isBinary) { if (c.player) this.onBinary(c.player, data); return; }
    let m;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    switch (m.t) {
      case 'hello': return this.join(c, m);
      case 'ping':
        this.send(c, { t: 'pong', c: m.c, s: now(), w: Date.now() });
        if (c.player && Number.isFinite(m.r)) c.player.rtt = Math.max(0, Math.min(9999, Math.round(m.r)));
        return;
      case 'unlock': return this.onUnlock(c, m);
      case 'race-join': if (c.player) this.runRace(this.race.join(c.player.id, this.clock(), c.player.name)); return;
      case 'police': if (c.player) this.onPolice(c.player, m); return;
      case 'admin': if (c.player) this.onAdmin(c, c.player, m); return;
      case 'robber': if (c.player) this.onRobber(c.player, m); return;
      case 'granny': if (c.player) this.onGranny(c.player, m); return;
      case 'claim': if (c.player) this.claim(c.player, m.ids); return;
      case 'release': if (c.player) this.release(c.player, m.ids); return;
    }
  }

  join(c, m) {
    if (c.player) return;
    if (m.v !== PROTOCOL_VERSION) return this.send(c, { t: 'reject', reason: 'version' });
    let acct = null;
    if (this.requireAuth) {
      acct = this.tickets && this.tickets.redeem(m.ticket);
      if (!acct) return this.send(c, { t: 'reject', reason: 'auth' });
      // satu akun = satu mobil di room: login baru menendang yang lama
      for (const old of [...this.players.values()]) if (old.userId === acct.userId) this.kick(old.conn, 'akun dipakai dari tempat lain');
    }
    if (this.players.size >= MAX_PLAYERS) return this.send(c, { t: 'reject', reason: 'full' });
    const used = new Set([...this.players.values()].map((p) => p.slot));
    let slot = 0; while (used.has(slot)) slot++;
    const id = this.allocId();
    const src = acct || m;   // akun: nama/warna/mobil dari server (tidak bisa dipalsukan klien); legacy: dari pesan hello
    const color = Number.isInteger(src.color) && src.color >= 0 && src.color < CAR_COLORS.length ? src.color : slot % CAR_COLORS.length;
    const car = typeof src.car === 'string' && CAR_BY_ID[src.car] ? src.car : DEFAULT_CAR;   // id tak dikenal -> mobil awal (kosmetik saja)
    const p = { id, slot, conn: c, name: cleanName(src.name, id), color, car, userId: acct ? acct.userId : 0, skin: src.skin === 'police' && skinAllowed(car) ? 'police' : null, quest: acct && (acct.stage === 'jail' || acct.stage === 'escape') ? acct.stage : null, done: !!(acct && acct.done), adminUntil: 0, gq: acct && acct.gq ? acct.gq : null, gcut: 0, gseen: false, gwarn: 0, rq: acct && acct.rq ? acct.rq : null, rn: acct && acct.rn ? acct.rn : 0, rcut: 0, prevPos: null, hits: 0, lastHit: 0, cine: 0, earner: createEarner(), wallet: { coins: 0, total: 0 }, pending: 0, eA: 0, eX: 0, eZ: 0, kmh: 0, vx: 0, vz: 0, arrest: null, bytes: null, t: 0, last: null, lastAt: 0, bad: 0, rtt: 0 };
    const others = [...this.players.values()].map(publicInfo);
    c.player = p; this.players.set(id, p);
    this.send(c, { t: 'welcome', id, slot, s: now(), w: Date.now(), players: others, props: this.propsSnapshot(), rn: this.race.msToNext(this.clock()), police: this.police.publicState() });
    this.broadcast({ t: 'join', p: publicInfo(p) }, p);
    this.broadcastLobby();
    if (p.quest) this.resume(p);
    if (p.done) this.send(c, { t: 'robber', e: 'state', stage: p.rq, n: p.rn, need: ROBBER.NEED });
    if (p.done && p.rq === 'done') this.send(c, { t: 'granny', e: 'state', stage: p.gq });
    this.log(`join #${id} "${p.name}" slot ${slot} dari ${c.ip} (${this.players.size}/${MAX_PLAYERS})`);
  }

  allocId() {
    // id 1..199 berputar supaya id pemain yang baru keluar tidak langsung dipakai ulang
    for (let i = 0; i < 199; i++) {
      const id = this.nextId;
      this.nextId = this.nextId >= 199 ? 1 : this.nextId + 1;   // 200+ dicadangkan (polisi 250-253)
      if (!this.players.has(id)) return id;
    }
    throw new Error('id habis');
  }

  disconnect(c) {
    this.conns.delete(c);
    const p = c.player;
    if (!p) return;
    c.player = null;
    this.flushEarnings(p);
    this.police.forget(p.id);
    this.players.delete(p.id);
    this.race.leave(p.id, this.clock());
    const ids = [];
    for (const pr of this.props.values()) if (pr.owner === p.id) { pr.owner = 0; ids.push(pr.id); }
    if (ids.length) this.broadcast({ t: 'own', o: 0, ids, s: this.propStates(ids) });
    this.broadcast({ t: 'leave', id: p.id });
    this.broadcastLobby();
    this.log(`leave #${p.id} "${p.name}" (${this.players.size}/${MAX_PLAYERS})`);
  }

  onBinary(p, data) {
    if (data.byteLength < 1) return;
    const dv = view(data), type = dv.getUint8(0);
    if (type === MSG.CAR && dv.byteLength === 1 + CAR_BYTES) this.onCar(p, dv, data);
    else if (type === MSG.PROPS && dv.byteLength >= 2) this.onProps(p, dv, data);
  }

  onCar(p, dv, data) {
    const s = readCar(dv, 1), t = this.mono();
    // teleport sah hanya bila server baru saja memerintahkannya (balapan) DAN client menandai reset;
    // flag reset saja tidak cukup, jadi tidak bisa dipakai melompat ke garis finish
    const fell = !!(s.reset && p.last && p.last.y < -11);   // jatuh ke laut: respawn boleh melompat (klien mengatur ulang ke kota)
    const tele = !!(s.reset && p.tp && t < p.tp) || fell;
    if (!this.validCar(p, s, t, tele)) {
      if (++p.bad > KICK_BAD_UPDATES) this.kick(p.conn, 'posisi tidak valid');
      return;
    }
    if (tele) { p.tp = 0; p.eA = 0; }   // teleport balapan: ukuran kecepatan dimulai ulang
    p.bad = 0;
    p.bytes = new Uint8Array(data.subarray(1, 1 + CAR_BYTES));
    p.prevPos = p.last;
    p.t = t; p.last = { x: s.x, y: s.y, z: s.z }; p.lastAt = t; p.lastV = Math.hypot(s.vx, s.vy, s.vz);
    this.trackMotion(p, s, t);
    this.runRace(this.race.position(p.id, s.x, s.z, this.clock()));
  }

  /* ---------- kecepatan terukur server (koin ngebut & pengejaran polisi) ---------- */
  // Dihitung SERVER dari perpindahan nyata, bukan dari kecepatan yang diklaim klien. Jendela >= 0,5 dtk: jarak garis lurus / waktu
  // (tahan jitter jaringan). Jeda > 1,5 dtk tidak dihitung. p.kmh/p.vx/p.vz dipakai polisi; koin hanya untuk pemain berakun.
  trackMotion(p, s, t) {
    if (!p.eA) { p.eA = t; p.eX = s.x; p.eZ = s.z; return; }
    const dt = (t - p.eA) / 1000;
    if (dt < 0.5) return;
    const dx = s.x - p.eX, dz = s.z - p.eZ, dist = Math.hypot(dx, dz);
    p.eA = t; p.eX = s.x; p.eZ = s.z;
    if (dt > 1.5) { p.kmh = 0; return; }
    p.kmh = (dist / dt) * 3.6; p.vx = dx / dt; p.vz = dz / dt;
    if (!p.userId || !this.credit || p.arrest) return;
    for (let left = dt; left > 1e-9; left -= 0.25) p.pending += earn(p.earner, p.wallet, Math.min(0.25, left), p.kmh);   // earn() membatasi dt 0,25 dtk per panggilan (dibuat untuk frame)
  }

  // kirim koin tertunda ke DB (tiap ~5 dtk, dan saat pemain keluar) lalu beri tahu klien saldo barunya
  flushEarnings(p) {
    if (!p.userId || !this.credit || p.pending <= 0) return;
    const n = p.pending; p.pending = 0;
    this.creditPlayer(p, n, 'speed');
  }
  creditPlayer(p, n, why) {
    Promise.resolve(this.credit(p.userId, n)).then((coins) => {
      if (coins != null) this.send(p.conn, { t: 'coins', coins, delta: n, why });
    }).catch((e) => this.log(`[ekonomi] gagal kredit #${p.userId}: ${e.message}`));
  }

  validCar(p, s, t, tele = false) {
    if (!finite(s.x, s.y, s.z, s.vx, s.vy, s.vz)) return false;
    if (!inBounds(s.x, s.z) || s.y < -20 || s.y > 300) return false;   // kota + jembatan + pulau polisi
    if (Math.hypot(s.vx, s.vy, s.vz) > MAX_SPEED) return false;
    if (p.last && !tele) {
      // teleport: jarak antar update tidak boleh melebihi kecepatan maksimum (+ kelonggaran reset).
      // dt dibatasi 0,5 s: fisika client ikut berhenti saat tab tak aktif, jadi jeda panjang
      // tidak pernah berarti lompatan jauh yang sah
      const dt = Math.min(0.5, Math.max(0.1, (t - p.lastAt) / 1000));
      // batas lompatan mengikuti kecepatan yang dilaporkan (yang lebih besar dari update ini / sebelumnya), bukan MAX_SPEED penuh:
      // MAX_SPEED tinggi (Knalpot Tank) tidak boleh melonggarkan deteksi teleport untuk mobil yang melaju pelan
      const basis = Math.min(MAX_SPEED, Math.max(40, Math.max(Math.hypot(s.vx, s.vy, s.vz), p.lastV || 0) * 1.5 + 20));
      if (Math.hypot(s.x - p.last.x, s.y - p.last.y, s.z - p.last.z) > basis * dt * 1.5 + 3) return false;
    }
    return true;
  }

  onProps(p, dv, data) {
    const n = dv.getUint8(1);
    if (dv.byteLength !== 2 + n * PROP_BYTES) return;
    const t = now(), s = {};
    for (let i = 0; i < n; i++) {
      const o = 2 + i * PROP_BYTES;
      readProp(dv, o, s);
      const pr = this.props.get(s.id);
      if (!pr || pr.owner !== p.id) continue;
      if (!finite(s.x, s.y, s.z) || Math.abs(s.x) > PROP_LIMIT || Math.abs(s.z) > PROP_LIMIT || s.y < -20 || s.y > 500) continue;
      pr.bytes = new Uint8Array(data.subarray(o, o + PROP_BYTES));
      pr.s = [s.x, s.y, s.z, s.qx, s.qy, s.qz, s.qw, s.sleep ? 1 : 0];
      pr.t = t;
      this.dirtyProps.add(s.id);
    }
  }

  /* ---------- kepemilikan props ---------- */
  getProp(id) {
    let pr = this.props.get(id);
    if (!pr) { pr = { id, owner: 0, bytes: null, s: null, t: 0 }; this.props.set(id, pr); }
    return pr;
  }

  claim(p, ids) {
    if (!Array.isArray(ids)) return;
    const t = now(), granted = [], denied = new Map();
    for (const id of ids.slice(0, 128)) {
      if (!Number.isInteger(id) || id < 0 || id > MAX_PROP_ID) continue;
      const pr = this.getProp(id);
      if (pr.owner === p.id) { pr.t = t; continue; }
      if (pr.owner === 0 || t - pr.t > PROP_STALE_MS) { pr.owner = p.id; pr.t = t; granted.push(id); }
      else { if (!denied.has(pr.owner)) denied.set(pr.owner, []); denied.get(pr.owner).push(id); }
    }
    if (granted.length) this.broadcast({ t: 'own', o: p.id, ids: granted });
    for (const [o, list] of denied) this.send(p.conn, { t: 'own', o, ids: list, s: this.propStates(list) });
  }

  release(p, ids) {
    if (!Array.isArray(ids)) return;
    const list = [];
    for (const id of ids.slice(0, 256)) {
      const pr = this.props.get(id);
      if (pr && pr.owner === p.id) { pr.owner = 0; list.push(id); }
    }
    // pose akhir ikut dikirim: snapshot tick berikutnya bisa datang setelah pesan ini
    if (list.length) this.broadcast({ t: 'own', o: 0, ids: list, s: this.propStates(list) });
  }

  propStates(ids) {
    const out = [];
    for (const id of ids) { const pr = this.props.get(id); if (pr && pr.s) out.push([id, ...pr.s]); }
    return out;
  }

  propsSnapshot() {
    const out = [];
    for (const pr of this.props.values()) if (pr.s || pr.owner) out.push({ i: pr.id, o: pr.owner, s: pr.s });
    return out;
  }

  /* ---------- loop ---------- */
  /* ---------- kode akses part ---------- */
  // Server hanya memverifikasi kode dan menyebut part mana yang dibuka; membeli tetap butuh koin (disimpan client).
  // Teks kode tidak pernah dicatat di log.
  onUnlock(c, m) {
    if (!this.unlockLimit.allow(c.ip, this.clock())) return this.send(c, { t: 'unlock', ok: false, reason: 'slow' });
    const item = this.unlockBook.check(m.code);
    if (!item) { this.log(`unlock gagal dari ${c.ip}`); return this.send(c, { t: 'unlock', ok: false, reason: 'invalid' }); }
    this.log(`unlock ${item} oleh ${c.player ? c.player.name : c.ip}`);
    this.send(c, { t: 'unlock', ok: true, item });
  }

  /* ---------- balapan berkala ---------- */
  // events dari RaceDirector: { ids: array id | null (semua), msg, tp }
  runRace(events) {
    for (const ev of events) {
      const targets = ev.ids ? ev.ids.map((id) => this.players.get(id)).filter(Boolean) : [...this.players.values()];
      const s = JSON.stringify(ev.msg);
      for (const p of targets) {
        if (ev.tp) p.tp = this.mono() + TP_WINDOW_MS;
        if (p.conn.ws.readyState === 1) p.conn.ws.send(s);
      }
      if (ev.msg.e === 'result' && this.credit && Array.isArray(ev.msg.ranking)) {   // hadiah balapan dikredit server (bukan klien)
        for (const r of ev.msg.ranking) { const p = this.players.get(r.id); if (p && p.userId && r.reward > 0) this.creditPlayer(p, r.reward, 'race'); }
      }
      if (ev.msg.e === 'open' || ev.msg.e === 'result' || ev.msg.e === 'cancel' || ev.msg.e === 'grid') this.log(`balapan: ${ev.msg.e}${ev.msg.ranking ? ' ' + ev.msg.ranking.map((r) => `${r.rank}:${r.name}`).join(' ') : ''}`);
    }
  }

  tick() {
    this.runRace(this.race.update(this.clock(), this.players));
    this.tickPolice();
    this.tickRobbers();
    this.tickGranny();
    const mt = this.mono();
    if (this.credit && mt - this.lastFlush >= 5000) { this.lastFlush = mt; for (const p of this.players.values()) this.flushEarnings(p); }
    if (!this.players.size) { this.dirtyProps.clear(); return; }
    const cars = [], props = [];
    for (const p of this.players.values()) if (p.bytes) cars.push({ id: p.id, t: p.t, bytes: p.bytes });
    const pt = this.mono(), pdv = new DataView(new ArrayBuffer(CAR_BYTES)), ps = {};
    for (const c of this.police.active()) { this.police.carState(c, ps); writeCar(pdv, 0, ps); cars.push({ id: c.id, t: pt, bytes: new Uint8Array(pdv.buffer.slice(0)) }); }   // polisi ikut snapshot seperti pemain (id 250-253)
    for (const r of this.robbers.active()) { this.robbers.state(r, ps); writeCar(pdv, 0, ps); cars.push({ id: r.id, t: pt, bytes: new Uint8Array(pdv.buffer.slice(0)) }); }   // perampok juga (id 240-244): klien menampilkannya sebagai manusia
    for (const id of this.dirtyProps) { const pr = this.props.get(id); if (pr && pr.bytes) props.push({ t: pr.t, bytes: pr.bytes }); }
    this.dirtyProps.clear();
    if (!cars.length && !props.length) return;
    const buf = encodeSnapshot(cars, props);
    for (const p of this.players.values()) {
      const ws = p.conn.ws;
      if (ws.readyState === 1 && ws.bufferedAmount < MAX_BUFFERED) ws.send(buf);
    }
  }

  /* ---------- misi Tangkap Perampok ---------- */
  // Perampok hanya muncul bila ada pemain bermisi aktif (rq 'active'); semua pemain melihatnya (snapshot id 240-244), tetapi hanya pemain
  // bermisi aktif yang bisa menangkap dengan MENABRAKNYA (jalur gerak mobil diperiksa agar tidak melompati perampok pada kecepatan tinggi).
  tickRobbers() {
    const t = this.mono(), dt = this.robberAt ? Math.min(0.2, (t - this.robberAt) / 1000) : 0.05;
    this.robberAt = t;
    const hunters = [];
    for (const p of this.players.values()) if (p.rq === 'active' && p.last && !p.arrest && !p.quest) hunters.push({ id: p.id, x: p.last.x, z: p.last.z });
    this.robbers.update(dt, t, hunters);
    for (const p of this.players.values()) {
      if (p.rq !== 'active' || !p.last || !p.prevPos || p.arrest || p.quest || t < p.rcut) continue;
      if (Math.max(p.kmh, p.lastV * 3.6) < ROBBER.CATCH_MIN_KMH) continue;
      const r = this.robbers.catchBy(p.prevPos, p.last);
      if (r) this.catchRobber(p, r);
    }
  }

  async catchRobber(p, r) {
    const pose = { x: r.x, z: r.z, yaw: r.yaw, speed: r.speed };
    this.robbers.remove(r);
    p.rcut = this.mono() + ROBBER.CUT_MS;
    this.flushEarnings(p);
    let st = null;
    if (this.robberSvc && p.userId) { try { st = await this.robberSvc.caught(p.userId); } catch (e) { this.log(`[perampok] gagal simpan #${p.userId}: ${e.message}`); } }
    else { p.rn++; st = { stage: p.rn >= ROBBER.NEED ? 'ready' : 'active', n: p.rn }; }   // tanpa DB: hanya di memori
    if (!st) return;
    p.rq = st.stage; p.rn = st.n;
    this.send(p.conn, { t: 'robber', e: 'caught', n: st.n, need: ROBBER.NEED, ready: st.stage === 'ready', ...pose });
    this.log(`perampok: ${p.name} menangkap (${st.n}/${ROBBER.NEED})`);
  }

  // terima misi / ambil hadiah: hanya dekat NPC polisi dan hanya setelah misi polisi selesai
  async onRobber(p, m) {
    const deny = () => this.send(p.conn, { t: 'robber', e: 'deny' });
    if (!p.done || !p.last || !nearNpc(p.last.x, p.last.z, 3)) return deny();
    if (m.e === 'accept') {
      if (p.rq) return deny();
      let st = null;
      if (this.robberSvc && p.userId) { try { st = await this.robberSvc.accept(p.userId); } catch (e) { this.log(`[perampok] gagal terima #${p.userId}: ${e.message}`); } } else st = { stage: 'active', n: 0 };
      if (!st) return deny();
      p.rq = st.stage; p.rn = st.n;
      this.send(p.conn, { t: 'robber', e: 'state', stage: p.rq, n: p.rn, need: ROBBER.NEED });
      this.log(`perampok: ${p.name} menerima misi`);
    } else if (m.e === 'claim') {
      if (p.rq !== 'ready') return deny();
      let res = null;
      if (this.robberSvc && p.userId) { try { res = await this.robberSvc.claim(p.userId); } catch (e) { this.log(`[perampok] gagal klaim #${p.userId}: ${e.message}`); } } else res = { coins: ROBBER.REWARD_COINS, robber: { stage: 'done', n: p.rn } };
      if (!res) return deny();
      p.rq = res.robber.stage;
      this.send(p.conn, { t: 'coins', coins: res.coins, delta: ROBBER.REWARD_COINS, why: 'robber' });
      this.send(p.conn, { t: 'robber', e: 'state', stage: p.rq, n: res.robber.n, need: ROBBER.NEED, reward: ROBBER.REWARD_COINS });
      this.send(p.conn, { t: 'granny', e: 'state', stage: p.gq });   // misi Nenek & Kucing terbuka
      this.broadcast({ t: 'police', e: 'robber-done', id: p.id, name: p.name }, p);
      this.log(`perampok: ${p.name} mengambil hadiah`);
    }
  }

  /* ---------- misi Nenek & Kucing ---------- */
  // Kucing hanya ada di sisi klien (hiasan milik pemain bermisi); SERVER yang memutuskan kapan kucing "ketemu": posisi & kecepatan pemain
  // diperiksa tiap tick. Tahap 'search': dekat kucing di kota dan pelan (< SLOW_KMH) -> kucing bangun & kabur (tahap 'chase').
  // Tahap 'chase': dekat kucing di Pos Polisi -> selesai, mobil F40 masuk garasi (UPDATE atomik di DB).
  tickGranny() {
    const t = this.mono();
    for (const p of this.players.values()) {
      if (!p.gq || p.gq === 'done' || !p.last || p.arrest || p.quest || t < p.gcut || t < p.cine || p.rq !== 'done') continue;
      const kmh = Math.max(p.kmh, (p.lastV || 0) * 3.6);
      if (p.gq === 'search') {
        const d = grannyDist(p.last.x, p.last.z, GRANNY.CAT1);
        if (d > GRANNY.SPOT_DIST * 1.6) { p.gseen = false; continue; }
        if (d > GRANNY.SPOT_DIST) continue;
        if (!p.gseen) { p.gseen = true; this.send(p.conn, { t: 'granny', e: 'spot', slow: GRANNY.SLOW_KMH }); }
        if (d <= GRANNY.WAKE_DIST && kmh < GRANNY.SLOW_KMH) this.grannyFound(p);
        else if (kmh >= GRANNY.SLOW_KMH && t >= p.gwarn) { p.gwarn = t + GRANNY.SPOOK_MS; this.send(p.conn, { t: 'granny', e: 'spook' }); }
      } else if (p.gq === 'chase') {
        if (grannyDist(p.last.x, p.last.z, GRANNY.CAT2) <= GRANNY.FIND_DIST && kmh <= GRANNY.FIND_MAX_KMH) this.grannyComplete(p);
      }
    }
  }

  async grannyFound(p) {
    p.gcut = this.mono() + GRANNY.WAKE_MS + 1500; p.cine = Math.max(p.cine, p.gcut);
    let st = null;
    if (this.grannySvc && p.userId) { try { st = await this.grannySvc.found(p.userId); } catch (e) { this.log(`[nenek] gagal simpan #${p.userId}: ${e.message}`); } } else st = { stage: 'chase' };
    if (!st) { p.gcut = 0; return; }
    p.gq = st.stage; p.gseen = false;
    this.flushEarnings(p);
    this.send(p.conn, { t: 'granny', e: 'found', ms: GRANNY.WAKE_MS });
    this.log(`nenek: ${p.name} menemukan kucing`);
  }

  async grannyComplete(p) {
    p.gcut = this.mono() + GRANNY.FINAL_MS + 2000; p.cine = Math.max(p.cine, p.gcut);
    this.police.endChase(p.id, null, true); this.police.grant(p.id, 60);   // tidak ada polisi yang mengganggu sinematik
    let res = null;
    if (this.grannySvc && p.userId) { try { res = await this.grannySvc.complete(p.userId); } catch (e) { this.log(`[nenek] gagal hadiah #${p.userId}: ${e.message}`); } } else res = { save: null, granny: { stage: 'done' } };
    if (!res) { p.gcut = 0; return; }
    p.gq = res.granny.stage;
    this.flushEarnings(p);
    this.send(p.conn, { t: 'granny', e: 'done', ms: GRANNY.FINAL_MS, car: GRANNY.REWARD_CAR, save: res.save });
    this.broadcast({ t: 'police', e: 'granny-done', id: p.id, name: p.name }, p);
    this.log(`nenek: ${p.name} menyelesaikan misi (mobil ${GRANNY.REWARD_CAR})`);
  }

  // terima misi: hanya dekat nenek, setelah misi polisi & perampok selesai
  async onGranny(p, m) {
    const deny = () => this.send(p.conn, { t: 'granny', e: 'deny' });
    if (m.e !== 'accept' || !p.done || p.rq !== 'done' || p.gq || !p.last || !nearGranny(p.last.x, p.last.z, 3)) return deny();
    let st = null;
    if (this.grannySvc && p.userId) { try { st = await this.grannySvc.accept(p.userId); } catch (e) { this.log(`[nenek] gagal terima #${p.userId}: ${e.message}`); } } else st = { stage: 'search' };
    if (!st) return deny();
    p.gq = st.stage; p.gseen = false;
    this.send(p.conn, { t: 'granny', e: 'state', stage: p.gq });
    this.log(`nenek: ${p.name} menerima misi`);
  }

  /* ---------- polisi ---------- */
  racing(p) { return (this.race.phase === 'countdown' || this.race.phase === 'race') && this.race.racers.has(p.id); }

  tickPolice() {
    const t = this.mono(), dt = this.policeAt ? Math.min(0.2, (t - this.policeAt) / 1000) : 0.05;
    this.policeAt = t;
    // pelepasan setelah sinematik penangkapan selesai
    for (const p of this.players.values()) if (p.arrest && t >= p.arrest.until) this.releaseArrested(p);
    const view = new Map();
    for (const p of this.players.values()) {
      if (!p.last) continue;
      // boleh dikejar HANYA di jembatan atau Pulau Polisi (kota aman); tidak sedang balapan atau ditahan
      // skin polisi = tidak dikejar; di penjara garasi / saat sinematik keluar atau selesai misi juga tidak
      const ok = !p.arrest && !this.racing(p) && inChaseZone(p.last.x, p.last.z) && p.last.y > -5 && p.skin !== 'police' && p.quest !== 'jail' && t >= p.cine;
      view.set(p.id, { id: p.id, name: p.name, x: p.last.x, z: p.last.z, kmh: p.kmh, vx: p.vx, vz: p.vz, ok });
    }
    // tahap kabur: pengejaran PAKSA (selalu ada polisi) sampai tertangkap atau tiba di kota
    const evs = [];
    for (const p of this.players.values()) {
      const v = view.get(p.id);
      if (p.quest === 'escape' && v && v.ok && !this.police.chases.has(p.id)) evs.push(...this.police.forceChase(v));
      if (p.quest === 'escape' && p.last && p.last.x < QUEST.WIN_X && p.last.x > QUEST.WIN_X - 120 && !p.arrest) this.completeQuest(p);
    }
    for (const ev of [...evs, ...this.police.update(dt, view)]) {
      if (ev.e === 'arrest') this.arrest(ev);
      else if (ev.e === 'chase' && ev.forced) { this.broadcast({ t: 'police', ...ev }); }
      else if (ev.e === 'state') this.broadcast({ t: 'police', ...ev });
      else if (ev.e === 'chase' || ev.e === 'escape') { this.broadcast({ t: 'police', ...ev }); this.log(`polisi: ${ev.e} ${ev.name} (#${ev.id})`); }
    }
  }

  // Ditangkap. mode 'jail' = belum menyelesaikan misi: sinematik ke pos polisi lalu dikurung di garasi (harus menjebol pintu);
  // mode 'escort' = tertangkap lagi saat kabur (koin dipotong setengah) atau sudah pernah menyelesaikan misi: diantar kembali ke kota.
  async arrest(ev) {
    const p = this.players.get(ev.id);
    if (!p) return;
    const t = this.mono(), escape = p.quest === 'escape', mode = escape || p.done ? 'escort' : 'jail';
    const ms = mode === 'jail' ? POLICE.ARREST_MS : QUEST.ESCORT_MS;
    p.arrest = { until: t + ms, mode };
    this.flushEarnings(p);
    this.broadcast({ t: 'police', e: 'arrest', id: p.id, name: p.name }, p);
    let fine = 0;
    if (escape && this.quest && p.userId) {
      try { const r = await this.quest.fine(p.userId); if (r) { fine = r.fine; this.send(p.conn, { t: 'coins', coins: r.coins, delta: -fine, why: 'fine' }); } } catch (e) { this.log(`[misi] gagal denda #${p.userId}: ${e.message}`); }
    }
    this.setStage(p, mode === 'jail' ? 'jail' : null);
    p.hits = 0;
    this.send(p.conn, { t: 'police', e: 'busted', ms, mode, fine, quest: mode === 'jail' });
    this.log(`polisi: ${p.name} ditangkap (${mode}${fine ? `, denda ${fine}` : ''})`);
  }

  setStage(p, stage) {
    p.quest = stage;
    if (this.quest && p.userId) Promise.resolve(this.quest.setStage(p.userId, stage)).catch((e) => this.log(`[misi] gagal simpan tahap #${p.userId}: ${e.message}`));
  }

  // setelah sinematik: 'jail' -> dikurung DI DALAM garasi menghadap pintu; 'escort' -> di dalam gerbang kota. Server memberi izin teleport satu kali.
  releaseArrested(p) {
    const mode = p.arrest.mode;
    p.arrest = null; p.tp = this.mono() + TP_WINDOW_MS; p.eA = 0; p.kmh = 0;
    const r = mode === 'jail' ? QUEST.JAIL : QUEST.CITY;
    this.send(p.conn, { t: 'police', e: 'release', mode, x: r.x, z: r.z, yaw: r.yaw });
  }

  // masuk lagi saat misi berjalan: lanjutkan di tahapnya (tidak bisa kabur dari penjara dengan memutus koneksi)
  resume(p) {
    p.tp = this.mono() + 15000; p.hits = 0;
    const r = p.quest === 'jail' ? QUEST.JAIL : QUEST.EXIT;
    this.send(p.conn, { t: 'police', e: 'resume', stage: p.quest, need: QUEST.DOOR_HITS, x: r.x, z: r.z, yaw: r.yaw });
  }

  // Peralatan admin: HANYA untuk akun yang sudah menyelesaikan misi, sedang berada DI DALAM garasi Pos Polisi, dan memasukkan kode admin yang benar.
  // Semua kegagalan dijawab sama ('invalid') supaya tidak membocorkan syarat mana yang kurang; percobaan dibatasi 5 per 10 menit per akun dan per IP.
  // Panel admin (Ctrl+CapsLock di mana saja): masuk dengan kode admin -> sesi admin 15 menit -> kirim hadiah koin ke pemain online.
  // Sesi dipegang SERVER (p.adminUntil); setiap hadiah diperiksa ulang di sini, jadi klien tanpa sesi tidak bisa memberi hadiah.
  async onAdminPanel(c, p, m) {
    const t = this.clock(), now = this.mono();
    if (m.e === 'login') {
      const bad = (reason) => this.send(c, { t: 'admin', e: 'login', ok: false, reason });
      if (!this.admin || !this.admin.key.enabled || !p.userId) return bad('invalid');
      if (!this.adminLimit.allow(`u${p.userId}`, t) || !this.adminLimit.allow(`ip${c.ip}`, t)) return bad('slow');
      if (!this.admin.key.check(m.code)) { this.log(`admin: kode panel salah dari #${p.userId}`); return bad('invalid'); }
      p.adminUntil = now + ADMIN_SESSION_MS;
      this.log(`admin: sesi panel dibuka #${p.userId} "${p.name}"`);   // kode tidak dicatat
      return this.send(c, { t: 'admin', e: 'login', ok: true });
    }
    if (m.e === 'gift') {
      const bad = (reason) => this.send(c, { t: 'admin', e: 'gift', ok: false, reason });
      if (!p.adminUntil || now > p.adminUntil) { p.adminUntil = 0; return bad('expired'); }
      const amount = Number(m.amount), target = this.players.get(Number(m.to));
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_GIFT) return bad('amount');
      if (!target || !target.userId || !this.credit) return bad('no_target');
      let coins = null;
      try { coins = await this.credit(target.userId, amount); } catch (e) { this.log(`[admin] gagal hadiah: ${e.message}`); }
      if (coins == null) return bad('failed');
      this.log(`admin: #${p.userId} "${p.name}" memberi ${amount} koin ke #${target.userId} "${target.name}"`);
      this.send(target.conn, { t: 'coins', coins, delta: amount, why: 'gift' });
      this.send(target.conn, { t: 'admin', e: 'gifted', amount });
      return this.send(c, { t: 'admin', e: 'gift', ok: true, name: target.name, amount, coins });
    }
  }

  async onAdmin(c, p, m) {
    if (m && (m.e === 'login' || m.e === 'gift')) return this.onAdminPanel(c, p, m);
    const fail = () => this.send(c, { t: 'admin', ok: false, reason: 'invalid' });
    if (!this.admin || !this.admin.key.enabled || !p.userId || !p.done || !p.last || !inGarage(p.last.x, p.last.z)) return fail();
    const t = this.clock();
    if (!this.adminLimit.allow(`u${p.userId}`, t) || !this.adminLimit.allow(`ip${c.ip}`, t)) return this.send(c, { t: 'admin', ok: false, reason: 'slow' });
    if (!this.admin.key.check(m.code)) { this.log(`admin: kode salah dari #${p.userId}`); return fail(); }
    try {
      const save = await this.admin.grant(p.userId);
      if (!save) return fail();
      this.log(`admin: peralatan diberikan ke #${p.userId} "${p.name}"`);   // kode tidak dicatat
      this.send(c, { t: 'admin', ok: true, save });
    } catch (e) { this.log(`[admin] gagal: ${e.message}`); fail(); }
  }

  // pesan dari klien: tabrakan dengan pintu garasi (hanya saat dikurung)
  onPolice(p, m) {
    if (m.e !== 'door-hit' || p.quest !== 'jail' || p.arrest || !p.last) return;
    const t = this.mono(), kmh = Number(m.kmh);
    if (!Number.isFinite(kmh) || kmh < QUEST.DOOR_MIN_KMH || kmh > 200) return;   // pelan = tidak dihitung
    if (!nearDoor(p.last.x, p.last.z) || t - p.lastHit < 600) return;            // harus benar-benar di dekat pintu; jeda antar tabrakan
    p.lastHit = t; p.hits++;
    this.send(p.conn, { t: 'police', e: 'door', hits: p.hits, need: QUEST.DOOR_HITS });
    if (p.hits >= QUEST.DOOR_HITS) this.breakOut(p);
  }

  // pintu jebol: sinematik keluar garasi, lalu tahap kabur (pengejaran paksa)
  breakOut(p) {
    p.hits = 0; p.cine = this.mono() + QUEST.EXIT_MS + 1500; p.tp = this.mono() + QUEST.EXIT_MS + 15000;
    this.setStage(p, 'escape');
    this.send(p.conn, { t: 'police', e: 'exit', ms: QUEST.EXIT_MS, x: QUEST.EXIT.x, z: QUEST.EXIT.z, yaw: QUEST.EXIT.yaw });
    this.broadcast({ t: 'police', e: 'breakout', id: p.id, name: p.name }, p);
    this.log(`polisi: ${p.name} menjebol pintu garasi`);
  }

  // sampai kota: polisi berhenti mengejar, hadiah 1.000 koin + Skin Polisi, sinematik MISSION COMPLETE
  async completeQuest(p) {
    this.police.endChase(p.id, null, true); this.police.grant(p.id, 60);
    p.cine = this.mono() + QUEST.COMPLETE_MS + 2000;
    this.setStage(p, null);
    let res = null;
    if (this.quest && p.userId) { try { res = await this.quest.complete(p.userId); } catch (e) { this.log(`[misi] gagal hadiah #${p.userId}: ${e.message}`); } }
    if (res) { p.done = true; this.send(p.conn, { t: 'coins', coins: res.coins, delta: res.first ? QUEST.REWARD_COINS : 0, why: 'quest' }); }
    this.send(p.conn, { t: 'police', e: 'complete', ms: QUEST.COMPLETE_MS, first: res ? res.first : true, reward: QUEST.REWARD_COINS, save: res ? res.save : null });
    this.broadcast({ t: 'police', e: 'won', id: p.id, name: p.name }, p);
    this.log(`polisi: ${p.name} menyelesaikan misi`);
  }

  housekeeping() {
    const t = this.wall();
    for (const c of this.conns) if (t - c.lastMsg > IDLE_KICK_MS) { this.log(`timeout ${c.player ? c.player.name : c.ip}`); c.ws.terminate(); }
    if (this.players.size) this.broadcast({ t: 'pings', p: [...this.players.values()].map((p) => [p.id, p.rtt]), rn: this.race.msToNext(this.clock()) });
  }
}

const publicInfo = (p) => ({ id: p.id, name: p.name, color: p.color, car: p.car, skin: p.skin, slot: p.slot });

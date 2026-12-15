// Polisi: maksimal POLICE.MAX mobil di seluruh dunia, dijalankan di SERVER (semua pemain melihat polisi & siapa yang dikejar).
// Murni: waktu lewat argumen `dt`, acak lewat `rng`; tidak ada socket/timer. Room memanggil update() tiap tick dan mengirim event + snapshot.
//
// Polisi HANYA di jembatan & Pulau Polisi (Room hanya menandai pemain di zona itu sebagai boleh dikejar); kota aman.
// Alur satu pemain: ngebut > CHASE_KMH selama TRIGGER_S -> dikejar (polisi muncul 150-280 m di jembatan/pulau, mengejar lewat jalan)
//   -> ditangkap bila ada polisi <= ARREST_DIST selama ARREST_S (kecepatan berapa pun: ngebut di jembatan = tertangkap)
//   -> atau lolos bila jauh (> ESCAPE_DIST selama ESCAPE_S) / sudah tenang (< CHASE_KMH selama CALM_S dan polisi jauh).
import { POLICE, NODES, nearestNode, route, onRoad, onIsland, BRIDGE, ROAD_END_X } from '../../shared/bridge.js';
import { E } from '../../shared/map.js';

const TAU = Math.PI * 2;
const wrap = (a) => { a %= TAU; if (a > Math.PI) a -= TAU; if (a < -Math.PI) a += TAU; return a; };
// yaw game: depan = (-cos yaw, +sin yaw); yaw untuk arah (dx, dz)
export const yawOf = (dx, dz) => Math.atan2(dz, -dx);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class PoliceDirector {
  constructor({ rng = Math.random, max = POLICE.MAX } = {}) {
    this.rng = rng;
    this.cars = Array.from({ length: max }, (_, i) => ({ id: POLICE.ID0 + i, on: false, x: 0, z: 0, yaw: 0, speed: 0, steer: 0, brake: false, target: 0, path: null, pi: 0, repath: 0 }));
    this.chases = new Map();   // id pemain -> { since, arrestT, farT, calmT, name }
    this.hot = new Map();      // id pemain -> detik beruntun di atas batas
    this.cool = new Map();     // id pemain -> detik sisa kebal
    this.dirty = true;         // keadaan publik berubah (kirim ulang ke klien)
  }

  active() { return this.cars.filter((c) => c.on); }
  carsOf(id) { return this.cars.filter((c) => c.on && c.target === id); }

  // keadaan yang dikirim ke klien: siapa yang dikejar & mobil polisi mana yang aktif
  publicState() {
    return { chases: [...this.chases].map(([id, c]) => ({ id, name: c.name, n: this.carsOf(id).length })), cars: this.active().map((c) => c.id) };
  }

  // tandai pemain kebal sementara (setelah ditangkap/lolos)
  grant(id, seconds) { this.cool.set(id, seconds); }
  forget(id) { this.endChase(id, null); this.hot.delete(id); this.cool.delete(id); }

  // players: Map id -> { id, name, x, z, kmh, ok }  (ok = boleh dikejar: di kota/jembatan, tidak balapan, tidak sedang ditahan)
  update(dt, players) {
    const ev = [];
    for (const [id, t] of this.cool) { if (t - dt <= 0) this.cool.delete(id); else this.cool.set(id, t - dt); }
    // pemicu
    for (const p of players.values()) {
      if (!p.ok || this.cool.has(p.id) || this.chases.has(p.id)) { this.hot.delete(p.id); continue; }
      const h = p.kmh > POLICE.CHASE_KMH ? (this.hot.get(p.id) || 0) + dt : Math.max(0, (this.hot.get(p.id) || 0) - dt * 2);
      this.hot.set(p.id, h);
      if (h >= POLICE.TRIGGER_S) { this.hot.delete(p.id); this.startChase(p, ev); }
    }
    // kejar
    for (const [id, ch] of [...this.chases]) {
      const p = players.get(id);
      if (!p || !p.ok) { this.endChase(id, ev); continue; }
      const mine = this.carsOf(id);
      if (!mine.length) { this.endChase(id, ev); continue; }
      const near = Math.min(...mine.map((c) => dist(c, p)));
      ch.since += dt;
      ch.arrestT = near <= POLICE.ARREST_DIST ? ch.arrestT + dt : 0;
      ch.farT = !ch.forced && near > POLICE.ESCAPE_DIST ? ch.farT + dt : 0;
      ch.calmT = !ch.forced && p.kmh < POLICE.CHASE_KMH && near > POLICE.CALM_DIST ? ch.calmT + dt : 0;
      if (ch.arrestT >= POLICE.ARREST_S) { ev.push({ e: 'arrest', id, name: ch.name }); this.endChase(id, ev, true); this.cool.set(id, POLICE.COOLDOWN_MS / 1000 + POLICE.ARREST_MS / 1000); }
      else if (ch.farT >= POLICE.ESCAPE_S || ch.calmT >= POLICE.CALM_S) { ev.push({ e: 'escape', id, name: ch.name }); this.endChase(id, ev, true); this.cool.set(id, POLICE.COOLDOWN_MS / 1000); }
    }
    for (const c of this.cars) if (c.on) this.drive(c, dt, players.get(c.target));
    this.separate(dt);
    if (this.dirty) { this.dirty = false; ev.push({ e: 'state', ...this.publicState() }); }
    return ev;
  }

  /* ---------- mulai / akhiri ---------- */
  // pengejaran paksa (tahap kabur dari Pulau Polisi): tidak berakhir karena jauh/tenang, hanya karena tertangkap atau sampai kota
  forceChase(p) { const ev = []; if (!this.chases.has(p.id)) this.startChase(p, ev, true); return ev; }

  startChase(p, ev, forced = false) {
    const active = this.chases.size;
    const want = Math.max(1, Math.floor(POLICE.MAX / (active + 1)));
    const taken = [];
    for (const c of this.cars) if (!c.on && taken.length < want) taken.push(c);
    while (taken.length < want) {   // pool habis: ambil dari pengejaran yang paling banyak mobilnya (sisakan minimal 1)
      let donor = null, most = 1;
      for (const id of this.chases.keys()) { const n = this.carsOf(id).length; if (n > most) { most = n; donor = id; } }
      if (donor === null) break;
      const stolen = this.carsOf(donor).at(-1); stolen.target = 0;   // lepas dari pengejaran lama (supaya tidak diambil dua kali)
      taken.push(stolen);
    }
    if (!taken.length) return;   // semua mobil sedang dipakai pengejaran lain
    this.chases.set(p.id, { since: 0, arrestT: 0, farT: 0, calmT: 0, name: p.name, forced });
    const spots = forced ? this.questSpots(p, taken.length) : this.spawnSpots(p, taken.length);
    taken.forEach((c, i) => { this.spawn(c, spots[i], p); c.slow = forced; });
    this.dirty = true;
    ev.push({ e: 'chase', id: p.id, name: p.name, n: taken.length, forced });
  }

  endChase(id, ev, silent = false) {
    if (!this.chases.has(id)) return;
    this.chases.delete(id);
    for (const c of this.carsOf(id)) c.on = false;
    this.dirty = true;
    if (!silent && ev) ev.push({ e: 'end', id });
  }

  // simpul jalan jembatan/pulau SPAWN_MIN..SPAWN_MAX dari target, tersebar (depan & belakang)
  spawnSpots(p, n) {
    const zone = NODES.filter((nd) => nd.i < 0);
    const cands = zone.filter((nd) => { const d = Math.hypot(nd.x - p.x, nd.z - p.z); return d >= POLICE.SPAWN_MIN && d <= POLICE.SPAWN_MAX; });
    const pool = cands.length ? cands : zone.filter((nd) => Math.hypot(nd.x - p.x, nd.z - p.z) >= 60).length ? zone.filter((nd) => Math.hypot(nd.x - p.x, nd.z - p.z) >= 60) : zone;
    const out = [];
    for (let k = 0; k < n && pool.length; k++) {
      // pilih yang paling jauh arahnya dari yang sudah dipilih (tersebar), dengan sedikit acak
      let best = null, bs = -1;
      for (let t = 0; t < 8; t++) {
        const nd = pool[Math.floor(this.rng() * pool.length)];
        const s = out.length ? Math.min(...out.map((o) => Math.hypot(o.x - nd.x, o.z - nd.z))) : 1;
        if (s > bs) { bs = s; best = nd; }
      }
      out.push(best);
    }
    while (out.length < n) out.push(nearestNode(Math.min(p.x + 200, ROAD_END_X), p.z));
    return out;
  }

  // tahap kabur misi: polisi muncul DI BELAKANG pemain (arah pulau/timur, pemain kabur ke barat), berderet 55 m dan seterusnya
  questSpots(p, n) {
    const out = [];
    for (let k = 0; k < n; k++) {
      const x = Math.min(ROAD_END_X, Math.max(p.x + 55 + k * 14, BRIDGE.X0)), z = BRIDGE.Z + (k % 2 ? 2.6 : -2.6);
      out.push({ x, z, wp: nearestNode(x, BRIDGE.Z) });
    }
    return out;
  }

  spawn(c, node, target) {
    c.on = true; c.x = node.x; c.z = node.z; c.speed = 0; c.steer = 0; c.brake = false; c.target = target.id; c.path = null; c.wp = node.wp || node; c.repath = 0;
    c.yaw = yawOf(target.x - node.x, target.z - node.z);
    // menghadap sepanjang jalan (sumbu terdekat) menuju target
    const ax = Math.abs(target.x - node.x) > Math.abs(target.z - node.z);
    c.yaw = ax ? yawOf(Math.sign(target.x - node.x) || 1, 0) : yawOf(0, Math.sign(target.z - node.z) || 1);
  }

  /* ---------- gerak ---------- */
  drive(c, dt, t) {
    if (!t) return;
    const d = dist(c, t);
    // Rute dipakai simpul demi simpul: mobil selalu menuju SIMPUL BERIKUTNYA (bertetangga = lurus di sepanjang satu jalan),
    // dan hanya memilih simpul baru saat tiba. Jadi tidak pernah memotong blok gedung.
    const goal = nearestNode(Math.min(t.x, ROAD_END_X), t.z);
    if (!c.wp) { c.wp = nearestNode(c.x, c.z); c.path = null; }
    if (Math.hypot(c.wp.x - c.x, c.wp.z - c.z) < 7) {
      const r = route(c.wp, goal);
      c.path = r; c.pi = 1;
      if (r && r.length > 1) c.wp = r[1]; else c.wp = c.wp;   // sudah di simpul tujuan: tetap, dekati target langsung di bawah
    }
    // dekat & sejajar jalan target: kejar langsung (lead kecil); selain itu menuju simpul berikutnya
    const aligned = (Math.abs(c.x - t.x) < 8 || Math.abs(c.z - t.z) < 8) && onRoad(t.x, t.z, 9);
    let gx, gz;
    if (aligned && d < 90) { const lead = Math.min(0.5, d / 120); gx = t.x + (t.vx || 0) * lead; gz = t.z + (t.vz || 0) * lead; }
    else if (c.wp === goal && Math.hypot(c.wp.x - c.x, c.wp.z - c.z) < 7) { gx = t.x; gz = t.z; }
    else { gx = c.wp.x; gz = c.wp.z; }
    const want = yawOf(gx - c.x, gz - c.z), diff = wrap(want - c.yaw);
    // kecepatan: sebelum belokan tajam di simpul berikutnya mengerem (v^2 = v_belok^2 + 2*a*jarak); dekat target menyamai target
    let vmax = c.slow ? POLICE.QUEST_SPEED : POLICE.SPEED;   // tahap kabur misi: lebih pelan
    const dw = Math.hypot(gx - c.x, gz - c.z);
    const nxt = c.path && c.path.length > 2 ? c.path[2] : null, cur = c.wp;
    if (!(aligned && d < 90) && cur && nxt) {
      const turnAng = Math.abs(wrap(yawOf(nxt.x - cur.x, nxt.z - cur.z) - yawOf(cur.x - c.x, cur.z - c.z)));
      if (turnAng > 0.5) vmax = Math.min(vmax, Math.sqrt(11 * 11 + 2 * 30 * Math.max(0, dw - 6)));
    }
    const ad = Math.abs(diff);   // sedang berbelok tajam/putar balik: pelan supaya jari-jari belok kecil dan tetap di badan jalan
    if (ad > 1.1) vmax = Math.min(vmax, 11); else if (ad > 0.6) vmax = Math.min(vmax, 20); else if (ad > 0.3) vmax = Math.min(vmax, 32);
    if (aligned && d < 40) vmax = Math.min(vmax, Math.max(10, (t.kmh / 3.6) + 6));
    const a = c.speed < vmax ? (c.slow ? 12 : 24) : -45;
    c.brake = a < 0 && c.speed - vmax > 4;
    c.speed = Math.max(0, c.speed + a * dt); if (a > 0 && c.speed > vmax) c.speed = vmax;
    const rate = 2.6 - Math.min(1.4, c.speed / 40);          // belok lebih lambat di kecepatan tinggi
    const turn = Math.max(-rate * dt, Math.min(rate * dt, diff));
    c.yaw = wrap(c.yaw + turn); c.steer = Math.max(-0.5, Math.min(0.5, diff * 0.8));
    c.x += -Math.cos(c.yaw) * c.speed * dt; c.z += Math.sin(c.yaw) * c.speed * dt;
    // tetap di dalam area jalan (kota + jembatan): koreksi lembut bila meleset karena memotong tikungan
    const lim = E + 14; c.x = Math.max(-lim, Math.min(ROAD_END_X, c.x)); c.z = Math.max(-lim, Math.min(lim, c.z));
    if (c.x > E + 20) c.z = Math.max(BRIDGE.Z - 8, Math.min(BRIDGE.Z + 8, c.z));   // jembatan/pulau: tetap di badan jalan (putar balik tidak menabrak pagar)
  }

  // simpul di depan mobil (searah hadapan) sebagai awal rute
  nextNode(c) {
    const fx = -Math.cos(c.yaw), fz = Math.sin(c.yaw);
    let best = null, bs = Infinity;
    for (const n of NODES) {
      const dx = n.x - c.x, dz = n.z - c.z, d = Math.hypot(dx, dz);
      if (d > 140) continue;
      const along = dx * fx + dz * fz;
      if (along < -4) continue;                       // di belakang: abaikan (tidak putar balik)
      const lateral = Math.abs(dx * fz - dz * fx);
      const s = d + lateral * 3;
      if (s < bs) { bs = s; best = n; }
    }
    return best || nearestNode(c.x, c.z);
  }

  // dorong mobil yang bertumpuk supaya tidak menyatu
  separate(dt) {
    const on = this.active();
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      const a = on[i], b = on[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d < 5.5 && d > 0.01) { const push = (5.5 - d) * 0.5 * Math.min(1, dt * 8); a.x -= (dx / d) * push; a.z -= (dz / d) * push; b.x += (dx / d) * push; b.z += (dz / d) * push; }
    }
  }

  // pose untuk snapshot (format writeCar di shared/protocol.js)
  carState(c, out = {}) {
    const h = c.yaw / 2;
    out.x = c.x; out.y = 0.5; out.z = c.z; out.qx = 0; out.qy = Math.sin(h); out.qz = 0; out.qw = Math.cos(h);
    out.vx = -Math.cos(c.yaw) * c.speed; out.vy = 0; out.vz = Math.sin(c.yaw) * c.speed;
    out.steer = c.steer; out.slip = 0; out.th = c.speed > 1; out.br = c.brake; out.hb = false; out.boost = false; out.reset = false; out.rl = false; out.rr = false;
    return out;
  }
}
export { onIsland };

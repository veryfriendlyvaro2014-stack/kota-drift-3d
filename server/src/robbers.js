// Perampok (NPC pejalan kaki) untuk misi "Tangkap Perampok". Dijalankan di SERVER supaya semua pemain melihat perampok yang sama.
// Murni: waktu lewat argumen, acak lewat `rng`. Perampok berjalan di tepi jalan kota (simpul demi simpul, tidak menembus gedung),
// berlari menjauh dari pemain pemburu yang mendekat, muncul SATU per menit tanpa pemberitahuan, dan hilang sendiri bila lama tak tertangkap.
import { NODES } from '../../shared/bridge.js';
import { ROBBER, segDist } from '../../shared/robber.js';

const CITY = NODES.filter((n) => n.i >= 0);
const yawOf = (dx, dz) => Math.atan2(dz, -dx);   // konvensi yaw game (depan = -X)

export class RobberDirector {
  constructor({ rng = Math.random, max = ROBBER.MAX_ALIVE } = {}) {
    this.rng = rng;
    this.list = Array.from({ length: max }, (_, i) => ({ id: ROBBER.ID0 + i, on: false, from: null, to: null, s: 0, side: 1, x: 0, z: 0, yaw: 0, speed: 0, born: 0 }));
    this.nextAt = 0; this.hadHunters = false;
  }
  active() { return this.list.filter((r) => r.on); }

  // hunters: [{ id, x, z }] pemain dengan misi aktif; nowMs: jam monotonik (ms)
  update(dt, nowMs, hunters) {
    if (hunters.length && !this.hadHunters) this.nextAt = this.nextAt ? Math.min(this.nextAt, nowMs + ROBBER.FIRST_MS) : nowMs + ROBBER.FIRST_MS;
    this.hadHunters = hunters.length > 0;
    if (hunters.length && nowMs >= this.nextAt && this.active().length < this.list.length) { this.spawn(hunters, nowMs); this.nextAt = nowMs + ROBBER.SPAWN_MS; }
    for (const r of this.list) if (r.on) this.move(r, dt, nowMs, hunters);
  }

  spawn(hunters, nowMs) {
    const free = this.list.find((r) => !r.on); if (!free) return null;
    const dmin = (n) => Math.min(...hunters.map((h) => Math.hypot(h.x - n.x, h.z - n.z)));
    let cands = CITY.filter((n) => { const d = dmin(n); return d >= ROBBER.SPAWN_MIN && d <= ROBBER.SPAWN_MAX; });
    if (!cands.length) cands = CITY.filter((n) => dmin(n) >= 40);
    if (!cands.length) cands = CITY;
    const from = cands[Math.floor(this.rng() * cands.length)];
    const to = from.adj.filter((n) => n.i >= 0)[Math.floor(this.rng() * from.adj.filter((n) => n.i >= 0).length)];
    Object.assign(free, { on: true, from, to, s: this.rng() * 0.4, side: this.rng() < 0.5 ? 1 : -1, speed: ROBBER.WALK, born: nowMs });
    this.place(free);
    return free;
  }

  place(r) {
    const dx = r.to.x - r.from.x, dz = r.to.z - r.from.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
    r.x = r.from.x + dx * r.s - uz * ROBBER.LANE * r.side; r.z = r.from.z + dz * r.s + ux * ROBBER.LANE * r.side;
    r.yaw = yawOf(ux, uz);
  }

  move(r, dt, nowMs, hunters) {
    if (nowMs - r.born > ROBBER.LIFETIME_MS) { r.on = false; return; }
    let near = Infinity, nearH = null;
    for (const h of hunters) { const d = Math.hypot(h.x - r.x, h.z - r.z); if (d < near) { near = d; nearH = h; } }
    const flee = near < ROBBER.FLEE_DIST;
    r.speed = flee ? ROBBER.RUN : ROBBER.WALK;
    const len = Math.hypot(r.to.x - r.from.x, r.to.z - r.from.z) || 1;
    r.s += (r.speed * dt) / len;
    if (r.s >= 1) {   // tiba di persimpangan: pilih ruas berikutnya (menjauhi pemburu bila lari)
      const prev = r.from; r.from = r.to; r.s -= 1;
      const opts = r.from.adj.filter((n) => n.i >= 0);
      let next;
      if (flee && nearH) next = opts.reduce((b, n) => (!b || Math.hypot(n.x - nearH.x, n.z - nearH.z) > Math.hypot(b.x - nearH.x, b.z - nearH.z) ? n : b), null);
      else { const forward = opts.filter((n) => n !== prev); const pool = forward.length ? forward : opts; next = pool[Math.floor(this.rng() * pool.length)]; }
      r.to = next; r.side = r.side;   // tetap di sisi jalan yang sama
    }
    this.place(r);
  }

  // perampok yang tertabrak jalur gerak pemain (prev -> last) dalam jarak CATCH_DIST, atau null
  catchBy(prev, last) {
    for (const r of this.list) if (r.on && segDist(r.x, r.z, prev.x, prev.z, last.x, last.z) <= ROBBER.CATCH_DIST) return r;
    return null;
  }
  remove(r) { r.on = false; }

  // pose untuk snapshot (format writeCar)
  state(r, out = {}) {
    const h = r.yaw / 2;
    out.x = r.x; out.y = 0; out.z = r.z; out.qx = 0; out.qy = Math.sin(h); out.qz = 0; out.qw = Math.cos(h);
    out.vx = -Math.cos(r.yaw) * r.speed; out.vy = 0; out.vz = Math.sin(r.yaw) * r.speed;
    out.steer = 0; out.slip = 0; out.th = true; out.br = false; out.hb = false; out.boost = false; out.reset = false; out.rl = false; out.rr = false;
    return out;
  }
}

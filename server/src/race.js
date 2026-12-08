import { RACE, rewardFor, gridPos } from '../../shared/race.js';

// Mesin status balapan berkala. Murni: waktu disuntikkan lewat argumen `now` (ms epoch), tidak ada
// timer/socket di sini. Tiap metode mengembalikan daftar event { ids, msg, tp } untuk dikirim Room:
//   ids: array id pemain tujuan, atau null = semua pemain
//   msg: objek JSON yang dikirim ke client ({ t: 'race', e: ... })
//   tp:  true = server memberi "token teleport" kepada penerima (posisi mobil akan melompat)
export class RaceDirector {
  constructor(cfg = RACE) {
    this.cfg = cfg;
    this.cycle = -1;
    this.reset();
  }

  reset() {
    this.phase = 'idle';          // idle | invite | countdown | race | result
    this.joined = [];             // id peserta yang mendaftar (urutan = urutan grid)
    this.racers = new Map();      // id -> { name, grid, prev, cross }
    this.goAt = 0; this.raceEnd = 0; this.graceEnd = 0; this.resultEnd = 0;
    this.names = new Map();
  }

  // ms sampai siklus berikutnya (untuk jam hitung mundur "balapan berikutnya")
  msToNext(now) { return this.cfg.CYCLE_MS - (now % this.cfg.CYCLE_MS); }

  // players: Map id -> { name }  (pemain yang sedang terhubung)
  update(now, players) {
    const c = this.cfg, ev = [];
    const cycle = Math.floor(now / c.CYCLE_MS), start = cycle * c.CYCLE_MS;
    if (cycle !== this.cycle) {
      ev.push(...this._abort());
      this.cycle = cycle;
      if (now - start < c.INVITE_MS) this._open(now, start, ev);   // server baru nyala di tengah siklus: lewati
    }
    this.players = players;
    for (let guard = 0; guard < 6; guard++) {            // loncat beberapa fase bila tick terlambat
      if (this.phase === 'invite' && now >= start + c.INVITE_MS) this._closeInvite(now, start, ev);
      else if (this.phase === 'countdown' && now >= this.goAt) this._go(ev);
      else if (this.phase === 'race' && this._raceOver(now)) this._endRace(now, ev);
      else if (this.phase === 'result' && now >= this.resultEnd) this._return(ev);
      else break;
    }
    return ev;
  }

  _open(now, start, ev) {
    this.reset(); this.cycle = Math.floor(start / this.cfg.CYCLE_MS);
    this.phase = 'invite';
    ev.push({ ids: null, msg: { t: 'race', e: 'open', closeIn: start + this.cfg.INVITE_MS - now, rewards: this.cfg.REWARDS, part: this.cfg.PARTICIPATION, min: this.cfg.MIN_RACERS } });
  }

  join(id, now, name = '') {
    if (this.phase !== 'invite' || this.joined.includes(id) || this.joined.length >= 10) return [];
    this.joined.push(id); this.names.set(id, name);
    return [{ ids: null, msg: { t: 'race', e: 'joined', n: this.joined.length } }];
  }

  _closeInvite(now, start, ev) {
    const c = this.cfg, live = this.joined.filter((id) => this.players && this.players.has(id));
    if (live.length < c.MIN_RACERS) {
      ev.push({ ids: null, msg: { t: 'race', e: 'cancel', n: live.length, min: c.MIN_RACERS } });
      this.reset(); return;
    }
    this.goAt = start + c.INVITE_MS + c.COUNTDOWN_MS;
    live.forEach((id, i) => this.racers.set(id, { name: this.players.get(id).name, grid: i, prev: null, cross: null, left: false }));
    const roster = live.map((id) => ({ id, name: this.racers.get(id).name }));
    for (const [id, r] of this.racers) {
      const [x, z, yaw] = gridPos(r.grid);
      ev.push({ ids: [id], tp: true, msg: { t: 'race', e: 'grid', i: r.grid, x, z, yaw, goIn: Math.max(0, this.goAt - now), racers: roster } });
    }
    this.phase = 'countdown';
  }

  _go(ev) {
    this.phase = 'race';
    this.raceEnd = this.goAt + this.cfg.MAX_RACE_MS; this.graceEnd = 0;
    ev.push({ ids: [...this.racers.keys()], msg: { t: 'race', e: 'go' } });
  }

  _active() { return [...this.racers.values()].filter((r) => !r.left); }

  _raceOver(now) {
    if (now >= this.raceEnd) return true;
    if (this.graceEnd && now >= this.graceEnd) return true;
    const act = this._active();
    return act.length === 0 || act.every((r) => r.cross !== null);
  }

  // posisi terbaru pemain (dari update mobil yang sudah divalidasi)
  position(id, x, z, now) {
    const r = this.racers.get(id), c = this.cfg;
    if (this.phase !== 'race' || !r || r.left || r.cross !== null) return [];
    if (!Number.isFinite(x) || !Number.isFinite(z)) return [];
    const prev = r.prev; r.prev = { x, t: now };
    if (x > c.FINISH_X || Math.abs(z - c.TRACK_Z) > c.FINISH_HALF_WIDTH) return [];
    // waktu melintas garis finish diinterpolasi antara dua sampel posisi (lebih adil daripada waktu paket tiba)
    let tc = now;
    if (prev && prev.x > c.FINISH_X && prev.x > x) tc = prev.t + ((prev.x - c.FINISH_X) / (prev.x - x)) * (now - prev.t);
    r.cross = Math.max(tc, this.goAt);
    if (!this.graceEnd) this.graceEnd = now + c.FINISH_GRACE_MS;
    const rank = [...this.racers.values()].filter((o) => o.cross !== null && o.cross <= r.cross).length;
    return [{ ids: [...this.racers.keys()], msg: { t: 'race', e: 'fin', id, rank, ms: Math.round(r.cross - this.goAt) } }];
  }

  leave(id, now) {
    const ev = [], r = this.racers.get(id);
    const k = this.joined.indexOf(id); if (k >= 0 && this.phase === 'invite') this.joined.splice(k, 1);
    if (r) r.left = true;
    return ev;
  }

  _endRace(now, ev) {
    const fin = [...this.racers].filter(([, r]) => r.cross !== null && !r.left).sort((a, b) => a[1].cross - b[1].cross);
    const ranking = fin.map(([id, r], i) => ({ id, name: r.name, rank: i + 1, ms: Math.round(r.cross - this.goAt), reward: rewardFor(i + 1) }));
    for (const [id, r] of this.racers) if (r.cross === null && !r.left) ranking.push({ id, name: r.name, rank: 0, ms: null, reward: 0 });
    this.phase = 'result'; this.resultEnd = now + this.cfg.RESULT_MS;
    ev.push({ ids: null, msg: { t: 'race', e: 'result', ranking, showFor: this.cfg.RESULT_MS } });
  }

  _return(ev) {
    const ids = [...this.racers].filter(([, r]) => !r.left).map(([id]) => id);
    if (ids.length) ev.push({ ids, tp: true, msg: { t: 'race', e: 'back' } });
    this.reset();
  }

  // siklus baru dimulai saat masih ada sisa (mis. fase hasil belum selesai): rapikan, kembalikan peserta
  _abort() {
    const ev = [];
    if (this.phase === 'result' || this.phase === 'race' || this.phase === 'countdown') this._return(ev);
    else this.reset();
    return ev;
  }
}

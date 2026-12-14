// Tiket WebSocket: dikeluarkan lewat HTTP (cookie sesi), ditukar sekali di hello WebSocket. Di memori, berumur pendek.
import { newToken } from './crypto.js';

export class Tickets {
  constructor({ ttlMs = 30000, clock = Date.now } = {}) { this.ttl = ttlMs; this.clock = clock; this.map = new Map(); }
  issue(info) {
    const t = this.clock();
    if (this.map.size > 2000) for (const [k, v] of this.map) if (v.exp < t) this.map.delete(k);
    const ticket = newToken();
    this.map.set(ticket, { ...info, exp: t + this.ttl });
    return ticket;
  }
  // sekali pakai: kembalikan info atau null
  redeem(ticket) {
    if (typeof ticket !== 'string') return null;
    const v = this.map.get(ticket);
    if (!v) return null;
    this.map.delete(ticket);
    return v.exp >= this.clock() ? v : null;
  }
}

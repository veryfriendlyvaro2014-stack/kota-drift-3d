// Pembatas laju jendela-geser di memori: `max` kejadian per `windowMs` per kunci. Cukup untuk satu proses server.
export class RateLimiter {
  constructor({ max, windowMs, clock = Date.now }) { this.max = max; this.windowMs = windowMs; this.clock = clock; this.hits = new Map(); }
  // true = boleh (dan dicatat); false = ditolak
  allow(key) {
    const t = this.clock(), arr = (this.hits.get(key) || []).filter((x) => t - x < this.windowMs);
    if (arr.length >= this.max) { this.hits.set(key, arr); return false; }
    arr.push(t); this.hits.set(key, arr);
    if (this.hits.size > 5000) this.sweep(t);
    return true;
  }
  // tanpa mencatat (untuk "sudah terlalu banyak gagal?")
  blocked(key) { const t = this.clock(); return (this.hits.get(key) || []).filter((x) => t - x < this.windowMs).length >= this.max; }
  reset(key) { this.hits.delete(key); }
  sweep(t = this.clock()) { for (const [k, v] of this.hits) if (!v.some((x) => t - x < this.windowMs)) this.hits.delete(k); }
}

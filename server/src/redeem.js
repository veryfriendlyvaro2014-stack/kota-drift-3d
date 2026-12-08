import { createHash } from 'node:crypto';

// Kode redeem. Daftar kode TIDAK ada di repo (repo publik): server membacanya dari variabel lingkungan
// REDEEM_CODES di VPS, format "kode:jumlah,kode2:jumlah". Di memori hanya hash SHA-256 yang disimpan.
const sha = (s) => createHash('sha256').update(s).digest('hex');
export const MAX_CODE_LEN = 40;
export const MAX_COINS = 100_000_000;

// buang karakter kontrol & spasi tepi, batasi panjang (kode peka huruf besar/kecil)
// hanya string yang diterima (array/angka/objek ditolak, bukan di-String()-kan)
export const normalizeCode = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_CODE_LEN) : '');

export class RedeemBook {
  constructor(spec = '') {
    this.codes = new Map();   // sha256(kode) -> { coins, id }; id = potongan hash, aman dikirim ke client sebagai penanda "sudah dipakai"
    for (const part of String(spec ?? '').split(',')) {
      const i = part.lastIndexOf(':');
      if (i <= 0) continue;
      const code = normalizeCode(part.slice(0, i)), coins = Math.floor(Number(part.slice(i + 1)));
      if (!code || !Number.isFinite(coins) || coins <= 0 || coins > MAX_COINS) continue;
      const h = sha(code);
      this.codes.set(h, { coins, id: h.slice(0, 12) });
    }
  }
  get size() { return this.codes.size; }
  // { coins, id } bila kode benar, selain itu null
  check(code) {
    const c = normalizeCode(code);
    return c ? this.codes.get(sha(c)) || null : null;
  }
}

// Pembatas percobaan per kunci (mis. IP): maksimal `max` percobaan dalam `windowMs`
export class AttemptLimiter {
  constructor({ max = 10, windowMs = 10 * 60 * 1000 } = {}) { this.max = max; this.windowMs = windowMs; this.hits = new Map(); }
  allow(key, now) {
    if (this.hits.size > 5000) this.prune(now);
    const list = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) { this.hits.set(key, list); return false; }
    list.push(now); this.hits.set(key, list); return true;
  }
  prune(now) { for (const [k, l] of this.hits) if (!l.some((t) => now - t < this.windowMs)) this.hits.delete(k); }
}

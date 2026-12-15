import { createHash } from 'node:crypto';
import { isGated } from '../../shared/shop.js';

// Kode akses untuk part bergerbang (mis. Knalpot Tank). Daftar kode TIDAK ada di repo (repo publik):
// server membacanya dari variabel lingkungan UNLOCK_CODES di VPS, format "kode:idPart,kode2:idPart".
// Di memori hanya hash SHA-256 yang disimpan, dan teks kode tidak pernah dicatat di log.
const sha = (s) => createHash('sha256').update(s).digest('hex');
export const MAX_CODE_LEN = 40;

// hanya string yang diterima (array/angka/objek ditolak); spasi tepi & karakter kontrol dibuang; peka huruf besar/kecil
export const normalizeCode = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_CODE_LEN) : '');

export class UnlockBook {
  constructor(spec = '') {
    this.codes = new Map();   // sha256(kode) -> idPart
    for (const part of String(spec ?? '').split(',')) {
      const i = part.lastIndexOf(':');
      if (i <= 0) continue;
      const code = normalizeCode(part.slice(0, i)), item = part.slice(i + 1).trim();
      if (!code || !isGated(item)) continue;           // hanya part bergerbang di katalog yang boleh dibuka
      this.codes.set(sha(code), item);
    }
  }
  get size() { return this.codes.size; }
  // idPart bila kode benar, selain itu null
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

// Kode admin (peralatan uji). Seperti UNLOCK_CODES: nilainya hanya ada di env VPS (ADMIN_CODE), tidak di repo/bundle/log.
// Hanya hash SHA-256 di memori, dibandingkan dengan timingSafeEqual. Kosong = fitur mati.
import { timingSafeEqual } from 'node:crypto';
export class AdminKey {
  constructor(code = '') { const c = normalizeCode(code); this.hash = c ? createHash('sha256').update(c).digest() : null; }
  get enabled() { return !!this.hash; }
  check(code) {
    if (!this.hash) return false;
    const c = normalizeCode(code); if (!c) return false;
    return timingSafeEqual(createHash('sha256').update(c).digest(), this.hash);
  }
}

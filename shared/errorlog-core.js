// Logika murni (tanpa DOM) untuk pencatat error: dedup, rate limit, batching, pemangkasan.
// Dipakai client (client/src/core/errorlog.js) dan dites di errorlog-core.test.js.

export const LIMITS = {
  ring: 200,               // entri yang disimpan untuk panel debug
  perMin: 40,              // maksimum entri dikirim per menit per sesi
  dedupeMs: 30000,         // error identik dalam jendela ini hanya dihitung, tidak dikirim ulang
  maxMsg: 300,
  maxStack: 700,
  maxSeen: 500,
  maxBatchBytes: 12000,    // di bawah batas body nginx (16 KB)
  maxEntriesPerBatch: 20,
};

export const trim = (s, n) => {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

export function createLogCore({ now = () => Date.now(), limits = {}, context = () => ({}) } = {}) {
  const L = { ...LIMITS, ...limits };
  const ring = [];
  const pending = [];
  const seen = new Map();       // key -> { entry, lastSent }
  const subs = new Set();
  let windowStart = now(), windowCount = 0, dropped = 0;

  const emit = (entry) => { for (const fn of subs) { try { fn(entry); } catch { /* abaikan */ } } };

  function queue(entry) {
    const t = now();
    if (t - windowStart > 60000) { windowStart = t; windowCount = 0; }
    if (windowCount >= L.perMin) { dropped++; return; }
    windowCount++;
    pending.push({ ...entry });
  }

  function add(lvl, cat, msg, extra = {}) {
    const t = now();
    msg = trim(msg, L.maxMsg);
    const src = extra.src ? trim(extra.src, 160) : '';
    const key = `${cat}|${msg}|${src}`;
    const rec = seen.get(key);
    if (rec) {
      rec.entry.count++; rec.entry.last = t;
      if (extra.data) rec.entry.data = extra.data;
      if (t - rec.lastSent < L.dedupeMs) { emit(rec.entry); return rec.entry; }  // duplikat: hanya dihitung
      rec.lastSent = t; queue(rec.entry); emit(rec.entry);                       // kirim ringkasan jumlah
      return rec.entry;
    }
    const entry = { t, last: t, lvl, cat, msg, count: 1, ctx: context() };
    if (src) entry.src = src;
    if (extra.stack) entry.stack = trim(extra.stack, L.maxStack);
    if (extra.data) entry.data = extra.data;
    if (seen.size >= L.maxSeen) seen.delete(seen.keys().next().value);
    seen.set(key, { entry, lastSent: t });
    ring.push(entry); if (ring.length > L.ring) ring.shift();
    queue(entry); emit(entry);
    return entry;
  }

  // ambil satu batch untuk dikirim; null bila tidak ada
  function takeBatch(meta = {}) {
    if (!pending.length && !dropped) return null;
    const entries = [];
    const head = { ...meta };
    let size = JSON.stringify(head).length + 60;
    while (pending.length && entries.length < L.maxEntriesPerBatch) {
      const sz = JSON.stringify(pending[0]).length + 1;
      if (entries.length && size + sz > L.maxBatchBytes) break;
      size += sz; entries.push(pending.shift());
    }
    const batch = { ...head, entries };
    if (dropped) { batch.dropped = dropped; dropped = 0; }
    return batch;
  }

  const count = (lvl) => ring.reduce((n, e) => n + (e.lvl === lvl ? e.count : 0), 0);

  return {
    add, takeBatch, count,
    entries: () => ring.slice(),
    pendingCount: () => pending.length,
    seed(list) { for (const e of list) if (ring.length < L.ring) ring.push(e); },
    clear() { ring.length = 0; pending.length = 0; seen.clear(); dropped = 0; },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

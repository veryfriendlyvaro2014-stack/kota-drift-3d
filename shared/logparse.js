// Parser log client (baris log nginx -> entri) + ringkasan. Dipakai scripts/view-logs.js dan dites.

// satu baris log nginx (format JSON) -> { ts, ip, ua, ref, payload } atau null bila bukan log yang valid
export function parseLine(line) {
  line = line.trim();
  if (!line) return null;
  let outer;
  try { outer = JSON.parse(line); } catch { return null; }
  if (!outer || typeof outer !== 'object') return null;
  let payload = null;
  if (typeof outer.body === 'string' && outer.body) { try { payload = JSON.parse(outer.body); } catch { payload = null; } }
  return { ts: outer.ts, ip: outer.ip, ua: outer.ua, ref: outer.ref, payload };
}

// banyak baris -> daftar entri datar (satu per error), tiap entri membawa info sesi
export function flatten(lines) {
  const out = [];
  for (const line of lines) {
    const rec = parseLine(line);
    if (!rec || !rec.payload || !Array.isArray(rec.payload.entries)) continue;
    const p = rec.payload;
    for (const e of p.entries) {
      if (!e || typeof e !== 'object') continue;
      out.push({
        ts: new Date(e.last || e.t || rec.ts).toISOString(),
        lvl: e.lvl || 'error', cat: e.cat || '?', msg: String(e.msg ?? ''), count: e.count || 1,
        src: e.src, stack: e.stack, data: e.data, ctx: e.ctx,
        sid: p.sid, build: p.v, ip: rec.ip, ua: p.ua || rec.ua, view: p.w,
      });
    }
  }
  return out.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}

export function filterEntries(entries, { sinceMs, level, grep } = {}) {
  const cutoff = sinceMs ? Date.now() - sinceMs : 0;
  const g = grep ? grep.toLowerCase() : '';
  return entries.filter((e) =>
    (!cutoff || Date.parse(e.ts) >= cutoff) &&
    (!level || e.lvl === level) &&
    (!g || `${e.cat} ${e.msg} ${e.src || ''}`.toLowerCase().includes(g)));
}

// kelompokkan error yang sama; urut dari yang paling sering
export function summarize(entries) {
  const groups = new Map();
  for (const e of entries) {
    const key = `${e.cat}|${e.msg}`;
    let g = groups.get(key);
    if (!g) { g = { cat: e.cat, msg: e.msg, lvl: e.lvl, total: 0, first: e.ts, last: e.ts, sessions: new Set(), ips: new Set(), builds: new Set(), src: e.src }; groups.set(key, g); }
    g.total += e.count; g.last = e.ts; if (e.sid) g.sessions.add(e.sid); if (e.ip) g.ips.add(e.ip); if (e.build) g.builds.add(e.build);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total).map((g) => ({ ...g, sessions: g.sessions.size, ips: g.ips.size, builds: [...g.builds] }));
}

export function parseDuration(s) {
  const m = /^(\d+)\s*(s|m|h|d)$/i.exec(String(s || '').trim());
  if (!m) return 0;
  return Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2].toLowerCase()];
}

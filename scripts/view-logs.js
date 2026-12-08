#!/usr/bin/env node
// Menampilkan log error client yang dicatat nginx (/api/log).
//   ssh root@HOST "cat /opt/web/logs/client-errors.log" | npm run -s logs -- --since 24h
//   node scripts/view-logs.js client-errors.log --level error --grep websocket
// Opsi: --since 30m|2h|1d   --level error|warn|info   --grep teks   --raw (daftar lengkap)   --json
import { readFileSync } from 'node:fs';
import { flatten, filterEntries, summarize, parseDuration } from '../shared/logparse.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const flag = (name) => args.includes(`--${name}`);
const file = args.find((a, i) => !a.startsWith('--') && !['--since', '--level', '--grep'].includes(args[i - 1]));

const text = file ? readFileSync(file, 'utf8') : readFileSync(0, 'utf8');
const all = flatten(text.split('\n'));
const entries = filterEntries(all, { sinceMs: parseDuration(opt('since')), level: opt('level'), grep: opt('grep') });

if (flag('json')) { console.log(JSON.stringify(entries, null, 2)); process.exit(0); }

const C = process.stdout.isTTY ? { error: '\x1b[31m', warn: '\x1b[33m', info: '\x1b[36m', dim: '\x1b[2m', b: '\x1b[1m', r: '\x1b[0m' } : { error: '', warn: '', info: '', dim: '', b: '', r: '' };
const pad = (s, n) => String(s).padEnd(n);

console.log(`${C.b}${entries.length} entri${C.r} (dari ${all.length} total, ${new Set(entries.map((e) => e.sid)).size} sesi)\n`);
if (!entries.length) process.exit(0);

console.log(`${C.b}Ringkasan (paling sering):${C.r}`);
for (const g of summarize(entries).slice(0, 15)) {
  console.log(`  ${C[g.lvl] || ''}${pad(g.total + '×', 6)}${C.r}[${g.cat}] ${g.msg}  ${C.dim}${g.sessions} sesi, ${g.ips} IP, build ${g.builds.join(',') || '-'}, terakhir ${g.last.slice(0, 19).replace('T', ' ')}${C.r}`);
}

if (flag('raw')) {
  console.log(`\n${C.b}Daftar lengkap:${C.r}`);
  for (const e of entries) {
    console.log(`${C.dim}${e.ts.slice(0, 19).replace('T', ' ')}${C.r} ${C[e.lvl] || ''}${pad(e.lvl, 5)}${C.r} [${e.cat}] ${e.msg}${e.count > 1 ? ` ×${e.count}` : ''} ${C.dim}sid=${e.sid} ip=${e.ip}${e.src ? ' ' + e.src : ''}${C.r}`);
    if (e.data) console.log(`    ${C.dim}data: ${JSON.stringify(e.data)}${C.r}`);
    if (e.stack) console.log(e.stack.split('\n').map((l) => `    ${C.dim}${l}${C.r}`).join('\n'));
  }
} else {
  console.log(`\n${C.dim}(tambahkan --raw untuk daftar lengkap beserta stack)${C.r}`);
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLine, flatten, filterEntries, summarize, parseDuration } from './logparse.js';

const nginxLine = (payload, over = {}) => JSON.stringify({ ts: '2026-12-07T10:00:00+00:00', ip: '1.2.3.4', ua: 'UA', ref: '', body: JSON.stringify(payload), ...over });

test('parseLine: baris valid, baris rusak, body rusak', () => {
  const r = parseLine(nginxLine({ sid: 'a', entries: [] }));
  assert.equal(r.ip, '1.2.3.4');
  assert.equal(r.payload.sid, 'a');
  assert.equal(parseLine(''), null);
  assert.equal(parseLine('bukan json'), null);
  assert.equal(parseLine(JSON.stringify({ ts: 'x', body: '{rusak' })).payload, null);
});

test('flatten: satu entri per error, urut waktu, abaikan sampah', () => {
  const lines = [
    nginxLine({ sid: 's2', v: 'abc1234', w: '800x600', entries: [{ t: Date.parse('2026-12-07T10:00:05Z'), last: Date.parse('2026-12-07T10:00:05Z'), lvl: 'error', cat: 'js', msg: 'B', count: 2 }] }),
    'sampah',
    nginxLine({ sid: 's1', entries: [{ t: Date.parse('2026-12-07T10:00:01Z'), cat: 'net', msg: 'A' }, null, 5] }),
    nginxLine({ no: 'entries' }),
  ];
  const out = flatten(lines);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((e) => e.msg), ['A', 'B']);
  assert.equal(out[1].sid, 's2');
  assert.equal(out[1].build, 'abc1234');
  assert.equal(out[1].count, 2);
  assert.equal(out[0].count, 1);
});

test('filterEntries: since, level, grep', () => {
  const now = Date.now();
  const e = [
    { ts: new Date(now - 3600e3 * 5).toISOString(), lvl: 'error', cat: 'js', msg: 'lama' },
    { ts: new Date(now - 60e3).toISOString(), lvl: 'warn', cat: 'net', msg: 'WebSocket gagal' },
    { ts: new Date(now - 30e3).toISOString(), lvl: 'error', cat: 'js', msg: 'TypeError x' },
  ];
  assert.equal(filterEntries(e, { sinceMs: 3600e3 }).length, 2);
  assert.equal(filterEntries(e, { level: 'error' }).length, 2);
  assert.equal(filterEntries(e, { grep: 'websocket' }).length, 1);
  assert.equal(filterEntries(e).length, 3);
});

test('summarize: gabung error sama, hitung sesi & ip, urut jumlah', () => {
  const mk = (msg, sid, ip, count = 1) => ({ ts: '2026-12-07T10:00:00.000Z', lvl: 'error', cat: 'net', msg, count, sid, ip, build: 'v1' });
  const s = summarize([mk('A', 's1', '1.1.1.1', 3), mk('A', 's2', '2.2.2.2', 2), mk('A', 's1', '1.1.1.1'), mk('B', 's1', '1.1.1.1')]);
  assert.equal(s[0].msg, 'A');
  assert.equal(s[0].total, 6);
  assert.equal(s[0].sessions, 2);
  assert.equal(s[0].ips, 2);
  assert.equal(s[1].msg, 'B');
});

test('parseDuration', () => {
  assert.equal(parseDuration('30m'), 30 * 60e3);
  assert.equal(parseDuration('2h'), 2 * 3600e3);
  assert.equal(parseDuration('1d'), 86400e3);
  assert.equal(parseDuration('abc'), 0);
  assert.equal(parseDuration(undefined), 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { listMigrations, migrate, createDb } from './db.js';

// pool palsu: merekam semua query; `applied` = migrasi yang dianggap sudah ada di DB; `failOn` = potongan SQL yang membuat query gagal
function fakePool({ applied = [], failOn = null } = {}) {
  const log = [];
  const client = {
    async query(text, params) {
      log.push(text.trim().split('\n')[0].slice(0, 60));
      if (failOn && text.includes(failOn)) throw new Error('sintaks salah');
      if (text.startsWith('SELECT name FROM schema_migrations')) return { rows: applied.map((name) => ({ name })) };
      return { rows: [] };
    },
    release() { log.push('release'); },
  };
  return { log, async connect() { return client; } };
}
async function tmpMigrations(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mig-'));
  for (const [n, sql] of Object.entries(files)) await fs.writeFile(path.join(dir, n), sql);
  return new URL(`file:///${dir.replace(/\\/g, '/')}/`);
}

test('listMigrations: urut nama, nama aneh ditolak, bukan-sql diabaikan', () => {
  assert.deepEqual(listMigrations(['002_b.sql', '001_a.sql', 'catatan.txt']), ['001_a.sql', '002_b.sql']);
  assert.throws(() => listMigrations(['1_a.sql']), /tidak valid/);
  assert.throws(() => listMigrations(['001_Besar.sql']), /tidak valid/);
});

test('migrate: hanya yang belum diterapkan, urut, dalam transaksi, lock dilepas', async () => {
  const dir = await tmpMigrations({ '001_a.sql': 'CREATE TABLE a();', '002_b.sql': 'CREATE TABLE b();', '003_c.sql': 'CREATE TABLE c();' });
  const pool = fakePool({ applied: ['001_a.sql'] });
  const out = await migrate(pool, dir);
  assert.deepEqual(out, ['002_b.sql', '003_c.sql']);
  const l = pool.log;
  assert.ok(l[0].includes('pg_advisory_lock'));
  assert.equal(l.filter((x) => x === 'BEGIN').length, 2); assert.equal(l.filter((x) => x === 'COMMIT').length, 2);
  assert.ok(l.indexOf('CREATE TABLE b();') < l.indexOf('CREATE TABLE c();'));
  assert.ok(!l.includes('CREATE TABLE a();'), 'migrasi lama tidak diulang');
  assert.ok(l.at(-2).includes('pg_advisory_unlock') && l.at(-1) === 'release');
});

test('migrate: gagal -> ROLLBACK, berhenti, migrasi berikutnya tidak dijalankan, lock tetap dilepas', async () => {
  const dir = await tmpMigrations({ '001_a.sql': 'CREATE TABLE a();', '002_b.sql': 'BROKEN SQL;', '003_c.sql': 'CREATE TABLE c();' });
  const pool = fakePool({ failOn: 'BROKEN' });
  await assert.rejects(migrate(pool, dir), /002_b\.sql gagal: sintaks salah/);
  assert.ok(pool.log.includes('ROLLBACK')); assert.ok(!pool.log.includes('CREATE TABLE c();'));
  assert.ok(pool.log.at(-2).includes('pg_advisory_unlock') && pool.log.at(-1) === 'release');
});

test('migrasi di repo: nama valid, hanya menambah (tanpa DROP/TRUNCATE/DELETE), dan mengatur tabel yang dibutuhkan', async () => {
  const dir = new URL('../migrations/', import.meta.url);
  const names = listMigrations(await fs.readdir(dir));
  assert.ok(names.length >= 1 && names[0] === '001_init.sql');
  assert.deepEqual(names, [...names].sort());
  const all = (await Promise.all(names.map((n) => fs.readFile(new URL(n, dir), 'utf8')))).join('\n');
  const code = all.replace(/--.*$/gm, '');   // komentar tidak dihitung
  assert.ok(!/\b(DROP|TRUNCATE|DELETE\s+FROM)\b/i.test(code), 'migrasi tidak boleh menghapus data/tabel');
  for (const t of ['users', 'sessions', 'email_tokens', 'profiles']) assert.ok(new RegExp(`CREATE TABLE ${t}\\b`).test(code), t);
  assert.match(code, /email = lower\(email\)/);
});

test('createDb tanpa URL: status off, tidak membuka koneksi, close aman', async () => {
  const db = createDb({ url: '', dir: new URL('file:///x/') });
  assert.equal(db.status, 'off'); db.start(); await db.close();
  assert.throws(() => db.query('SELECT 1'), /tidak dikonfigurasi/);
});

test('createDb dengan DB tak terjangkau: status down (tidak melempar), dicoba ulang, close menghentikan', async () => {
  const dir = await tmpMigrations({ '001_a.sql': 'SELECT 1;' });
  const logs = [];
  const db = createDb({ url: 'postgres://u:p@127.0.0.1:1/x', dir, log: (m) => logs.push(m), retryMs: 20 });
  assert.equal(db.status, 'connecting');
  db.start();
  for (let i = 0; i < 100 && logs.filter((l) => l.includes('belum siap')).length < 2; i++) await new Promise((r) => setTimeout(r, 30));   // tunggu 2 percobaan (tahan beban CPU)
  assert.equal(db.status, 'down');
  assert.ok(logs.filter((l) => l.includes('belum siap')).length >= 2, 'mencoba ulang');
  await db.close();
  const n = logs.length; await new Promise((r) => setTimeout(r, 100)); assert.equal(logs.length, n, 'berhenti setelah close');
});

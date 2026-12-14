// Koneksi Postgres + migrasi skema. Opsional: tanpa DATABASE_URL, status 'off' dan game tetap jalan seperti biasa.
// Bila database mati, game tidak ikut mati (multiplayer tidak bergantung pada DB); koneksi dicoba ulang di latar belakang.
import fs from 'node:fs/promises';
import pg from 'pg';

export const MIGRATION_NAME = /^\d{3}_[a-z0-9_]+\.sql$/;
const LOCK_ID = 727301;   // advisory lock: dua instance server tidak migrasi bersamaan

// daftar file migrasi (urut nama); nama tak sesuai pola ditolak supaya salah ketik tidak diam-diam dilewati
export function listMigrations(files) {
  const sql = files.filter((f) => f.endsWith('.sql'));
  for (const f of sql) if (!MIGRATION_NAME.test(f)) throw new Error(`nama migrasi tidak valid: ${f}`);
  return sql.sort();
}

// Terapkan migrasi yang belum pernah dijalankan, tiap file dalam satu transaksi. Mengembalikan nama yang baru diterapkan.
export async function migrate(pool, dir, log = () => {}) {
  const names = listMigrations(await fs.readdir(dir));
  const client = await pool.connect();
  const applied = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const name of names) {
      if (done.has(name)) continue;
      const sql = await fs.readFile(new URL(name, dir), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`migrasi ${name} gagal: ${e.message}`);
      }
      applied.push(name); log(`migrasi diterapkan: ${name}`);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    client.release();
  }
  return applied;
}

// status: 'off' (tanpa DATABASE_URL) | 'connecting' | 'ok' | 'down'
export function createDb({ url, dir, log = () => {}, retryMs = 5000, pingMs = 15000, poolOptions = {} } = {}) {
  const db = { status: url ? 'connecting' : 'off', pool: null, applied: [] };
  if (!url) return Object.assign(db, { start() {}, async close() {}, query() { throw new Error('database tidak dikonfigurasi'); } });
  db.pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 3000, idleTimeoutMillis: 30000, ...poolOptions });
  db.pool.on('error', (e) => log(`[db] error koneksi idle: ${e.message}`));   // tanpa handler ini error idle mematikan proses
  let timer = null, pinger = null, closed = false;
  const ping = async () => {
    try { await db.pool.query('SELECT 1'); if (db.status !== 'ok' && db.migrated) { db.status = 'ok'; log('[db] tersambung kembali'); } }
    catch (e) { if (db.status === 'ok') log(`[db] terputus: ${e.message}`); db.status = db.migrated ? 'down' : db.status; }
  };
  const attempt = async () => {
    if (closed) return;
    try {
      db.applied = await migrate(db.pool, dir, log);
      db.migrated = true; db.status = 'ok'; log('[db] siap');
      pinger = setInterval(ping, pingMs); pinger.unref();
    } catch (e) {
      if (closed) return;   // percobaan yang sedang berjalan saat close(): jangan catat/jadwalkan ulang
      db.status = 'down'; log(`[db] belum siap: ${e.message} (coba lagi ${retryMs / 1000} dtk)`);
      timer = setTimeout(attempt, retryMs); timer.unref();
    }
  };
  return Object.assign(db, {
    start() { attempt(); },
    query: (text, params) => db.pool.query(text, params),
    async close() { closed = true; clearTimeout(timer); clearInterval(pinger); await db.pool.end().catch(() => {}); },
  });
}

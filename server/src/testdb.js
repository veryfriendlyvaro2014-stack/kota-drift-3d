// Helper tes integrasi: skema Postgres sementara per tes. Aktif hanya bila TEST_DATABASE_URL diisi (mis. di CI); selain itu tes dilewati.
import pg from 'pg';
import crypto from 'node:crypto';
import { createDb } from './db.js';

export const HAS_DB = !!process.env.TEST_DATABASE_URL;

export async function makeTestDb() {
  const url = process.env.TEST_DATABASE_URL, schema = `t_${crypto.randomBytes(6).toString('hex')}`;
  const admin = new pg.Pool({ connectionString: url, max: 1 });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const db = createDb({ url, dir: new URL('../migrations/', import.meta.url), poolOptions: { options: `-c search_path=${schema}` }, retryMs: 50 });
  db.start();
  for (let i = 0; i < 100 && db.status !== 'ok'; i++) await new Promise((r) => setTimeout(r, 50));
  if (db.status !== 'ok') throw new Error('database uji tidak siap');
  return { db, async drop() { await db.close(); await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); } };
}

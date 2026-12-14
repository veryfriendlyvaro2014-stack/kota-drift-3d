// Akses data akun (SQL). Semua parameter lewat placeholder; tidak ada string SQL yang disusun dari input.
import { hashToken } from './crypto.js';

const q = (db) => db.query.bind(db);

// user + profil awal dalam satu transaksi. null bila email sudah terdaftar.
export async function createUser(db, { email, passwordHash, name }) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3) RETURNING id, email, display_name, email_verified',
      [email, passwordHash, name]);
    await client.query('INSERT INTO profiles (user_id) VALUES ($1)', [rows[0].id]);
    await client.query('COMMIT');
    return rows[0];
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') return null;   // unique_violation (email)
    throw e;
  } finally { client.release(); }
}

export const findUserByEmail = async (db, email) => (await q(db)('SELECT * FROM users WHERE email = $1', [email])).rows[0] || null;
export const findUserById = async (db, id) => (await q(db)('SELECT * FROM users WHERE id = $1', [id])).rows[0] || null;
export const touchLogin = (db, id) => q(db)('UPDATE users SET last_login_at = now() WHERE id = $1', [id]);
export const setVerified = (db, id) => q(db)('UPDATE users SET email_verified = true WHERE id = $1', [id]);
export const setPassword = (db, id, hash) => q(db)('UPDATE users SET password_hash = $2 WHERE id = $1', [id, hash]);
export const setName = (db, id, name) => q(db)('UPDATE users SET display_name = $2 WHERE id = $1', [id, name]);

export async function createSession(db, userId, token, { days, ip, ua }) {
  await q(db)('INSERT INTO sessions (user_id, token_hash, expires_at, ip, user_agent) VALUES ($1, $2, now() + make_interval(days => $3), $4, $5)',
    [userId, hashToken(token), days, ip ?? null, (ua ?? '').slice(0, 200) || null]);
}
// sesi yang masih berlaku + pemiliknya
export async function getSession(db, token) {
  const { rows } = await q(db)(
    `SELECT s.id AS session_id, u.id, u.email, u.display_name, u.email_verified
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`, [hashToken(token)]);
  return rows[0] || null;
}
export const deleteSession = (db, token) => q(db)('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
export const deleteUserSessions = (db, userId, exceptId = null) => q(db)('DELETE FROM sessions WHERE user_id = $1 AND ($2::bigint IS NULL OR id <> $2)', [userId, exceptId]);
export const purgeExpired = async (db) => {
  await q(db)('DELETE FROM sessions WHERE expires_at < now()');
  await q(db)("DELETE FROM email_tokens WHERE expires_at < now() - interval '7 days'");
};

// token email: membuat yang baru membatalkan yang lama dengan jenis sama (belum dipakai)
export async function createEmailToken(db, userId, kind, token, minutes) {
  await q(db)("UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND kind = $2 AND used_at IS NULL", [userId, kind]);
  await q(db)("INSERT INTO email_tokens (user_id, kind, token_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(mins => $4))", [userId, kind, hashToken(token), minutes]);
}
// pakai token sekali (atomik): mengembalikan user_id atau null bila tidak ada/kedaluwarsa/sudah dipakai
export async function consumeEmailToken(db, kind, token) {
  const { rows } = await q(db)(
    'UPDATE email_tokens SET used_at = now() WHERE token_hash = $1 AND kind = $2 AND used_at IS NULL AND expires_at > now() RETURNING user_id',
    [hashToken(token), kind]);
  return rows[0] ? Number(rows[0].user_id) : null;
}

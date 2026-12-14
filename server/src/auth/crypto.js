// Hash password (scrypt bawaan Node, tanpa modul native) dan token acak.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const N = 1 << 15, R = 8, P = 1, KEYLEN = 64;   // ~32 MB & ~80 ms per hash: mahal bagi penebak, ringan untuk login biasa
const MAXMEM = 128 * 1024 * 1024;

// format: scrypt$N$r$p$salt(base64)$hash(base64) -> parameter ikut tersimpan, jadi bisa dinaikkan nanti tanpa merusak hash lama
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [alg, n, r, p, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt' || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), expected.length, { N: +n, r: +r, p: +p, maxmem: MAXMEM });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}
// hash palsu untuk email yang tidak ada: waktu respons login tidak membocorkan apakah email terdaftar
export const DUMMY_HASH = await hashPassword('tidak-pernah-dipakai');

// token acak untuk sesi / email; di DB hanya disimpan hash-nya (SHA-256)
export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest();

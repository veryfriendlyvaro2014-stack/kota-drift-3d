// Validasi input akun (murni, dites di auth.test.js).
import { NAME_MAX } from '../../../shared/constants.js';

export const normalizeEmail = (e) => String(e ?? '').trim().toLowerCase();
// sengaja sederhana (RFC penuh tidak berguna): ada satu @, domain bertitik, tanpa spasi/kontrol. Kebenaran alamat dibuktikan lewat email verifikasi.
export const validEmail = (e) => typeof e === 'string' && e.length >= 3 && e.length <= 254 && /^[^\s@<>()"',;:\\]+@[^\s@<>()"',;:\\]+\.[^\s@<>()"',;:\\]{2,}$/.test(e);

const COMMON = new Set(['password', '12345678', '123456789', 'qwertyui', 'password1', 'iloveyou', '11111111', 'abc12345', 'kotadrift', 'passw0rd']);
export function checkPassword(pw, email = '') {
  if (typeof pw !== 'string') return 'password_invalid';
  if (pw.length < 8) return 'password_short';
  if (pw.length > 128) return 'password_long';
  if (COMMON.has(pw.toLowerCase())) return 'password_common';
  if (email && pw.toLowerCase() === email.toLowerCase()) return 'password_common';
  return null;
}

export function cleanName(name) {
  const s = String(name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return s;
}

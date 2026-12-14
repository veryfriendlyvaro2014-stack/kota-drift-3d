// Status akun di client: sesi (cookie httpOnly di server), data pemain, dan tautan dari email (?verify= / ?reset=).
import { api, errText } from './api.js';
import { setServerSave, readLegacySave } from '../shop/shop.js';
import { logInfo } from '../core/errorlog.js';

export const account = { user: null, color: 0, imported: false, ready: false };
const subs = [];
export const onAccount = (fn) => subs.push(fn);
const notify = () => subs.forEach((fn) => fn(account));

function adopt(data) {
  account.user = data.user || null;
  if (data.profile) setServerSave(data.profile);
  if (Number.isInteger(data.color)) account.color = data.color;
  account.imported = !!data.imported;
  notify();
}

// dipanggil sekali saat halaman dimuat. Mengembalikan { user } atau { user:null, status } (status 0 = server tak terjangkau).
export async function boot() {
  const r = await api('GET', '/me');
  account.ready = true;
  if (r.ok) { adopt(r.data); return { user: account.user }; }
  account.user = null; notify();
  return { user: null, status: r.status };
}

export async function refresh() { const r = await api('GET', '/me'); if (r.ok) adopt(r.data); return r; }

export async function register({ email, password, name }) {
  const r = await api('POST', '/register', { email, password, name });
  if (r.ok) { await refresh(); logInfo('auth', 'daftar berhasil'); }
  return { ok: r.ok, error: r.ok ? '' : errText(r) };
}
export async function login({ email, password }) {
  const r = await api('POST', '/login', { email, password });
  if (r.ok) await refresh();
  return { ok: r.ok, error: r.ok ? '' : errText(r) };
}
export async function logout() { await api('POST', '/logout'); account.user = null; notify(); }
export async function forgot(email) { const r = await api('POST', '/forgot', { email }); return { ok: r.ok, error: r.ok ? '' : errText(r) }; }
export async function resetPassword(token, password) { const r = await api('POST', '/reset', { token, password }); return { ok: r.ok, error: r.ok ? '' : errText(r) }; }
export async function resendVerification() { const r = await api('POST', '/resend-verification'); return { ok: r.ok, error: r.ok ? '' : errText(r) }; }
export async function setColor(color) { account.color = color; return api('PATCH', '/profile', { color }); }

// tautan dari email: ?verify=TOKEN atau ?reset=TOKEN. Parameter dibuang dari URL segera (token tidak tinggal di riwayat/Referer).
export function takeEmailLink() {
  const q = new URLSearchParams(location.search), out = {};
  for (const k of ['verify', 'reset']) if (q.get(k)) { out[k] = q.get(k); q.delete(k); }
  if (out.verify || out.reset) history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
  return out;
}
export async function verifyEmail(token) { const r = await api('POST', '/verify-email', { token }); if (r.ok && account.user) await refresh(); return { ok: r.ok, error: r.ok ? '' : errText(r) }; }

// data lama di browser ini (sebelum ada akun) bisa diimpor SEKALI; server menyaringnya
export const hasLegacy = () => !!readLegacySave() && !account.imported;
export async function importLegacy() {
  const raw = readLegacySave();
  if (!raw) return { ok: false, error: 'Tidak ada data lama di browser ini.' };
  const r = await api('POST', '/import', { save: raw });
  if (r.ok) { setServerSave(r.data.save); account.imported = true; notify(); return { ok: true, refund: r.data.refund || 0, save: r.data.save }; }
  return { ok: false, error: r.status === 409 ? 'Data lama sudah pernah diimpor ke akun ini.' : errText(r) };
}

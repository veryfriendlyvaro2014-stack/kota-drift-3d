// Alur layar sebelum main: sinematik pembuka -> masuk/daftar (mobil Muscle R berputar di sebelah panel) -> lobi garasi.
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { garage } from '../shop/shop.js';
import { showLobby } from '../lobby.js';
import { cine, resetIntro, INTRO_LEN, TITLE_AT } from '../cine.js';
import { account, boot, login, register, forgot, resetPassword, verifyEmail, takeEmailLink } from './account.js';

const SHOWCASE = 'muscle';   // mobil yang tampil di sinematik & layar login (Dodge Challenger, Poly Pizza oleh Grzybek, CC BY 3.0)
const on = (id, v) => $(id).classList.toggle('off', !v);
const authMsg = $('auth-msg');
const say = (text, ok = false) => { authMsg.textContent = text; authMsg.className = ok ? 'ok' : ''; };

// tunggu model tampil (maks 4 dtk supaya sinematik tidak menggantung bila jaringan lambat)
const showcase = () => Promise.race([garage.show(SHOWCASE), new Promise((r) => setTimeout(r, 4000))]);

function playIntro() {
  return new Promise((resolve) => {
    const el = $('intro'), title = $('intro-title');
    game.cine = 'intro'; resetIntro();
    on('intro', true); title.classList.remove('on');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
    let finished = false, raf = 0;
    const finish = () => {
      if (finished) return; finished = true;
      cancelAnimationFrame(raf); removeEventListener('keydown', key);
      el.classList.remove('on'); on('intro', false); title.classList.remove('on');
      try { sessionStorage.setItem('kd-intro', '1'); } catch { /* storage diblokir */ }
      resolve();
    };
    const key = (e) => { if (['Escape', 'Enter', 'Space'].includes(e.code)) finish(); };
    addEventListener('keydown', key);
    el.addEventListener('click', finish, { once: true });
    const tick = () => { if (cine.t >= TITLE_AT) title.classList.add('on'); if (cine.t >= INTRO_LEN + 0.3) return finish(); raf = requestAnimationFrame(tick); };
    tick();
  });
}

function setTab(name) {
  for (const f of document.querySelectorAll('#auth form')) f.classList.toggle('off', f.dataset.form !== name);
  $('auth-tabs').classList.toggle('off', name === 'forgot' || name === 'reset');
  for (const b of document.querySelectorAll('#auth-tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  $('auth-sub').textContent = name === 'forgot' ? 'Kami kirim tautan untuk membuat password baru.' : name === 'reset' ? 'Buat password baru untuk akunmu.' : 'Masuk untuk menyimpan koin, mobil, dan part kamu.';
  say('');
}
document.querySelectorAll('#auth-tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
document.querySelectorAll('#auth [data-go]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.go)));

// satu form = satu fungsi async; tombol dikunci selama menunggu server
function wire(id, fn) {
  const form = $(id);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('.primary'); btn.disabled = true; say('Memproses…', true);
    try { await fn(); } finally { btn.disabled = false; }
  });
}

let resolveAuthed = null;
function authed() { if (resolveAuthed) { const r = resolveAuthed; resolveAuthed = null; r(); } }
wire('form-login', async () => {
  const r = await login({ email: $('li-email').value, password: $('li-pass').value });
  if (!r.ok) return say(r.error);
  $('li-pass').value = ''; authed();
});
wire('form-register', async () => {
  const r = await register({ name: $('rg-name').value, email: $('rg-email').value, password: $('rg-pass').value });
  if (!r.ok) return say(r.error);
  $('rg-pass').value = ''; authed();
});
wire('form-forgot', async () => {
  const r = await forgot($('fg-email').value);
  say(r.ok ? 'Jika email itu terdaftar, tautan reset sudah dikirim. Cek kotak masuk (dan spam).' : r.error, r.ok);
});
let resetToken = '';
wire('form-reset', async () => {
  const r = await resetPassword(resetToken, $('rs-pass').value);
  if (!r.ok) return say(r.error);
  $('rs-pass').value = ''; resetToken = ''; setTab('login'); say('Password diganti. Silakan masuk dengan password baru.', true);
});

// Menunggu sampai pemain punya sesi (login/daftar). Mobil showcase di sebelah panel.
async function authStage(note) {
  game.cine = 'auth'; on('start', false); on('auth', true);
  await showcase();
  if (note) say(note.text, note.ok);
  await new Promise((r) => { resolveAuthed = r; });
  on('auth', false);
}

// titik masuk: dipanggil main.js setelah dunia dimuat. Selesai saat pemain sudah di lobi (berakun).
export async function runFlow() {
  const link = takeEmailLink();
  let seen = false; try { seen = sessionStorage.getItem('kd-intro') === '1'; } catch { /* abaikan */ }
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const session = boot();                      // cek sesi selagi sinematik berjalan
  await showcase();
  if (!seen && !reduce && !link.reset) await playIntro();
  const first = await session;

  let note = null;
  if (link.verify) {
    const v = await verifyEmail(link.verify);
    note = { text: v.ok ? 'Email terverifikasi ✓' : v.error, ok: v.ok };
  }
  const loop = async (first) => {
    if (!first.user || link.reset) {
      if (link.reset) { resetToken = link.reset; link.reset = ''; setTab('reset'); } else setTab('login');
      if (first.status === 0 || first.status === 503) note = { text: 'Server belum siap. Coba lagi sebentar.', ok: false };
      await authStage(note); note = null;
    }
    game.cine = null; showLobby(true); on('start', true);
    if (note) { $('acct-msg').textContent = note.text; note = null; }   // mis. hasil verifikasi email dari tautan
  };
  await loop(first);
  // keluar akun dari lobi -> kembali ke layar login
  document.addEventListener('kd:loggedout', async () => { await showcase(); on('start', false); await loop({ user: null }); });
  if (account.user && !account.user.verified && !link.verify) { /* bar akun di lobi sudah menampilkan tombol kirim ulang */ }
}

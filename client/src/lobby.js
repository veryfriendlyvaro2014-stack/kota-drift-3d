import * as THREE from 'three';
import { $ } from './core/util.js';
import { net, on } from './net/client.js';
import { roster, onRoster, onToast } from './net/multiplayer.js';
import { police } from './police/police.js';
import { colorHex } from './car/remoteCar.js';
import { car } from './car/localCar.js';
import { setUserColor } from './car/carModel.js';
import { CAR_COLORS } from '../../shared/constants.js';
import { account, onAccount, setColor, logout, resendVerification, hasLegacy, importLegacy } from './auth/account.js';
import { garage } from './shop/shop.js';
import { CARS, CAR_BY_ID } from '../../shared/cars.js';
import { computeStats, estimateTopKmh } from '../../shared/shop.js';

/* ---------- warna mobil (disimpan di akun) ---------- */
const colorsEl = $('colors');
let color = 0;
const swatches = CAR_COLORS.map((_, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.style.background = colorHex(i); b.setAttribute('aria-label', `Warna ${i + 1}`);
  b.addEventListener('click', () => { pickColor(i); setColor(i); });
  colorsEl.appendChild(b);
  return b;
});
export function pickColor(i) {
  color = i;
  swatches.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
  setUserColor(car, CAR_COLORS[i]);
}
pickColor(0);
onAccount((a) => { if (a.user && a.color !== color) pickColor(a.color); renderAcct(); renderCar(); });   // data akun masuk/berubah -> lobi ikut

/* ---------- akun (bar di atas lobi) ---------- */
const acctMsg = $('acct-msg');
function renderAcct() {
  const u = account.user; if (!u) return;
  $('acct-name').textContent = u.name;
  $('acct-mail').textContent = u.verified ? `✓ ${u.email}` : `${u.email} (belum diverifikasi)`;
  $('acct-verify').hidden = u.verified;
  $('acct-import').hidden = !hasLegacy();
}
$('acct-verify').addEventListener('click', async () => {
  const r = await resendVerification();
  acctMsg.textContent = r.ok ? 'Email verifikasi dikirim. Cek kotak masuk (dan folder spam).' : r.error;
});
$('acct-import').addEventListener('click', async () => {
  if (!confirm('Impor koin, mobil, dan part dari browser ini ke akunmu? Hanya bisa sekali. Kode akses (mis. Knalpot Tank) tidak ikut diimpor dan harus dimasukkan lagi; harga part itu dikembalikan sebagai koin.')) return;
  const r = await importLegacy();
  acctMsg.textContent = r.ok ? `Data lama diimpor${r.refund ? ` (+${r.refund.toLocaleString('id-ID')} koin dari part kode akses)` : ''}.` : r.error;
  renderAcct(); renderCar();
});
$('acct-out').addEventListener('click', async () => { await logout(); acctMsg.textContent = ''; document.dispatchEvent(new CustomEvent('kd:loggedout')); });

/* ---------- garasi: pilih / beli mobil (display 3D berputar di belakang panel) ---------- */
const fmt = (n) => n.toLocaleString('id-ID');
const goEl = $('go'), btn = $('car-btn'), msgEl = $('car-msg');
let idx = Math.max(0, CARS.findIndex((c) => c.id === garage.carId)), ready = false;
const top = (id) => estimateTopKmh(computeStats(garage.equipped, id));
const acc = (id) => { const s = computeStats(garage.equipped, id); return (s.grip + s.steer) / 2; };
const bestTop = () => Math.max(...CARS.map((c) => top(c.id))), bestAcc = () => Math.max(...CARS.map((c) => acc(c.id)));
function updateGo() {
  if (!ready) return;
  const owned = garage.owns(CARS[idx].id);
  goEl.disabled = !owned;
  goEl.textContent = owned ? 'MULAI MENGEMUDI' : CARS[idx].reward ? 'MOBIL HADIAH MISI (BELUM DIDAPAT)' : 'BELI MOBIL INI DULU';
}
// skin polisi: muncul setelah misi selesai; berlaku untuk semua mobil
const skinBtn = $('skin-btn');
function renderSkin() {
  const own = garage.skins.includes('police');
  $('skin-row').classList.toggle('off', !own);
  const blocked = !!(CARS[idx].noSkin || CAR_BY_ID[garage.carId]?.noSkin);   // mis. Ferrari F40: tidak bisa berskin
  skinBtn.disabled = blocked;
  skinBtn.textContent = blocked ? 'Skin Polisi tidak bisa dipasang di mobil ini' : garage.skin === 'police' ? 'Skin Polisi: AKTIF (lepas)' : 'Pakai Skin Polisi';
  skinBtn.className = !blocked && garage.skin === 'police' ? 'use' : '';
}
skinBtn.addEventListener('click', async () => {
  skinBtn.disabled = true;
  const r = await garage.setSkin(garage.skin === 'police' ? null : 'police');
  if (!r.ok) msgEl.textContent = r.text;
  renderSkin();
});
function renderCar() {
  renderSkin();
  const c = CARS[idx], owned = garage.owns(c.id), cur = garage.carId === c.id;
  $('car-name').textContent = c.name; $('car-count').textContent = `${idx + 1}/${CARS.length}`; $('car-desc').textContent = c.desc;
  $('bar-speed').style.width = `${(top(c.id) / bestTop()) * 100}%`; $('val-speed').textContent = `${top(c.id)} km/j`;
  $('bar-acc').style.width = `${(acc(c.id) / bestAcc()) * 100}%`; $('val-acc').textContent = `${Math.round(acc(c.id) * 100)}`;
  $('lobbyCoins').textContent = fmt(garage.coins);
  const locked = !owned && !!c.reward;   // mobil hadiah misi: tidak dijual
  btn.disabled = cur || locked; btn.className = owned ? 'use' : '';
  btn.textContent = cur ? 'DIPAKAI' : locked ? '🔒 HADIAH MISI' : owned ? 'PAKAI' : c.price ? `BELI 🪙 ${fmt(c.price)}` : 'PAKAI';
  updateGo();
}
function go(step) { idx = (idx + step + CARS.length) % CARS.length; msgEl.textContent = ''; garage.show(CARS[idx].id); renderCar(); }
$('car-prev').addEventListener('click', () => go(-1));
$('car-next').addEventListener('click', () => go(1));
let carBusy = false;
btn.addEventListener('click', async () => {
  if (carBusy) return;
  if (!garage.owns(CARS[idx].id) && CARS[idx].reward) return;   // hadiah misi tidak bisa dibeli
  carBusy = true; btn.disabled = true;
  const c = CARS[idx];
  if (!garage.owns(c.id)) {
    const r = await garage.buy(c.id);
    if (!r.ok) { carBusy = false; msgEl.textContent = r.reason === 'poor' ? `Koin kurang ${fmt(r.need || 0)}. Ngebut di atas 100 km/jam untuk dapat koin!` : r.text; renderCar(); return; }
    msgEl.textContent = `${c.name} terbeli!`;
  } else msgEl.textContent = '';
  const s = await garage.select(c.id);
  carBusy = false;
  if (!s.ok) msgEl.textContent = s.text;
  renderCar();
});
addEventListener('keydown', (e) => {   // panah kiri/kanan ganti mobil di lobi (kecuali sedang mengetik nama)
  if (document.getElementById('start').classList.contains('off') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (e.code === 'ArrowLeft') go(-1); else if (e.code === 'ArrowRight') go(1);
});
renderCar();
// lampu sorot khusus lobi supaya cat & pantulan mobil terlihat jelas walau malam; dicopot saat mulai main
const html = document.documentElement; html.classList.add('lobby');
const showLight = new THREE.SpotLight(0xfff3e2, 1000, 30, 0.8, 0.9, 2);
showLight.position.set(4, 9, 7); showLight.target.position.set(0, 0.4, 0); car.mesh.add(showLight, showLight.target);
export function leaveLobby() { html.classList.remove('lobby'); car.mesh.remove(showLight, showLight.target); showLight.dispose(); }
// dipanggil main.js setelah dunia selesai dimuat
export function lobbyReady() { ready = true; updateGo(); }

// Mobil yang tampil = yang dipakai (tombol MULAI hanya aktif untuk mobil yang dimiliki; GO memanggil ini sebelum join).
// Nama/warna/mobil sebenarnya diambil SERVER dari akun saat hello; nilai di sini hanya untuk cadangan dev tanpa database.
export async function getProfile() {
  const c = CARS[idx];
  if (garage.owns(c.id) && garage.carId !== c.id) await garage.select(c.id);
  return { name: account.user ? account.user.name : '', color, car: garage.carId };
}
// layar lobi tampil/sembunyi (dipakai alur login)
export function showLobby(on) { $('start').classList.toggle('off', !on); if (on) { idx = Math.max(0, CARS.findIndex((c) => c.id === garage.carId)); garage.show(garage.carId); renderAcct(); renderCar(); } }

/* ---------- status server ---------- */
const netEl = $('net'), netText = $('net-text'), pingEl = $('ping');
function statusText() {
  if (net.reject === 'version') return ['offline', 'Versi game beda dengan server. Muat ulang halaman.'];
  if (net.reject === 'kicked') return ['offline', 'Kamu dikeluarkan dari server (atau akun dipakai dari tempat lain). Muat ulang halaman.'];
  if (net.reject === 'auth') return ['offline', 'Sesi tidak valid. Muat ulang halaman dan masuk lagi.'];
  if (net.status === 'offline') return ['offline', 'Server tidak terjangkau. Main solo.'];
  if (net.status === 'connecting') return ['connecting', 'Menghubungkan ke server…'];
  if (net.joined) return ['online', `Online · ${net.online}/${net.max} pemain`];
  if (net.online >= net.max) return ['connecting', `Room penuh (${net.online}/${net.max}). Main solo dulu, otomatis masuk saat ada slot.`];
  return ['online', `Online · ${net.online}/${net.max} pemain`];
}
function renderStatus() {
  const [s, text] = statusText();
  netEl.dataset.s = s; netText.textContent = text;
}
on('status', renderStatus);
renderStatus();

/* ---------- daftar pemain & ping ---------- */
const playersEl = $('players'), listEl = $('plist'), titleEl = $('players-title');
function renderRoster() {
  playersEl.classList.toggle('on', net.joined);
  if (!net.joined) { pingEl.textContent = ''; return; }
  titleEl.textContent = `PEMAIN ${roster.size}/${net.max}`;
  const rows = [...roster.values()].sort((a, b) => (b.me - a.me) || a.id - b.id);
  listEl.replaceChildren(...rows.map((r) => {
    const li = document.createElement('li'), dot = document.createElement('i'), name = document.createElement('span'), ping = document.createElement('small');
    if (r.me) li.className = 'me';
    dot.style.background = colorHex(r.color);
    name.textContent = (police.chasedIds.has(r.id) ? '🚨 ' : '') + (r.me ? `${r.name} (kamu)` : r.name);
    ping.textContent = r.ping ? `${r.ping} ms` : '';
    li.append(dot, name, ping);
    return li;
  }));
}
onRoster(renderRoster);
on('status', renderRoster);
setInterval(() => { if (net.joined) pingEl.textContent = ` · ${Math.round(net.rtt)} ms`; }, 1000);

/* ---------- notifikasi singkat ---------- */
const toastsEl = $('toasts');
onToast((msg) => {
  const d = document.createElement('div');
  d.className = 'panel'; d.textContent = msg;
  toastsEl.appendChild(d);
  setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 400); }, 2600);
  while (toastsEl.children.length > 4) toastsEl.firstChild.remove();
});

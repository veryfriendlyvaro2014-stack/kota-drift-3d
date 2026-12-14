import * as THREE from 'three';
import { $ } from './core/util.js';
import { net, on } from './net/client.js';
import { roster, onRoster, onToast } from './net/multiplayer.js';
import { colorHex } from './car/remoteCar.js';
import { car } from './car/localCar.js';
import { CAR_COLORS, NAME_MAX } from '../../shared/constants.js';
import { garage } from './shop/shop.js';
import { CARS } from '../../shared/cars.js';
import { computeStats, estimateTopKmh } from '../../shared/shop.js';

/* ---------- profil (nama & warna) di layar mulai ---------- */
const KEY = 'kota-drift-profile';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
const nameEl = $('name'), colorsEl = $('colors');
nameEl.maxLength = NAME_MAX;
nameEl.value = typeof saved.name === 'string' ? saved.name : '';
let color = Number.isInteger(saved.color) && saved.color < CAR_COLORS.length ? saved.color : Math.floor(Math.random() * CAR_COLORS.length);

const swatches = CAR_COLORS.map((_, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.style.background = colorHex(i); b.setAttribute('aria-label', `Warna ${i + 1}`);
  b.addEventListener('click', () => pickColor(i));
  colorsEl.appendChild(b);
  return b;
});
function pickColor(i) {
  color = i;
  swatches.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
  car.paint.color.setHex(CAR_COLORS[i]);
}
pickColor(color);

/* ---------- garasi: pilih / beli mobil (display 3D berputar di belakang panel) ---------- */
const fmt = (n) => n.toLocaleString('id-ID');
const goEl = $('go'), btn = $('car-btn'), msgEl = $('car-msg');
let idx = Math.max(0, CARS.findIndex((c) => c.id === garage.carId)), ready = false;
const top = (id) => estimateTopKmh(computeStats(garage.equipped, id));
const acc = (id) => { const s = computeStats(garage.equipped, id); return (s.grip + s.steer) / 2; };
const best = CARS[CARS.length - 1].id;
function updateGo() {
  if (!ready) return;
  const owned = garage.owns(CARS[idx].id);
  goEl.disabled = !owned;
  goEl.textContent = owned ? 'MULAI MENGEMUDI' : 'BELI MOBIL INI DULU';
}
function renderCar() {
  const c = CARS[idx], owned = garage.owns(c.id), cur = garage.carId === c.id;
  $('car-name').textContent = c.name; $('car-count').textContent = `${idx + 1}/${CARS.length}`; $('car-desc').textContent = c.desc;
  $('bar-speed').style.width = `${(top(c.id) / top(best)) * 100}%`; $('val-speed').textContent = `${top(c.id)} km/j`;
  $('bar-acc').style.width = `${(acc(c.id) / acc(best)) * 100}%`; $('val-acc').textContent = `${Math.round(acc(c.id) * 100)}`;
  $('lobbyCoins').textContent = fmt(garage.coins);
  btn.disabled = cur; btn.className = owned ? 'use' : '';
  btn.textContent = cur ? 'DIPAKAI' : owned ? 'PAKAI' : c.price ? `BELI 🪙 ${fmt(c.price)}` : 'PAKAI';
  updateGo();
}
function go(step) { idx = (idx + step + CARS.length) % CARS.length; msgEl.textContent = ''; garage.show(CARS[idx].id); renderCar(); }
$('car-prev').addEventListener('click', () => go(-1));
$('car-next').addEventListener('click', () => go(1));
btn.addEventListener('click', () => {
  const c = CARS[idx];
  if (!garage.owns(c.id)) {
    const r = garage.buy(c.id);
    if (!r.ok) { msgEl.textContent = r.reason === 'poor' ? `Koin kurang ${fmt(r.need)}. Ngebut di atas 100 km/jam untuk dapat koin!` : 'Tidak bisa dibeli.'; renderCar(); return; }
    msgEl.textContent = `${c.name} terbeli!`;
  } else msgEl.textContent = '';
  garage.select(c.id); renderCar();
});
addEventListener('keydown', (e) => {   // panah kiri/kanan ganti mobil di lobi (kecuali sedang mengetik nama)
  if (document.getElementById('start').style.display === 'none' || document.activeElement === nameEl) return;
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

export function getProfile() {
  if (garage.owns(CARS[idx].id)) garage.select(CARS[idx].id);   // mobil yang sedang ditampilkan = yang dipakai
  const p = { name: nameEl.value.trim().slice(0, NAME_MAX), color, car: garage.carId };
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage diblokir: tidak apa-apa */ }
  nameEl.blur();
  return p;
}

/* ---------- status server ---------- */
const netEl = $('net'), netText = $('net-text'), pingEl = $('ping');
function statusText() {
  if (net.reject === 'version') return ['offline', 'Versi game beda dengan server. Muat ulang halaman.'];
  if (net.reject === 'kicked') return ['offline', 'Kamu dikeluarkan dari server. Main solo.'];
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
    name.textContent = r.me ? `${r.name} (kamu)` : r.name;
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

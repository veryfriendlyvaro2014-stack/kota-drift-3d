import { $ } from './core/util.js';
import { net, on } from './net/client.js';
import { roster, onRoster, onToast } from './net/multiplayer.js';
import { colorHex } from './car/remoteCar.js';
import { car } from './car/localCar.js';
import { CAR_COLORS, NAME_MAX } from '../../shared/constants.js';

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

export function getProfile() {
  const p = { name: nameEl.value.trim().slice(0, NAME_MAX), color };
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

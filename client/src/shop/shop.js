import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { keys, typing } from '../input.js';
import { chassis, car, state, setTune } from '../car/localCar.js';
import { setCarParts } from '../car/parts.js';
import { applyCarModel, preloadCarModels } from '../car/carModel.js';
import { placeAt, updatePlaces } from '../world/places.js';
import { coinSound } from '../audio.js';
import { on, net, sendJson } from '../net/client.js';
import {
  SLOTS, SLOT_BY_ID, ITEM_BY_ID, itemsOf, createSave, sanitizeSave, buy, equip, owns,
  createEarner, earn, computeStats, estimateTopKmh, coinRate, START_COINS, isUnlocked, unlock,
} from '../../../shared/shop.js';
import { buyCar, selectCar, ownsCar } from '../../../shared/cars.js';

/* ====================== simpanan (localStorage) ====================== */
const KEY = 'kd-save-v1';
let welcome = false;   // true bila ini save baru / save lama yang baru dapat modal awal
const load = () => {
  let raw = null; try { raw = JSON.parse(localStorage.getItem(KEY)); } catch { /* data rusak: mulai baru */ }
  welcome = !raw || !(raw.v >= 2);
  return sanitizeSave(raw);
};
let save = load(), dirty = false, lastSave = 0;
const earner = createEarner();
function persist() { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* mode privat: abaikan */ } dirty = false; lastSave = performance.now(); }
persist();   // simpan segera: save lama sudah bermigrasi, bonus tidak boleh diberikan lagi saat reload
addEventListener('pagehide', () => { if (dirty) persist(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && dirty) persist(); });

/* ====================== loadout -> mobil ====================== */
let preview = null;   // { slot, id }: pratinjau part di toko (belum dibeli/dipasang)
const loadout = () => (preview ? { ...save.equipped, [preview.slot]: preview.id } : save.equipped);
function apply() {
  applyCarModel(car, save.car).then((changed) => { if (changed) setCarParts(car, loadout()); });   // model baru: pasang ulang part di badan baru
  const l = loadout(); setCarParts(car, l); setTune(computeStats(l, save.car));
}
preloadCarModels();
apply();

/* ====================== elemen UI ====================== */
const ui = $('shopui'), tabsEl = $('shopTabs'), listEl = $('shopList'), statsEl = $('shopStats'), promptEl = $('placePrompt');
const coinN = $('coinN'), coinBox = $('coins'), coinHint = $('coinHint'), shopCoins = $('shopCoins').querySelector('b');
let tab = 'exhaust';
const fmt = (n) => n.toLocaleString('id-ID');

function toast(text) {
  const box = $('toasts'); if (!box) return;
  const d = document.createElement('div'); d.className = 'panel'; d.textContent = text; box.appendChild(d);
  setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 450); }, 2200);
}
function coinsChanged(pulse) {
  coinN.textContent = fmt(save.coins); shopCoins.textContent = fmt(save.coins);
  if (pulse) { coinBox.classList.remove('pop'); void coinBox.offsetWidth; coinBox.classList.add('pop'); }
}
coinsChanged(false);

/* ====================== render menu ====================== */
const FLAME = ['Tanpa api', 'Letupan api', 'Api nitro', 'Api penuh', 'Api roket'], TONE = ['Standar', 'Sport', 'Racing', 'Garang', 'Mengaum'];
const pct = (v) => `${v >= 1 ? '+' : ''}${Math.round((v - 1) * 100)}%`;
function chips(it) {
  const f = it.fx || {}, c = [];
  if (f.power) c.push(`Tenaga ${pct(f.power)}`);
  if (f.accel) c.push(`Akselerasi ${pct(f.accel)}`);
  if (f.drag) c.push(`Top speed ${pct(1 / f.drag)}`);
  if (f.down) c.push(`Downforce +${Math.round(f.down * 100)}%`);
  if (f.thrust) c.push(`🚀 Dorongan roket ${Math.round(f.thrust / 1000)} kN`);
  if (f.flame) c.push(`🔥 ${FLAME[f.flame]}`);
  return c.map((x) => `<span>${x}</span>`).join('');
}

function renderTabs() {
  tabsEl.innerHTML = SLOTS.map((s) => {
    const n = mode() === 'garage' ? itemsOf(s.id).filter((i) => i.price > 0 && owns(save, i.id)).length : 0;
    return `<button role="tab" data-slot="${s.id}" aria-selected="${s.id === tab}">${s.name}${n ? `<i>${n}</i>` : ''}</button>`;
  }).join('');
}

function renderList() {
  const m = mode(), slot = SLOT_BY_ID[tab], eq = save.equipped[tab];
  let html = '';
  if (m === 'garage') {
    if (slot.stock === null) html += `<div class="item ${eq === null ? 'on' : ''}"><div><b>Tanpa part</b><p>Lepas part ${slot.name.toLowerCase()}.</p></div><button data-act="unequip" ${eq === null ? 'disabled' : ''}>${eq === null ? 'Terpasang' : 'Copot'}</button></div>`;
    for (const it of itemsOf(tab)) {
      const have = owns(save, it.id), on = eq === it.id;
      html += `<div class="item ${on ? 'on' : ''} ${have ? '' : 'locked'}"><div><b>${it.name}</b><p>${it.desc}</p><div class="chips">${chips(it)}</div></div>` +
        (have ? `<button data-act="equip" data-id="${it.id}" ${on ? 'disabled' : ''}>${on ? 'Terpasang' : 'Pasang'}</button>` : `<button disabled title="Beli di Toko Part">🔒 🪙 ${fmt(it.price)}</button>`) + '</div>';
    }
  } else {
    for (const it of itemsOf(tab).filter((i) => i.price > 0)) {
      const have = owns(save, it.id), poor = save.coins < it.price, sel = preview && preview.id === it.id, gated = !have && !isUnlocked(save, it.id);
      html += `<div class="item ${have ? 'owned' : ''} ${gated ? 'gated' : ''} ${sel ? 'sel' : ''}" data-id="${it.id}"><div><b>${it.name}</b><p>${it.desc}</p><div class="chips">${chips(it)}</div>` +
        (gated ? `<div class="unlock-row"><input data-unlock="${it.id}" maxlength="40" placeholder="🔒 Masukkan kode akses" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Kode akses ${it.name}"><button data-act="unlock" data-id="${it.id}">Buka</button></div><small class="unlock-msg" data-msg="${it.id}"></small>` : '') + '</div>' +
        (have ? `<button disabled title="Pasang di Bengkel">Dimiliki ✓</button>`
          : gated ? `<button disabled title="Buka dengan kode akses dulu">🔒 ${fmt(it.price)}</button>`
          : `<button data-act="buy" data-id="${it.id}" ${poor ? 'disabled' : ''} title="${poor ? `Kurang ${fmt(it.price - save.coins)} koin` : ''}">Beli 🪙 ${fmt(it.price)}</button>`) + '</div>';
    }
    html += `<p class="hint">Klik part untuk melihatnya di mobilmu. Part yang dibeli dipasang di <b>Bengkel</b> (gedung oranye di seberang jalan).</p>`;
  }
  listEl.innerHTML = html;
}

function statRow(label, cur, pre, text, max) {
  const d = pre - cur, cls = Math.abs(d) < 1e-9 ? '' : d > 0 ? 'up' : 'down';
  return `<div class="row ${cls}"><span>${label}</span><div class="bar"><i style="width:${Math.min(100, (pre / max) * 100)}%"></i></div><b>${text}</b></div>`;
}
function renderStats() {
  const a = computeStats(save.equipped, save.car), b = computeStats(loadout(), save.car);
  const top = (s) => estimateTopKmh(s);
  const chg = (x, y, f) => (x === y ? f(y) : `${f(x)} → ${f(y)}`);
  statsEl.innerHTML =
    statRow('Tenaga', a.power, b.power, chg(a.power, b.power, (v) => `${Math.round(v * 100)}%`), 2) +
    statRow('Akselerasi', a.accel, b.accel, chg(a.accel, b.accel, (v) => `${Math.round(v * 100)}%`), 1.3) +
    statRow('Top speed', top(a), top(b), chg(top(a), top(b), (v) => `${v} km/h`), 1100) +
    statRow('Dorongan', a.thrust, b.thrust, chg(a.thrust, b.thrust, (v) => (v ? `${Math.round(v / 1000)} kN` : '-')), 33000) +
    statRow('Downforce', a.down, b.down, chg(a.down, b.down, (v) => `${Math.round(v * 100)}%`), 2) +
    statRow('Beban depan', a.downF / a.down, b.downF / b.down, chg(a.downF / a.down, b.downF / b.down, (v) => `${Math.round(v * 100)}% depan / ${Math.round((1 - v) * 100)}% belakang`), 1) +
    statRow('Api', a.flame, b.flame, chg(a.flame, b.flame, (v) => FLAME[v]), 4) +
    statRow('Suara', a.tone, b.tone, chg(a.tone, b.tone, (v) => TONE[v]), 4);
}
function renderAll() { renderTabs(); renderList(); renderStats(); coinsChanged(false); }
const mode = () => game.menu;

/* ====================== buka / tutup ====================== */
function open(kind) {
  game.menu = kind; preview = null; tab = 'exhaust';
  for (const k in keys) keys[k] = false;
  $('shopTitle').textContent = kind === 'shop' ? 'TOKO PART' : 'BENGKEL';
  $('shopSub').textContent = kind === 'shop' ? 'Beli part dengan koin hasil ngebut' : 'Pasang part yang sudah kamu beli';
  ui.dataset.kind = kind; ui.hidden = false; promptEl.hidden = true; lastPrompt = '';
  renderAll(); persist();
}
function close() {
  game.menu = null; preview = null; apply(); ui.hidden = true; persist();
}

addEventListener('keydown', (e) => {
  if (typing(e) || !game.started) return;
  if (e.code === 'Escape' && game.menu) { close(); return; }
  if (e.code === 'KeyE') { if (game.menu) close(); else tryEnter(); }
});
$('shopClose').addEventListener('click', close);
tabsEl.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-slot]'); if (!b) return;
  tab = b.dataset.slot; preview = null; apply(); renderAll();
});
listEl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (btn) {
    const act = btn.dataset.act, id = btn.dataset.id;
    if (act === 'unlock') { submitUnlock(id, btn.closest('.unlock-row').querySelector('input').value); return; }   // jangan render ulang: kolom kode jangan hilang
    if (act === 'buy') {
      const r = buy(save, id);
      if (r.ok) { toast(`Dibeli: ${ITEM_BY_ID[id].name}. Pasang di Bengkel!`); preview = null; apply(); dirty = true; persist(); coinSound(); }
      else toast(r.reason === 'poor' ? `Koin kurang ${fmt(r.need)}` : r.reason === 'locked' ? 'Part ini butuh kode akses dulu' : 'Tidak bisa dibeli');
    } else if (act === 'equip') {
      if (equip(save, tab, id).ok) { apply(); persist(); toast(`Terpasang: ${ITEM_BY_ID[id].name}`); }
    } else if (act === 'unequip') {
      if (equip(save, tab, null).ok) { apply(); persist(); }
    }
    renderAll(); return;
  }
  if (e.target.closest('.unlock-row')) return;   // mengetik/mengklik kolom kode tidak memicu pratinjau (yang merender ulang kartu)
  const card = e.target.closest('.item[data-id]');   // pratinjau di toko
  if (card && mode() === 'shop') { preview = { slot: tab, id: card.dataset.id }; apply(); renderList(); renderStats(); }
});

/* ====================== kode akses part ====================== */
// Part bergerbang (Knalpot Tank) butuh kode. Kode diverifikasi SERVER (daftar kode hanya ada di konfigurasi VPS, bukan di repo/bundle);
// server menjawab id part yang dibuka. Setelah terbuka, part dibeli dengan koin seperti biasa.
let ulPending = null, ulTimer = 0;
function ulSay(id, text, ok) { const el = listEl.querySelector(`.unlock-msg[data-msg="${id}"]`); if (el) { el.textContent = text; el.className = `unlock-msg ${ok ? 'ok' : 'bad'}`; } }
function submitUnlock(id, code) {
  code = String(code).trim();
  if (!code) return ulSay(id, 'Masukkan kode dulu.', false);
  if (net.status !== 'online') return ulSay(id, 'Server tidak terjangkau. Kode hanya bisa diperiksa saat online.', false);
  if (ulPending) return;
  ulPending = id; ulSay(id, 'Memeriksa kode…', true);
  sendJson({ t: 'unlock', code });
  ulTimer = setTimeout(() => { if (ulPending) { const x = ulPending; ulPending = null; ulSay(x, 'Tidak ada jawaban dari server, coba lagi.', false); } }, 6000);
}
listEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches && e.target.matches('input[data-unlock]')) { e.preventDefault(); submitUnlock(e.target.dataset.unlock, e.target.value); }
});
on('unlock', (m) => {
  if (!ulPending) return;
  const id = ulPending; ulPending = null; clearTimeout(ulTimer);
  if (!m.ok) return ulSay(id, m.reason === 'slow' ? 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.' : 'Kode salah.', false);
  if (!unlock(save, m.item).ok) return ulSay(id, 'Kode tidak dikenali.', false);
  dirty = true; persist(); coinSound(); toast(`🔓 Terbuka: ${ITEM_BY_ID[m.item].name}. Sekarang bisa dibeli!`);
  if (game.menu === 'shop') renderAll();
});

/* ====================== zona masuk ====================== */
let lastPrompt = '', nearPlace = null;
const MAX_ENTER_KMH = 25;
function tryEnter() { if (!game.raceActive && nearPlace && state.speed * 3.6 < MAX_ENTER_KMH) open(nearPlace.kind); }
promptEl.addEventListener('click', tryEnter);
function setPrompt(html) { if (html === lastPrompt) return; lastPrompt = html; promptEl.hidden = !html; promptEl.innerHTML = html; }

/* ====================== per frame ====================== */
let hintRate = 0;
export function updateShop(dt) {
  updatePlaces(performance.now() / 1000);
  if (!game.started || game.menu) return;
  if (welcome) { welcome = false; toast(`🎁 Modal awal ${START_COINS} koin! Ngebut di atas 100 km/jam = 1 koin/detik, di atas 200 = 3 koin/detik.`); }
  const kmh = state.speed * 3.6;
  const n = earn(earner, save, dt, kmh);
  if (n) { coinsChanged(true); coinSound(); dirty = true; }
  const rate = coinRate(kmh);
  if (rate !== hintRate) {
    hintRate = rate; coinHint.textContent = rate ? `${rate >= 3 ? '🔥🔥' : '🔥'} +${rate} koin/detik` : '';
    coinBox.classList.toggle('hot', rate > 0); coinBox.classList.toggle('hot3', rate >= 3);
  }
  nearPlace = game.raceActive ? null : placeAt(chassis.position.x, chassis.position.z);   // saat balapan toko tidak bisa dimasuki
  if (!nearPlace) setPrompt('');
  else if (kmh < MAX_ENTER_KMH) setPrompt(`Tekan <b>E</b> untuk masuk <b>${nearPlace.name}</b>`);
  else setPrompt(`Pelankan mobil (&lt; ${MAX_ENTER_KMH} km/h) untuk masuk <b>${nearPlace.name}</b>`);
  if (dirty && performance.now() - lastSave > 3000) persist();
}

// hadiah dari luar toko (mis. balapan): tambah koin, simpan, dan beri umpan balik
export function awardCoins(n) {
  if (!(n > 0)) return;
  save.coins += Math.floor(n); dirty = true; coinsChanged(true); coinSound(); persist();
}

/* ====================== garasi (dipakai lobi) ====================== */
// show = pratinjau visual saja; buy/select mengubah simpanan. Stat mobil mengalir lewat computeStats(loadout, save.car).
export const garage = {
  get carId() { return save.car; },
  get coins() { return save.coins; },
  get equipped() { return save.equipped; },
  owns: (id) => ownsCar(save, id),
  show(id) { applyCarModel(car, id).then((changed) => { if (changed) setCarParts(car, loadout()); }); },
  buy(id) { const r = buyCar(save, id); if (r.ok) { persist(); coinsChanged(true); coinSound(); } return r; },
  select(id) { const r = selectCar(save, id); if (r.ok) { persist(); apply(); } return r; },
};

export const shop = { get save() { return save; }, open, close, tick: updateShop };

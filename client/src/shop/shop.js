import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { keys, typing } from '../input.js';
import { chassis, car, state, setTune } from '../car/localCar.js';
import { setCarParts } from '../car/parts.js';
import { applyCarModel, preloadCarModels, setSkin } from '../car/carModel.js';
import { placeAt, updatePlaces } from '../world/places.js';
import { coinSound } from '../audio.js';
import { on } from '../net/client.js';
import { api, errText } from '../auth/api.js';
import {
  SLOTS, SLOT_BY_ID, ITEM_BY_ID, itemsOf, createSave, sanitizeSave, buy, equip, owns,
  computeStats, estimateTopKmh, coinRate, isUnlocked,
} from '../../../shared/shop.js';
import { ownsCar, CAR_BY_ID } from '../../../shared/cars.js';

/* ====================== data pemain ====================== */
// Koin, mobil, dan part disimpan & diatur oleh SERVER (akun). `save` di sini hanya salinan terakhir dari server;
// setiap perubahan lewat API dan jawabannya menggantikan salinan ini (setServerSave).
const KEY = 'kd-save-v1';   // data lama sebelum ada akun: hanya DIBACA untuk impor sekali (auth/account.js)
export function readLegacySave() {
  try { const raw = JSON.parse(localStorage.getItem(KEY)); return raw && typeof raw === 'object' ? raw : null; } catch { return null; }
}
let save = createSave();
const subs = [];
export const onSave = (fn) => subs.push(fn);

/* ====================== loadout -> mobil ====================== */
let preview = null;   // { slot, id }: pratinjau part di toko (belum dibeli/dipasang)
const loadout = () => (preview ? { ...save.equipped, [preview.slot]: preview.id } : save.equipped);
function apply() {
  applyCarModel(car, save.car).then((changed) => { if (changed) setCarParts(car, loadout()); });   // model baru: pasang ulang part di badan baru
  const l = loadout(); setCarParts(car, l); setTune(computeStats(l, save.car));
  setSkin(car, save.skin);
}
preloadCarModels();
apply();

export function setServerSave(raw) {
  save = sanitizeSave(raw); preview = null; apply();
  if (typeof coinsChanged === 'function') coinsChanged(false);
  if (game.menu) renderAll();
  subs.forEach((fn) => fn(save));
}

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
    html += CAR_BY_ID[save.car]?.cleanParts
      ? `<p class="hint"><b>${CAR_BY_ID[save.car].name}</b>: part hanya menambah performa (tenaga, kecepatan, suara). Tampilan mobil dan efek visual knalpot/aksesoris <b>tetap bersih</b>, jadi bentuk aslinya tidak berubah. Part dipasang di <b>Bengkel</b>.</p>`
      : `<p class="hint">Klik part untuk melihatnya di mobilmu. Part yang dibeli dipasang di <b>Bengkel</b> (gedung oranye di seberang jalan).</p>`;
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
  renderAll();
}
function close() {
  game.menu = null; preview = null; apply(); ui.hidden = true;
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
let busy = false;   // satu permintaan toko pada satu waktu (cegah klik ganda)
async function shopCall(path, body, okText) {
  if (busy) return;
  busy = true;
  const r = await api('POST', path, body);
  busy = false;
  if (r.ok) { preview = null; setServerSave(r.data.save); if (okText) toast(okText); coinSound(); }
  else {
    if (r.data.save) setServerSave(r.data.save);   // salinan terbaru dari server (mis. koin sudah berubah)
    const e = r.data.error;
    toast(e === 'poor' ? `Koin kurang ${fmt(r.data.need || 0)}` : errText(r));
  }
  renderAll();
}
listEl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (btn) {
    const act = btn.dataset.act, id = btn.dataset.id;
    if (act === 'unlock') { submitUnlock(id, btn.closest('.unlock-row').querySelector('input').value); return; }   // jangan render ulang: kolom kode jangan hilang
    if (act === 'buy') shopCall('/shop/buy', { id }, `Dibeli: ${ITEM_BY_ID[id].name}. Pasang di Bengkel!`);
    else if (act === 'equip') shopCall('/shop/equip', { slot: tab, id }, `Terpasang: ${ITEM_BY_ID[id].name}`);
    else if (act === 'unequip') shopCall('/shop/equip', { slot: tab, id: null });
    return;
  }
  if (e.target.closest('.unlock-row')) return;   // mengetik/mengklik kolom kode tidak memicu pratinjau (yang merender ulang kartu)
  const card = e.target.closest('.item[data-id]');   // pratinjau di toko
  if (card && mode() === 'shop') { preview = { slot: tab, id: card.dataset.id }; apply(); renderList(); renderStats(); }
});

/* ====================== kode akses part ====================== */
// Part bergerbang (Knalpot Tank) butuh kode. Kode diverifikasi SERVER (daftar kode hanya ada di konfigurasi VPS, bukan di repo/bundle);
// server menjawab id part yang dibuka. Setelah terbuka, part dibeli dengan koin seperti biasa.
let ulBusy = false;
function ulSay(id, text, ok) { const el = listEl.querySelector(`.unlock-msg[data-msg="${id}"]`); if (el) { el.textContent = text; el.className = `unlock-msg ${ok ? 'ok' : 'bad'}`; } }
async function submitUnlock(id, code) {
  code = String(code).trim();
  if (!code) return ulSay(id, 'Masukkan kode dulu.', false);
  if (ulBusy) return;
  ulBusy = true; ulSay(id, 'Memeriksa kode…', true);
  const r = await api('POST', '/shop/unlock', { code });
  ulBusy = false;
  if (!r.ok) return ulSay(id, r.data.error === 'invalid_code' ? 'Kode salah.' : errText(r), false);
  coinSound(); toast(`🔓 Terbuka: ${ITEM_BY_ID[r.data.item].name}. Sekarang bisa dibeli!`);
  setServerSave(r.data.save);
  if (game.menu === 'shop') renderAll();
}
listEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches && e.target.matches('input[data-unlock]')) { e.preventDefault(); submitUnlock(e.target.dataset.unlock, e.target.value); }
});

// koin masuk dari server (ngebut / hadiah balapan): saldo baru dari database
on('coins', (m) => { save.coins = m.coins; coinsChanged(true); if (m.delta > 0) coinSound(); subs.forEach((fn) => fn(save)); });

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
  const kmh = state.speed * 3.6;   // koin dihitung & disimpan server; di sini hanya petunjuk laju di HUD
  const rate = coinRate(kmh);
  if (rate !== hintRate) {
    hintRate = rate; coinHint.textContent = rate ? `${rate >= 3 ? '🔥🔥' : '🔥'} +${rate} koin/detik` : '';
    coinBox.classList.toggle('hot', rate > 0); coinBox.classList.toggle('hot3', rate >= 3);
  }
  nearPlace = game.raceActive ? null : placeAt(chassis.position.x, chassis.position.z);   // saat balapan toko tidak bisa dimasuki
  if (!nearPlace) setPrompt('');
  else if (kmh < MAX_ENTER_KMH) setPrompt(`Tekan <b>E</b> untuk masuk <b>${nearPlace.name}</b>`);
  else setPrompt(`Pelankan mobil (&lt; ${MAX_ENTER_KMH} km/h) untuk masuk <b>${nearPlace.name}</b>`);
}

/* ====================== garasi (dipakai lobi) ====================== */
// show = pratinjau visual saja; buy/select mengubah simpanan. Stat mobil mengalir lewat computeStats(loadout, save.car).
export const garage = {
  get carId() { return save.car; },
  get coins() { return save.coins; },
  get equipped() { return save.equipped; },
  owns: (id) => ownsCar(save, id),
  get skins() { return save.skins; },
  get skin() { return save.skin; },
  async setSkin(id) {   // pakai / lepas skin (null)
    const r = await api('POST', '/skin', { skin: id });
    if (r.data.save) setServerSave(r.data.save);
    return r.ok ? { ok: true } : { ok: false, text: errText(r) };
  },
  show(id) { return applyCarModel(car, id).then((changed) => { if (changed) setCarParts(car, loadout()); }); },
  // async: hasil server { ok, reason?, need? } + salinan data terbaru
  async buy(id) {
    const r = await api('POST', '/cars/buy', { id });
    if (r.data.save) setServerSave(r.data.save);
    if (r.ok) coinSound();
    return r.ok ? { ok: true } : { ok: false, reason: r.data.error || 'failed', need: r.data.need, text: errText(r) };
  },
  async select(id) {
    const r = await api('POST', '/cars/select', { id });
    if (r.data.save) setServerSave(r.data.save);
    return r.ok ? { ok: true } : { ok: false, reason: r.data.error || 'failed', text: errText(r) };
  },
};

export const shop = { get save() { return save; }, open, close, tick: updateShop };

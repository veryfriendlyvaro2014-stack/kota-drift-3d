import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { keys, typing } from '../input.js';
import { chassis, car, state, setTune } from '../car/localCar.js';
import { setCarParts } from '../car/parts.js';
import { placeAt, updatePlaces } from '../world/places.js';
import { coinSound } from '../audio.js';
import { on, net, sendJson } from '../net/client.js';
import {
  SLOTS, SLOT_BY_ID, ITEM_BY_ID, itemsOf, createSave, sanitizeSave, buy, equip, owns,
  createEarner, earn, computeStats, estimateTopKmh, coinRate, START_COINS, applyRedeem,
} from '../../../shared/shop.js';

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
function apply() { const l = loadout(); setCarParts(car, l); setTune(computeStats(l)); }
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
const FLAME = ['Tanpa api', 'Letupan api', 'Api nitro', 'Api penuh'], TONE = ['Standar', 'Sport', 'Racing', 'Garang'];
const pct = (v) => `${v >= 1 ? '+' : ''}${Math.round((v - 1) * 100)}%`;
function chips(it) {
  const f = it.fx || {}, c = [];
  if (f.power) c.push(`Tenaga ${pct(f.power)}`);
  if (f.accel) c.push(`Akselerasi ${pct(f.accel)}`);
  if (f.drag) c.push(`Top speed ${pct(1 / f.drag)}`);
  if (f.down) c.push(`Downforce +${Math.round(f.down * 100)}%`);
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
      const have = owns(save, it.id), poor = save.coins < it.price, sel = preview && preview.id === it.id;
      html += `<div class="item ${have ? 'owned' : ''} ${sel ? 'sel' : ''}" data-id="${it.id}"><div><b>${it.name}</b><p>${it.desc}</p><div class="chips">${chips(it)}</div></div>` +
        (have ? `<button disabled title="Pasang di Bengkel">Dimiliki ✓</button>` : `<button data-act="buy" data-id="${it.id}" ${poor ? 'disabled' : ''} title="${poor ? `Kurang ${fmt(it.price - save.coins)} koin` : ''}">Beli 🪙 ${fmt(it.price)}</button>`) + '</div>';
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
  const a = computeStats(save.equipped), b = computeStats(loadout());
  const top = (s) => estimateTopKmh(s);
  const chg = (x, y, f) => (x === y ? f(y) : `${f(x)} → ${f(y)}`);
  statsEl.innerHTML =
    statRow('Tenaga', a.power, b.power, chg(a.power, b.power, (v) => `${Math.round(v * 100)}%`), 2) +
    statRow('Akselerasi', a.accel, b.accel, chg(a.accel, b.accel, (v) => `${Math.round(v * 100)}%`), 1.3) +
    statRow('Top speed', top(a), top(b), chg(top(a), top(b), (v) => `${v} km/h`), 420) +
    statRow('Downforce', a.down, b.down, chg(a.down, b.down, (v) => `${Math.round(v * 100)}%`), 2) +
    statRow('Api', a.flame, b.flame, chg(a.flame, b.flame, (v) => FLAME[v]), 3) +
    statRow('Suara', a.tone, b.tone, chg(a.tone, b.tone, (v) => TONE[v]), 3);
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
    if (act === 'buy') {
      const r = buy(save, id);
      if (r.ok) { toast(`Dibeli: ${ITEM_BY_ID[id].name}. Pasang di Bengkel!`); preview = null; apply(); dirty = true; persist(); coinSound(); }
      else toast(r.reason === 'poor' ? `Koin kurang ${fmt(r.need)}` : 'Tidak bisa dibeli');
    } else if (act === 'equip') {
      if (equip(save, tab, id).ok) { apply(); persist(); toast(`Terpasang: ${ITEM_BY_ID[id].name}`); }
    } else if (act === 'unequip') {
      if (equip(save, tab, null).ok) { apply(); persist(); }
    }
    renderAll(); return;
  }
  const card = e.target.closest('.item[data-id]');   // pratinjau di toko
  if (card && mode() === 'shop') { preview = { slot: tab, id: card.dataset.id }; apply(); renderList(); renderStats(); }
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

/* ====================== kode redeem ====================== */
// Kode diverifikasi SERVER (daftar kode hanya ada di konfigurasi VPS, bukan di repo/bundle); hasilnya { coins, id }.
// Client mencegah kode yang sama dipakai dua kali pada simpanan ini (id disimpan di save.redeemed).
const rdViews = [['redeemCode', 'redeemBtn', 'redeemMsg'], ['redeemCode2', 'redeemBtn2', 'redeemMsg2']].map(([i, b, m]) => ({ input: $(i), btn: $(b), msg: $(m) }));
let rdPending = null, rdTimer = 0;
function rdSay(text, ok) { for (const v of rdViews) { v.msg.textContent = text; v.msg.className = `rd-msg ${ok ? 'ok' : 'bad'}`; } }
function rdBusy(on_) { for (const v of rdViews) v.btn.disabled = on_; }
function submitRedeem(code) {
  code = code.trim();
  if (!code) return rdSay('Masukkan kode dulu.', false);
  if (net.status !== 'online') return rdSay('Server tidak terjangkau. Kode hanya bisa ditukar saat online.', false);
  if (rdPending) return;
  rdPending = true; rdBusy(true); rdSay('Memeriksa kode…', true);
  sendJson({ t: 'redeem', code });
  rdTimer = setTimeout(() => { if (rdPending) { rdPending = false; rdBusy(false); rdSay('Tidak ada jawaban dari server, coba lagi.', false); } }, 6000);
}
for (const v of rdViews) {
  v.btn.addEventListener('click', () => submitRedeem(v.input.value));
  v.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitRedeem(v.input.value); } });
}
on('redeem', (m) => {
  if (!rdPending) return;
  rdPending = false; clearTimeout(rdTimer); rdBusy(false);
  if (!m.ok) return rdSay(m.reason === 'slow' ? 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.' : 'Kode tidak valid.', false);
  const r = applyRedeem(save, m.id, m.coins);
  if (!r.ok) return rdSay(r.reason === 'used' ? 'Kode ini sudah kamu pakai di perangkat ini.' : 'Kode tidak valid.', false);
  dirty = true; persist(); coinsChanged(true); coinSound();
  for (const v of rdViews) v.input.value = '';
  rdSay(`🎉 Berhasil! +${fmt(m.coins)} koin`, true);
  toast(`🎟️ Kode redeem berhasil: +${fmt(m.coins)} koin`);
  if (game.menu) renderAll();
});

// hadiah dari luar toko (mis. balapan): tambah koin, simpan, dan beri umpan balik
export function awardCoins(n) {
  if (!(n > 0)) return;
  save.coins += Math.floor(n); dirty = true; coinsChanged(true); coinSound(); persist();
}

export const shop = { get save() { return save; }, open, close, tick: updateShop };

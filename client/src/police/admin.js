// Kotak kode admin tersembunyi: hanya muncul bila Ctrl+Shift ditekan DI DALAM garasi Pos Polisi oleh pemain yang sudah menyelesaikan misi.
// Kodenya diperiksa SERVER (nilai hanya ada di konfigurasi VPS); server juga memeriksa syarat yang sama, jadi memunculkan kotak lewat konsol tidak berguna.
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { on, sendJson } from '../net/client.js';
import { chassis } from '../car/localCar.js';
import { garage, setServerSave } from '../shop/shop.js';
import { say, roster } from '../net/multiplayer.js';
import { net } from '../net/client.js';
import { inGarage } from '../../../shared/bridge.js';

const box = $('adminBox'), input = $('adminCode'), msg = $('adminMsg');
let open = false;
function show(on) {
  open = on; box.hidden = !on; msg.textContent = '';
  if (on) { for (const k in window.__g?.keys || {}) window.__g.keys[k] = false; input.value = ''; setTimeout(() => input.focus(), 30); } else input.blur();
}
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && open) { show(false); return; }
  // kombinasi murni Ctrl+Shift (tanpa tombol lain)
  if ((e.key === 'Control' || e.key === 'Shift') && e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey) {
    if (open) return show(false);
    if (game.started && !game.cine && !game.menu && garage.skins.includes('police') && inGarage(chassis.position.x, chassis.position.z)) show(true);
  }
});
$('adminForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = input.value.trim(); if (!code) return;
  msg.textContent = 'Memeriksa…'; sendJson({ t: 'admin', code }); input.value = '';
});
on('admin', (m) => {
  if (m.e) return;   // pesan panel hadiah ditangani di bawah
  if (m.ok) { if (m.save) setServerSave(m.save); say('✅ Peralatan admin aktif'); show(false); }
  else msg.textContent = m.reason === 'slow' ? 'Terlalu banyak percobaan. Coba lagi nanti.' : 'Kode salah.';
});

/* ---------------- panel hadiah admin: Ctrl + CapsLock di mana saja ---------------- */
// Masuk dengan kode admin (diperiksa SERVER, sesi 15 menit), lalu kirim koin ke pemain online dengan jumlah bebas.
const panel = $('adminPanel'), loginForm = $('adminLogin'), giftBox = $('adminGift'), pmsg = $('adminPanelMsg'), pass = $('adminPass'), sel = $('giftTo'), amt = $('giftAmt');
let pOpen = false, sessionUntil = 0;
const down = new Set();
const sessionOk = () => performance.now() < sessionUntil;
function fillPlayers() {
  const keep = sel.value;
  sel.replaceChildren(...[...roster.values()].sort((a, b) => (b.me - a.me) || a.id - b.id).map((r) => { const o = document.createElement('option'); o.value = String(r.id); o.textContent = r.me ? `${r.name} (kamu)` : r.name; return o; }));
  if (keep && [...sel.options].some((o) => o.value === keep)) sel.value = keep;
}
function showPanel(on) {
  pOpen = on; panel.hidden = !on; pmsg.textContent = '';
  if (!on) { pass.blur(); amt.blur(); return; }
  for (const k in window.__g?.keys || {}) window.__g.keys[k] = false;
  const ok = sessionOk(); loginForm.hidden = ok; giftBox.hidden = !ok;
  if (ok) { fillPlayers(); setTimeout(() => amt.focus(), 30); } else { pass.value = ''; setTimeout(() => pass.focus(), 30); }
}
addEventListener('keydown', (e) => {
  down.add(e.code);
  if (e.code === 'Escape' && pOpen) { showPanel(false); return; }
  const ctrl = e.ctrlKey || down.has('ControlLeft') || down.has('ControlRight');
  if ((e.code === 'CapsLock' && ctrl) || ((e.key === 'Control') && down.has('CapsLock'))) {
    if (pOpen) return showPanel(false);
    if (net.joined && !game.cine) showPanel(true);   // harus sedang di dalam server (server memeriksa lagi)
  }
}, true);
addEventListener('keyup', (e) => down.delete(e.code), true);
addEventListener('blur', () => down.clear());
setInterval(() => { if (pOpen && !giftBox.hidden) fillPlayers(); }, 3000);
loginForm.addEventListener('submit', (e) => { e.preventDefault(); const code = pass.value.trim(); if (!code) return; pmsg.textContent = 'Memeriksa…'; sendJson({ t: 'admin', e: 'login', code }); pass.value = ''; });
giftBox.addEventListener('submit', (e) => {
  e.preventDefault();
  const amount = Math.floor(Number(amt.value)), to = Number(sel.value);
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000_000) { pmsg.textContent = 'Jumlah harus 1 sampai 1.000.000.000.'; return; }
  if (!to) { pmsg.textContent = 'Pilih pemain.'; return; }
  pmsg.textContent = 'Mengirim…'; sendJson({ t: 'admin', e: 'gift', to, amount });
});
const GIFT_ERR = { expired: 'Sesi admin berakhir. Masukkan kode lagi.', amount: 'Jumlah tidak valid.', no_target: 'Pemain tidak ditemukan (sudah keluar atau tanpa akun).', failed: 'Gagal mengirim.' };
on('admin', (m) => {
  if (m.e === 'login') {
    if (m.ok) { sessionUntil = performance.now() + 14 * 60 * 1000; showPanel(true); }
    else pmsg.textContent = m.reason === 'slow' ? 'Terlalu banyak percobaan. Coba lagi nanti.' : 'Kode salah.';
  } else if (m.e === 'gift') {
    if (m.ok) { pmsg.textContent = `✅ ${m.amount.toLocaleString('id-ID')} koin terkirim ke ${m.name}.`; amt.value = ''; }
    else { pmsg.textContent = GIFT_ERR[m.reason] || 'Gagal.'; if (m.reason === 'expired') { sessionUntil = 0; showPanel(true); } }
  } else if (m.e === 'gifted') say(`🎁 Admin memberimu ${m.amount.toLocaleString('id-ID')} koin!`);
});

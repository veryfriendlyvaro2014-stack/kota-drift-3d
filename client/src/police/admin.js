// Kotak kode admin tersembunyi: hanya muncul bila Ctrl+Shift ditekan DI DALAM garasi Pos Polisi oleh pemain yang sudah menyelesaikan misi.
// Kodenya diperiksa SERVER (nilai hanya ada di konfigurasi VPS); server juga memeriksa syarat yang sama, jadi memunculkan kotak lewat konsol tidak berguna.
import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { on, sendJson } from '../net/client.js';
import { chassis } from '../car/localCar.js';
import { garage, setServerSave } from '../shop/shop.js';
import { say } from '../net/multiplayer.js';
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
  if (m.ok) { if (m.save) setServerSave(m.save); say('✅ Peralatan admin aktif'); show(false); }
  else msg.textContent = m.reason === 'slow' ? 'Terlalu banyak percobaan. Coba lagi nanti.' : 'Kode salah.';
});

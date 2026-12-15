// Ekonomi koin, katalog suku cadang, dan loadout mobil. Logika murni (tanpa DOM), dites di shop.test.js.
//
// Koin: tiap detik di atas 100 km/jam = 1 koin; di atas 200 km/jam = 3 koin per detik.
// Toko: beli part (masuk inventori). Bengkel: pasang / copot part dari inventori.

export const COIN_SPEED_KMH = 100;   // batas bawah: di atas ini mulai dapat koin
// tingkat dari yang tertinggi; laju = koin per detik. Tepat di batas tidak dihitung (harus di atasnya).
export const COIN_TIERS = [{ above: 200, rate: 3 }, { above: COIN_SPEED_KMH, rate: 1 }];
export const coinRate = (kmh) => { for (const t of COIN_TIERS) if (kmh > t.above) return t.rate; return 0; };
import { CAR_BY_ID, DEFAULT_CAR, sanitizeCars } from './cars.js';
import { sanitizeSkins, skinAllowed } from './skins.js';

export const SAVE_VERSION = 2;
export const START_COINS = 100;   // modal awal untuk semua pemain (pemain lama dapat sekali saat save naik ke v2)

// slot mobil; stock = id part bawaan (gratis, selalu dimiliki). null = boleh kosong.
export const SLOTS = [
  { id: 'exhaust', name: 'Knalpot', stock: 'ex-stock' },
  { id: 'engine', name: 'Mesin', stock: 'en-stock' },
  { id: 'gearbox', name: 'Gearbox', stock: 'gb-stock' },
  { id: 'front', name: 'Bumper depan', stock: null },
  { id: 'rear', name: 'Bumper belakang', stock: null },
  { id: 'spoiler', name: 'Spoiler', stock: null },
  { id: 'skirts', name: 'Side skirt', stock: null },
  { id: 'hood', name: 'Kap mesin', stock: null },
];

// fx: power = pengali tenaga mesin, accel = pengali akselerasi (terasa di kecepatan rendah),
//     drag = pengali hambatan udara (lebih kecil = top speed lebih tinggi), down = tambahan downforce,
//     thrust = dorongan langsung (Newton) ke depan saat gas, tidak lewat ban (knalpot roket),
//     flame = 0..4 (0 tanpa api, 1 letupan saat lepas gas, 2 + semburan nitro, 3 + api saat ngebut, 4 api roket), tone = 0..4 suara knalpot
//     gated = true: membeli butuh kode akses dari server (lihat server/src/unlock.js) selain harganya
export const ITEMS = [
  // ---- knalpot ----
  { id: 'ex-stock', slot: 'exhaust', name: 'Knalpot Standar', price: 0, desc: 'Bawaan pabrik.', fx: {} },
  { id: 'ex-sport', slot: 'exhaust', name: 'Knalpot Sport', price: 60, desc: 'Ujung lebih besar, suara lebih garang.', fx: { power: 1.03, tone: 1 } },
  { id: 'ex-dual', slot: 'exhaust', name: 'Dual Chrome', price: 120, desc: 'Empat ujung krom di belakang.', fx: { power: 1.04, tone: 1 } },
  { id: 'ex-racing', slot: 'exhaust', name: 'Knalpot Racing', price: 180, desc: 'Letupan api saat lepas gas.', fx: { power: 1.07, tone: 2, flame: 1 } },
  { id: 'ex-titan', slot: 'exhaust', name: 'Titanium Flame', price: 450, desc: 'Semburan api saat nitro + letupan besar.', fx: { power: 1.12, tone: 3, flame: 2 } },
  { id: 'ex-hyper', slot: 'exhaust', name: 'Hyper Blaster', price: 900, desc: 'Api biru-oranye terus menyala saat ngebut.', fx: { power: 1.18, tone: 3, flame: 3 } },
  // Dorongan 33 kN + hambatan udara 0,5x: kecepatan akhir ~1000 km/jam (estimateTopKmh). Butuh kode akses.
  { id: 'ex-tank', slot: 'exhaust', name: 'Knalpot Tank', price: 90000, gated: true, desc: 'Knalpot raksasa bertenaga roket: sanggup ~1000 km/jam. Butuh kode akses.', fx: { power: 1.3, thrust: 33000, drag: 0.5, tone: 4, flame: 4 } },
  // ---- mesin ----
  { id: 'en-stock', slot: 'engine', name: 'Mesin Standar', price: 0, desc: 'Bawaan pabrik.', fx: {} },
  { id: 'en-1', slot: 'engine', name: 'Stage 1 Turbo', price: 150, desc: 'Turbo kecil, tenaga naik.', fx: { power: 1.12 } },
  { id: 'en-2', slot: 'engine', name: 'Stage 2 Big Turbo', price: 400, desc: 'Turbo besar + intercooler.', fx: { power: 1.26 } },
  { id: 'en-3', slot: 'engine', name: 'Stage 3 V8 Racing', price: 950, desc: 'Mesin balap penuh.', fx: { power: 1.45 } },
  // ---- gearbox ----
  { id: 'gb-stock', slot: 'gearbox', name: 'Gearbox Standar', price: 0, desc: 'Bawaan pabrik.', fx: {} },
  { id: 'gb-1', slot: 'gearbox', name: 'Close Ratio', price: 120, desc: 'Rasio rapat: akselerasi lebih galak.', fx: { accel: 1.12 } },
  { id: 'gb-2', slot: 'gearbox', name: 'Racing 6-Speed', price: 320, desc: 'Gigi panjang: top speed lebih tinggi.', fx: { accel: 1.08, drag: 0.9 } },
  { id: 'gb-3', slot: 'gearbox', name: 'Sequential Pro', price: 700, desc: 'Perpindahan kilat, akselerasi & top speed.', fx: { accel: 1.18, drag: 0.84 } },
  // ---- bumper depan ----
  { id: 'fr-sport', slot: 'front', name: 'Bumper Sport', price: 90, desc: 'Bumper agresif dengan intake besar.', fx: { down: 0.08 } },
  { id: 'fr-split', slot: 'front', name: 'Splitter Racing', price: 220, desc: 'Splitter lebar + endplate.', fx: { down: 0.18 } },
  { id: 'fr-carbon', slot: 'front', name: 'Bumper Karbon', price: 380, desc: 'Karbon ringan dengan canard.', fx: { down: 0.28, drag: 0.98 } },
  // ---- bumper belakang ----
  { id: 'rr-sport', slot: 'rear', name: 'Bumper Belakang Sport', price: 90, desc: 'Bumper belakang sporty.', fx: { down: 0.06 } },
  { id: 'rr-diff', slot: 'rear', name: 'Diffuser Racing', price: 240, desc: 'Diffuser bersirip, cengkeraman naik.', fx: { down: 0.2 } },
  // ---- spoiler ----
  { id: 'sp-lip', slot: 'spoiler', name: 'Lip Spoiler', price: 70, desc: 'Lip tipis di bagasi.', fx: { down: 0.1 } },
  { id: 'sp-gt', slot: 'spoiler', name: 'GT Wing', price: 200, desc: 'Sayap GT dengan dua penyangga.', fx: { down: 0.25, drag: 1.02 } },
  { id: 'sp-ultra', slot: 'spoiler', name: 'Sayap Karbon Tinggi', price: 420, desc: 'Sayap besar dengan endplate.', fx: { down: 0.4, drag: 1.04 } },
  // ---- side skirt ----
  { id: 'sk-sport', slot: 'skirts', name: 'Side Skirt Sport', price: 80, desc: 'Rok samping.', fx: { down: 0.06 } },
  { id: 'sk-carbon', slot: 'skirts', name: 'Side Skirt Karbon', price: 180, desc: 'Rok karbon dengan sirip.', fx: { down: 0.12 } },
  // ---- kap mesin ----
  { id: 'hd-scoop', slot: 'hood', name: 'Hood Scoop', price: 110, desc: 'Intake udara di kap.', fx: { power: 1.02 } },
  { id: 'hd-vent', slot: 'hood', name: 'Hood Vent Karbon', price: 240, desc: 'Kap karbon berventilasi.', fx: { power: 1.03 } },
];

export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
export const SLOT_BY_ID = Object.fromEntries(SLOTS.map((s) => [s.id, s]));
export const itemsOf = (slot) => ITEMS.filter((i) => i.slot === slot);
const STOCK_IDS = SLOTS.filter((s) => s.stock).map((s) => s.stock);

/* ---------------- simpanan pemain ---------------- */
export function createSave() {
  const equipped = {};
  for (const s of SLOTS) equipped[s.id] = s.stock;
  return { v: SAVE_VERSION, coins: START_COINS, total: 0, owned: [...STOCK_IDS], equipped, unlocked: [], cars: [DEFAULT_CAR], car: DEFAULT_CAR, skins: [], skin: null };
}

// bersihkan data dari localStorage: id tak dikenal dibuang, angka diperbaiki, part bawaan selalu dimiliki
export function sanitizeSave(raw) {
  const out = createSave();
  if (!raw || typeof raw !== 'object') return out;
  const num = (n) => (Number.isFinite(n) && n >= 0 ? Math.floor(Math.min(n, 1e9)) : 0);
  out.coins = num(raw.coins); out.total = num(raw.total);   // total = koin dari ngebut (bonus tidak dihitung)
  if (!(raw.v >= 2)) out.coins = Math.min(out.coins + START_COINS, 1e9);   // migrasi: bonus modal awal sekali untuk pemain lama
  const owned = new Set(STOCK_IDS);
  if (Array.isArray(raw.owned)) for (const id of raw.owned) if (typeof id === 'string' && ITEM_BY_ID[id]) owned.add(id);
  out.owned = [...owned];
  // part bergerbang yang sudah dibuka dengan kode (id katalog); id lain dibuang
  if (Array.isArray(raw.unlocked)) out.unlocked = [...new Set(raw.unlocked.filter((id) => typeof id === 'string' && ITEM_BY_ID[id] && ITEM_BY_ID[id].gated))];
  Object.assign(out, sanitizeSkins(raw));   // skin (mis. Skin Polisi dari misi)
  Object.assign(out, sanitizeCars(raw));   // mobil yang dimiliki & dipakai (tanpa naik versi: save lama otomatis dapat mobil awal)
  if (!skinAllowed(out.car)) out.skin = null;   // mobil tanpa skin (Ferrari F40)
  if (raw.equipped && typeof raw.equipped === 'object') {
    for (const s of SLOTS) {
      const id = raw.equipped[s.id];
      if (id === null && s.stock === null) out.equipped[s.id] = null;
      else if (typeof id === 'string' && ITEM_BY_ID[id] && ITEM_BY_ID[id].slot === s.id && owned.has(id)) out.equipped[s.id] = id;
    }
  }
  return out;
}

export const owns = (save, id) => save.owned.includes(id);

/* ---------------- part bergerbang (butuh kode akses) ---------------- */
// Server memverifikasi kode lalu memberi tahu id part yang dibuka. Beli tetap butuh koin cukup.
export const isGated = (id) => !!(ITEM_BY_ID[id] && ITEM_BY_ID[id].gated);
export const isUnlocked = (save, id) => !isGated(id) || save.unlocked.includes(id);
export function unlock(save, id) {
  if (!isGated(id)) return { ok: false, reason: 'not-gated' };
  if (!save.unlocked.includes(id)) save.unlocked.push(id);
  return { ok: true };
}

export function buy(save, id) {
  const it = ITEM_BY_ID[id];
  if (!it) return { ok: false, reason: 'unknown' };
  if (owns(save, id)) return { ok: false, reason: 'owned' };
  if (!isUnlocked(save, id)) return { ok: false, reason: 'locked' };   // part bergerbang: kode dulu, baru bisa dibeli
  if (save.coins < it.price) return { ok: false, reason: 'poor', need: it.price - save.coins };
  save.coins -= it.price; save.owned.push(id);
  return { ok: true };
}

// pasang part dari inventori; id = null mencopot (hanya slot tanpa part bawaan)
export function equip(save, slotId, id) {
  const slot = SLOT_BY_ID[slotId];
  if (!slot) return { ok: false, reason: 'slot' };
  if (id === null) {
    if (slot.stock !== null) return { ok: false, reason: 'required' };
    save.equipped[slotId] = null; return { ok: true };
  }
  const it = ITEM_BY_ID[id];
  if (!it || it.slot !== slotId) return { ok: false, reason: 'mismatch' };
  if (!owns(save, id)) return { ok: false, reason: 'notowned' };
  save.equipped[slotId] = id; return { ok: true };
}

/* ---------------- koin dari ngebut ---------------- */
// Mengakumulasi (detik x laju koin) menurut kecepatan. Mengembalikan jumlah koin baru pada tick ini.
export const createEarner = () => ({ acc: 0 });
export function earn(earner, save, dt, speedKmh) {
  const rate = coinRate(speedKmh);
  if (!(dt > 0) || rate === 0) return 0;
  earner.acc += Math.min(dt, 0.25) * rate;
  const n = Math.floor(earner.acc + 1e-9);   // toleransi pembulatan desimal (mis. 60 x 1/60 detik)
  if (n > 0) { earner.acc -= n; save.coins += n; save.total += n; }
  return n;
}

/* ---------------- performa dari loadout ---------------- */
// Downforce part jatuh ke sumbu tempatnya terpasang: bumper depan & kap -> depan; bumper belakang & spoiler -> belakang; skirt -> rata.
// Hasilnya keseimbangan mobil: depan lebih berat = belokan tajam tapi buritan ringan; belakang lebih berat = stabil tapi understeer.
const DOWN_AXLE = { front: 'F', hood: 'F', rear: 'R', spoiler: 'R' };
function addDown(s, slotId, d) {
  const a = DOWN_AXLE[slotId];
  if (a === 'F') s.downF += d; else if (a === 'R') s.downR += d; else { s.downF += d / 2; s.downR += d / 2; }
}
export function computeStats(loadout, carId = DEFAULT_CAR) {
  const def = CAR_BY_ID[carId] || CAR_BY_ID[DEFAULT_CAR], cs = def.stats;   // bawaan mobil: dikalikan dengan efek part
  const s = { power: cs.power, accel: 1, drag: 1, down: 1 + cs.down, thrust: 0, flame: 0, tone: 0, grip: cs.grip, steer: cs.steer, downF: 0.5 + cs.down / 2, downR: 0.5 + cs.down / 2 };
  for (const slot of SLOTS) {
    const it = ITEM_BY_ID[loadout[slot.id]];
    if (!it) continue;
    const f = it.fx || {};
    s.power *= f.power ?? 1; s.accel *= f.accel ?? 1; s.drag *= f.drag ?? 1; s.down += f.down ?? 0; addDown(s, slot.id, f.down ?? 0); s.thrust += f.thrust ?? 0;
    s.flame = Math.max(s.flame, f.flame ?? 0); s.tone = Math.max(s.tone, f.tone ?? 0);
  }
  if (def.cleanParts) s.flame = 0;   // mobil bertampilan bersih: efek visual knalpot (api) tidak muncul; kecepatan/suara tetap mengikuti part
  return s;
}

// perkiraan top speed (km/h): gaya mesin = hambatan udara. TOP_CAL dikalibrasi dari simulasi mobil standar.
export const TOP_CAL = 0.95;
export const estimateTopKmh = (s) => Math.round(Math.sqrt((4400 * s.power + s.thrust) / (0.9 * s.drag)) * 3.6 * TOP_CAL);
// batas keras kecepatan simulasi (m/s) = 1080 km/jam: menjaga fisika stabil dan di bawah batas validasi server
export const SIM_MAX_SPEED = 300;
// batas gaya downforce (N). Downforce naik kuadrat terhadap kecepatan; di atas ~29 kN (kapasitas suspensi) sasis menghantam aspal dan
// kecepatan anjlok berulang. Simulasi (15.000 N tidak stabil; 6.000 dan 10.000 N stabil) -> 8.000 N. Mobil standar tidak terpengaruh.
export const DOWNFORCE_CAP = 8000;

// Gaya downforce (N) di tiap sumbu pada kecepatan tertentu (m/s): kuadrat terhadap kecepatan, dibatasi DOWNFORCE_CAP,
// dibagi menurut s.downF / s.downR. Mobil standar di 100 km/jam ~270 N (hampir tidak terasa), di 300 km/jam ~2.4 kN.
export function downforceAt(speed, s) {
  const total = Math.min(speed * speed * 0.35 * s.down, DOWNFORCE_CAP), share = s.downF / (s.downF + s.downR);
  return { front: total * share, rear: total * (1 - share), total };
}
// Cengkeraman tambahan dari downforce nyata di sumbu itu (berat mobil 600 kg ~ 5.900 N): 0 saat diam, naik dengan kecepatan.
export const GRIP_PER_WEIGHT = 0.6, CAR_WEIGHT_N = 5900;
export const gripFromDown = (force) => 1 + (GRIP_PER_WEIGHT * force) / CAR_WEIGHT_N;
// Downforce besar = hambatan induksi lebih besar (top speed turun sedikit): pengali pada hambatan udara
export const inducedDrag = (s) => 1 + Math.max(0, s.down - 1) * 0.04;

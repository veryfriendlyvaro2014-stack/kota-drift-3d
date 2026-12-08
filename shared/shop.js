// Ekonomi koin, katalog suku cadang, dan loadout mobil. Logika murni (tanpa DOM), dites di shop.test.js.
//
// Koin: tiap detik di atas 100 km/jam = 1 koin; di atas 200 km/jam = 3 koin per detik.
// Toko: beli part (masuk inventori). Bengkel: pasang / copot part dari inventori.

export const COIN_SPEED_KMH = 100;   // batas bawah: di atas ini mulai dapat koin
// tingkat dari yang tertinggi; laju = koin per detik. Tepat di batas tidak dihitung (harus di atasnya).
export const COIN_TIERS = [{ above: 200, rate: 3 }, { above: COIN_SPEED_KMH, rate: 1 }];
export const coinRate = (kmh) => { for (const t of COIN_TIERS) if (kmh > t.above) return t.rate; return 0; };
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
//     flame = 0..3 (0 tanpa api, 1 letupan saat lepas gas, 2 + semburan nitro, 3 + api saat ngebut), tone = 0..3 suara knalpot
export const ITEMS = [
  // ---- knalpot ----
  { id: 'ex-stock', slot: 'exhaust', name: 'Knalpot Standar', price: 0, desc: 'Bawaan pabrik.', fx: {} },
  { id: 'ex-sport', slot: 'exhaust', name: 'Knalpot Sport', price: 60, desc: 'Ujung lebih besar, suara lebih garang.', fx: { power: 1.03, tone: 1 } },
  { id: 'ex-dual', slot: 'exhaust', name: 'Dual Chrome', price: 120, desc: 'Empat ujung krom di belakang.', fx: { power: 1.04, tone: 1 } },
  { id: 'ex-racing', slot: 'exhaust', name: 'Knalpot Racing', price: 180, desc: 'Letupan api saat lepas gas.', fx: { power: 1.07, tone: 2, flame: 1 } },
  { id: 'ex-titan', slot: 'exhaust', name: 'Titanium Flame', price: 450, desc: 'Semburan api saat nitro + letupan besar.', fx: { power: 1.12, tone: 3, flame: 2 } },
  { id: 'ex-hyper', slot: 'exhaust', name: 'Hyper Blaster', price: 900, desc: 'Api biru-oranye terus menyala saat ngebut.', fx: { power: 1.18, tone: 3, flame: 3 } },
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
  return { v: SAVE_VERSION, coins: START_COINS, total: 0, owned: [...STOCK_IDS], equipped, redeemed: [] };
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
  // id kode redeem yang sudah dipakai (potongan hash dari server); sisanya dibuang
  if (Array.isArray(raw.redeemed)) out.redeemed = [...new Set(raw.redeemed.filter((id) => typeof id === 'string' && /^[0-9a-f]{12}$/.test(id)))].slice(0, 50);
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

/* ---------------- kode redeem ---------------- */
// Server memverifikasi kode lalu mengirim { coins, id }. Sisi sini mencegah kode yang sama dipakai dua kali pada simpanan yang sama.
export const hasRedeemed = (save, id) => save.redeemed.includes(id);
export function applyRedeem(save, id, coins) {
  if (typeof id !== 'string' || !/^[0-9a-f]{12}$/.test(id) || !Number.isFinite(coins) || coins <= 0) return { ok: false, reason: 'invalid' };
  if (hasRedeemed(save, id)) return { ok: false, reason: 'used' };
  save.coins = Math.min(save.coins + Math.floor(coins), 1e9); save.redeemed.push(id);
  if (save.redeemed.length > 50) save.redeemed.shift();
  return { ok: true };
}

export function buy(save, id) {
  const it = ITEM_BY_ID[id];
  if (!it) return { ok: false, reason: 'unknown' };
  if (owns(save, id)) return { ok: false, reason: 'owned' };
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
export function computeStats(loadout) {
  const s = { power: 1, accel: 1, drag: 1, down: 1, flame: 0, tone: 0 };
  for (const slot of SLOTS) {
    const it = ITEM_BY_ID[loadout[slot.id]];
    if (!it) continue;
    const f = it.fx || {};
    s.power *= f.power ?? 1; s.accel *= f.accel ?? 1; s.drag *= f.drag ?? 1; s.down += f.down ?? 0;
    s.flame = Math.max(s.flame, f.flame ?? 0); s.tone = Math.max(s.tone, f.tone ?? 0);
  }
  return s;
}

// perkiraan top speed (km/h): gaya mesin = hambatan udara. TOP_CAL dikalibrasi dari simulasi mobil standar.
export const TOP_CAL = 0.95;
export const estimateTopKmh = (s) => Math.round(Math.sqrt((4400 * s.power) / (0.9 * s.drag)) * 3.6 * TOP_CAL);

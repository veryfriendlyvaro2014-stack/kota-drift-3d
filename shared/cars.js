// Katalog mobil (logika murni, dites di cars.test.js). Mobil awal gratis; sisanya dibeli dengan koin di lobi.
// down   = tambahan downforce bawaan bentuk bodi (dibagi rata depan/belakang).
// power  = pengali tenaga mesin (kecepatan), grip = pengali cengkeraman ban, steer = pengali responsivitas kemudi (akurasi).
// Model 3D (file glb di client/public/models) dimuat client; id di sini juga dikirim ke server supaya pemain lain melihat model yang sama.

export const CARS = [
  { id: 'kota', name: 'Kota GT', price: 0, model: null, desc: 'Mobil awal. Seimbang, mudah dikendalikan.', stats: { power: 1, grip: 1, steer: 1, down: 0 } },
  { id: 'coupe', name: 'Sport Coupe', price: 1000, model: 'coupe', desc: 'Coupe ringan. Lebih kencang dan lebih lincah.', stats: { power: 1.1, grip: 1.08, steer: 1.08, down: 0.05 } },
  { id: 'muscle', name: 'Muscle R', price: 2000, model: 'muscle', desc: 'Muscle car bertenaga besar dengan cengkeraman kuat.', stats: { power: 1.22, grip: 1.16, steer: 1.14, down: 0.1 } },
  { id: 'gtr', name: 'Super GT', price: 3000, model: 'gtr', desc: 'Supercar. Paling kencang dan paling akurat.', stats: { power: 1.35, grip: 1.28, steer: 1.24, down: 0.2 } },
];
export const CAR_BY_ID = Object.fromEntries(CARS.map((c) => [c.id, c]));
export const DEFAULT_CAR = 'kota';
export const carIndex = (id) => Math.max(0, CARS.findIndex((c) => c.id === id));
export const carAt = (i) => CARS[Number.isInteger(i) && i >= 0 && i < CARS.length ? i : 0];

/* ---------- kepemilikan (dipakai shop.js: save.cars = id yang dimiliki, save.car = yang dipakai) ---------- */
export const ownsCar = (save, id) => save.cars.includes(id);

export function buyCar(save, id) {
  const c = CAR_BY_ID[id];
  if (!c) return { ok: false, reason: 'unknown' };
  if (ownsCar(save, id)) return { ok: false, reason: 'owned' };
  if (save.coins < c.price) return { ok: false, reason: 'poor', need: c.price - save.coins };
  save.coins -= c.price; save.cars.push(id);
  return { ok: true };
}

export function selectCar(save, id) {
  if (!CAR_BY_ID[id]) return { ok: false, reason: 'unknown' };
  if (!ownsCar(save, id)) return { ok: false, reason: 'notowned' };
  save.car = id;
  return { ok: true };
}

// bersihkan data dari localStorage: id tak dikenal dibuang, mobil awal selalu dimiliki, mobil terpilih harus dimiliki
export function sanitizeCars(raw) {
  const owned = new Set([DEFAULT_CAR]);
  if (Array.isArray(raw?.cars)) for (const id of raw.cars) if (typeof id === 'string' && CAR_BY_ID[id]) owned.add(id);
  const car = typeof raw?.car === 'string' && owned.has(raw.car) ? raw.car : DEFAULT_CAR;
  return { cars: [...owned], car };
}

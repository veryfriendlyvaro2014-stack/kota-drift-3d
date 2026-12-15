// Jembatan ke Pulau Polisi + aturan polisi (konstanta & graf jalan). Murni; dipakai client (dunia, kamera, UI) dan server (validasi posisi, polisi).
//
// Di luar tembok timur kota ada laut. Jembatan (model "Elevated Road") lurus sepanjang jalan z = BRIDGE.Z menuju pulau kecil
// tempat Pos Polisi berada. Pulau & jembatan hanya bisa dicapai lewat gerbang di tembok timur.
import { WALL, E, ROAD_CENTERS } from './map.js';
import { CITY_LIMIT } from './constants.js';

export const BRIDGE = {
  Z: 30,                       // sumbu jembatan = jalan z=30 (k=0)
  X0: WALL,                    // pangkal (tembok timur)
  TILE: 42.75,                 // panjang satu modul (3,42 satuan model x skala 12,5)
  TILES: 9,
  SCALE: 12.5,
  HALF_DECK: 11.5,             // setengah lebar yang bisa dilalui (jalan 17,5 m + trotoar)
  GATE_HALF: 12,               // setengah lebar celah gerbang di tembok
  SEA_Y: -10,                  // permukaan laut (dek jembatan di y = 0)
};
BRIDGE.X1 = BRIDGE.X0 + BRIDGE.TILE * BRIDGE.TILES;   // ujung jembatan = tepi barat pulau (≈ 766,75)

export const ISLAND = { X0: BRIDGE.X1, X1: BRIDGE.X1 + 220, Z0: BRIDGE.Z - 95, Z1: BRIDGE.Z + 125 };

// Pos Polisi di utara jalan pulau; pintu garasi menghadap selatan (ke jalan z = BRIDGE.Z)
export const STATION = {
  X: ISLAND.X0 + 120, Z: -2, W: 64, D: 36,   // pusat & ukuran badan gedung (menempati z -20 .. 16)
  BAY_W: 14,                                  // lebar pintu garasi
  BAY_Z: 16,                                  // dinding depan (sisi jalan)
  RELEASE: { x: ISLAND.X0 + 120, z: BRIDGE.Z + 18, yaw: 0 },   // tempat pemain dilepas setelah ditahan (menghadap barat, ke jembatan)
};

// Batas area yang sah untuk posisi mobil (server menolak di luar ini): kota + koridor jembatan + pulau
export function inBounds(x, z) {
  if (Math.abs(x) <= CITY_LIMIT && Math.abs(z) <= CITY_LIMIT) return true;
  if (x > CITY_LIMIT - 1 && x < ISLAND.X0 + 1 && Math.abs(z - BRIDGE.Z) <= BRIDGE.HALF_DECK + 3) return true;   // jembatan
  return x >= ISLAND.X0 - 1 && x <= ISLAND.X1 + 4 && z >= ISLAND.Z0 - 4 && z <= ISLAND.Z1 + 4;             // pulau
}
// Polisi HANYA beraksi di jembatan dan Pulau Polisi (kota aman). Zona dimulai sedikit sebelum gerbang.
export const ZONE_X0 = BRIDGE.X0 - 4;
export const inChaseZone = (x, z) => x >= ZONE_X0 && inBounds(x, z);
export const onIsland = (x, z) => x >= ISLAND.X0 && x <= ISLAND.X1 && z >= ISLAND.Z0 && z <= ISLAND.Z1;

/* ---------------- polisi ---------------- */
export const POLICE = {
  MAX: 4,                      // jumlah mobil polisi di seluruh dunia
  ID0: 250,                    // id snapshot 250..253 (id pemain dibatasi 1..199)
  CHASE_KMH: 100,              // di atas ini terus-menerus di jembatan/pulau = dikejar
  TRIGGER_S: 2.5,
  SPEED: 48,                   // m/s (173 km/jam) kecepatan maksimum polisi
  ARREST_DIST: 14, ARREST_S: 1.2,   // tertangkap: ada polisi sedekat ini selama sekian detik (kecepatan berapa pun)
  ESCAPE_DIST: 320, ESCAPE_S: 8, CALM_S: 25, CALM_DIST: 60,
  QUEST_SPEED: 24,             // m/s (86 km/jam): polisi saat tahap kabur misi dibuat lebih pelan agar misi lebih mudah
  SPAWN_MIN: 150, SPAWN_MAX: 280,   // polisi muncul di jembatan/pulau, sejauh ini dari pemain
  COOLDOWN_MS: 60000,          // setelah ditangkap / lolos: tidak dikejar lagi selama ini
  ARREST_MS: 17000,            // lama sinematik penangkapan sebelum dilepas
};

/* ---------------- misi "Kabur dari Pulau Polisi" ---------------- */
// Ditangkap (pertama kali / belum menyelesaikan misi): sinematik ke pos polisi -> DI DALAM garasi, pintu harus ditabrak DOOR_HITS kali
// dengan kecepatan >= DOOR_MIN_KMH -> sinematik keluar -> harus kabur ke kota sambil dikejar -> sampai kota = misi selesai
// (REWARD_COINS + Skin Polisi). Tertangkap lagi saat kabur: koin dipotong setengah + sinematik berbeda + dibawa balik ke kota.
export const QUEST = {
  DOOR_HITS: 5, DOOR_MIN_KMH: 7, REWARD_COINS: 1000, REWARD_SKIN: 'police',
  WIN_X: BRIDGE.X0 - 10,                                                  // melewati gerbang ke arah kota = lolos
  DOOR_Z: STATION.BAY_Z,                                                  // bidang pintu garasi
  JAIL: { x: STATION.X, z: -6, yaw: Math.PI / 2 },                       // di dalam garasi, menghadap pintu (selatan)
  EXIT: { x: STATION.X - 30, z: BRIDGE.Z + 4, yaw: 0 },                  // setelah pintu jebol, di jalan pulau menghadap jembatan
  CITY: { x: BRIDGE.X0 - 36, z: BRIDGE.Z, yaw: 0 },                      // dikembalikan ke kota (di dalam gerbang, menghadap barat)
  ESCORT_MS: 15000,                                                       // sinematik diantar kembali ke kota
  EXIT_MS: 6500,                                                          // sinematik keluar garasi
  COMPLETE_MS: 12000,                                                     // sinematik MISSION COMPLETE
};
// di dalam garasi Pos Polisi (ruang tertutup di belakang pintu)
export const inGarage = (x, z) => Math.abs(x - STATION.X) <= STATION.BAY_W / 2 + 0.5 && z >= STATION.Z - STATION.D / 2 && z <= QUEST.DOOR_Z + 0.5;
// dalam jangkauan pintu garasi (dari dalam): posisi tengah mobil
export const nearDoor = (x, z) => Math.abs(x - STATION.X) <= STATION.BAY_W / 2 + 1.5 && z >= QUEST.DOOR_Z - 8 && z <= QUEST.DOOR_Z + 1;

/* ---------------- graf jalan (persimpangan kota + simpul jembatan) ---------------- */
// Simpul = persimpangan (ROAD_CENTERS[i], ROAD_CENTERS[j]); jembatan: rantai simpul di z = BRIDGE.Z ke arah +x.
const C = ROAD_CENTERS, N = C.length;
export const NODES = [];
const key = (i, j) => i * N + j;
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) NODES.push({ i, j, x: C[i], z: C[j], adj: [] });
const link = (a, b) => { a.adj.push(b); b.adj.push(a); };
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  if (i + 1 < N) link(NODES[key(i, j)], NODES[key(i + 1, j)]);
  if (j + 1 < N) link(NODES[key(i, j)], NODES[key(i, j + 1)]);
}
// jembatan + jalan pulau: dari persimpangan paling timur di jalan z=30 (i = N-1, C[j] = BRIDGE.Z) sampai dekat tepi timur pulau
const EAST = NODES[key(N - 1, C.indexOf(BRIDGE.Z))];
{
  let prev = EAST;
  for (let x = Math.ceil((EAST.x + 40) / 40) * 40; x < BRIDGE.X1 - 5; x += 40) {
    const n = { i: -1, j: -1, x, z: BRIDGE.Z, adj: [] }; NODES.push(n); link(prev, n); prev = n;
  }
  const end = { i: -1, j: -1, x: BRIDGE.X1 - 6, z: BRIDGE.Z, adj: [] }; NODES.push(end); link(prev, end);
  prev = end;
  for (let x = ISLAND.X0 + 34; x <= ISLAND.X1 - 26; x += 40) { const n = { i: -1, j: -1, x, z: BRIDGE.Z, adj: [] }; NODES.push(n); link(prev, n); prev = n; }
}
export const ROAD_END_X = ISLAND.X1 - 20;   // ujung jalan pulau: batas gerak polisi
NODES.forEach((n, idx) => { n.id = idx; });

export function nearestNode(x, z) {
  let best = null, bd = Infinity;
  for (const n of NODES) { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n; } }
  return best;
}
// jalan terdekat dalam jarak `tol` (m) dari titik? (x di jalan sejajar sumbu z, atau z di jalan sejajar sumbu x)
export function onRoad(x, z, tol = 9) {
  if (Math.abs(x) <= E + 1 && Math.abs(z) <= E + 1) return C.some((c) => Math.abs(x - c) <= tol) || C.some((c) => Math.abs(z - c) <= tol);
  return x > E && x < ROAD_END_X && Math.abs(z - BRIDGE.Z) <= tol;
}

// rute terpendek (BFS) dari simpul a ke simpul b; mengembalikan daftar simpul termasuk a dan b
export function route(a, b) {
  if (a === b) return [a];
  const prev = new Map([[a, null]]), q = [a];
  for (let h = 0; h < q.length; h++) {
    const n = q[h];
    if (n === b) break;
    for (const m of n.adj) if (!prev.has(m)) { prev.set(m, n); q.push(m); }
  }
  if (!prev.has(b)) return null;
  const out = []; for (let n = b; n; n = prev.get(n)) out.push(n);
  return out.reverse();
}
export const GRAPH_E = E;

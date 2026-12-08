// Ukuran peta: satu sumber untuk client (kota), server (batas validasi posisi), dan balapan (lintasan).
// Kota berupa grid blok (2 x HALF_BLOCKS + 1) per sisi, dipisah jalan; tembok batas mengelilinginya.
//
// Ukuran awal: HALF_BLOCKS = 3 (7 x 7 blok, ±219 m). Kini HALF_BLOCKS = 5 (11 x 11 blok, ±339 m, luas ±2,4x).
export const HALF_BLOCKS = 5;
export const CORE_HALF = 3;             // blok inti 7x7 yang tata letaknya dipertahankan persis seperti peta lama
export const P = 60, RW = 18;           // periode blok (m) dan lebar jalan (m)
export const SLAB = 0.12;               // tinggi trotoar/blok

export const E = (HALF_BLOCKS + 0.5) * P + RW / 2;     // setengah lebar kota = tepi luar jalan lingkar
export const WALL = Math.round(E + 43);                // jarak tembok batas dari pusat
export const BLOCKS_PER_SIDE = HALF_BLOCKS * 2 + 1;

// pusat jalan sejajar sumbu: (k + 0,5) x P untuk k = -(HALF_BLOCKS + 1) .. HALF_BLOCKS, jadi ada 2 x HALF_BLOCKS + 2 jalan
export const ROAD_CENTERS = Array.from({ length: HALF_BLOCKS * 2 + 2 }, (_, i) => (i - HALF_BLOCKS - 1 + 0.5) * P);

// Konstanta yang dipakai bersama client & server. Naikkan PROTOCOL_VERSION setiap kali
// format pesan, layout kota, atau urutan props berubah supaya client lama ditolak.
import { WALL } from './map.js';

export const PROTOCOL_VERSION = 4;   // 4: laut + jembatan + Pulau Polisi, polisi (id 250-253), tembok timur bercelah. 3: login akun (tiket). 2: peta 11x11 blok

export const MAX_PLAYERS = 10;
export const TICK_HZ = 20;            // broadcast snapshot server
export const CAR_SEND_HZ = 20;        // client mengirim state mobil
export const PROP_SEND_HZ = 15;       // owner mengirim state props yang bangun
export const INTERP_DELAY_MS = 100;   // mobil/props remote ditampilkan sedikit di masa lalu
export const PING_INTERVAL_MS = 2000;
export const IDLE_KICK_MS = 10000;
export const PROP_STALE_MS = 500;     // owner dianggap hilang bila tidak update selama ini

export const CITY_LIMIT = WALL + 38;  // tembok di ±WALL (382 m), beri sedikit kelonggaran
export const MAX_SPEED = 330;         // m/s (1188 km/jam). Knalpot Tank ~1000 km/jam = 278 m/s; simulasi dibatasi 300 m/s (SIM_MAX_SPEED).
                                      // Protokol menyimpan kecepatan sebagai int16 cm/s (maks 327,67 m/s).
export const NAME_MAX = 16;

// 10 titik spawn di jalan z=±4 dari garis tengah z=30, menghadap -X (yaw 0)
export const SPAWNS = Array.from({ length: MAX_PLAYERS }, (_, i) => [45 + Math.floor(i / 2) * 10, i % 2 ? 34 : 26, 0]);

export const CAR_COLORS = [0xc4101a, 0x1f5fd1, 0xf2b705, 0x12a150, 0xf26b1d, 0x8e2bd9, 0xe8e8e8, 0x222428, 0x19b5c9, 0xe0368c];

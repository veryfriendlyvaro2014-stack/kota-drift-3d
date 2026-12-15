// Misi "Nenek & Kucing" (setelah misi polisi DAN misi perampok selesai): nenek di kota meminta tolong mencari kucingnya.
//  1. cari kucing yang tidur di tepi jalan kota; dekati PELAN-PELAN (< SLOW_KMH) supaya tidak ketahuan -> sinematik kucing bangun lalu kabur
//  2. cari lagi: kucing ada di depan Pos Polisi di Pulau Polisi -> sinematik nenek mengejar kucing + ucapan terima kasih
//  3. hadiah: mobil Ferrari F40 (tidak dijual; hanya dari misi ini)
// Konstanta & logika murni; dipakai server (Room) dan klien (NPC, kucing, sinematik, HUD).
import { STATION } from './bridge.js';

export const GRANNY = {
  NPC: { x: 62, z: 36.8, yaw: -Math.PI / 2 },   // nenek: di tepi jalan dekat titik awal (seberang polisi), menghadap jalan (-z)
  TALK_DIST: 5,
  CAT1: { x: -143.5, z: -120 },                  // kucing tidur di tepi jalan x = -150 (ujung barat laut kota)
  CAT2: { x: STATION.X - 12, z: STATION.BAY_Z + 4.5 },   // di depan gedung Pos Polisi, Pulau Polisi
  SLOW_KMH: 100,                                 // kecepatan maksimal saat mendekat: lebih cepat = kucing kaget dan kabur
  SPOT_DIST: 38,                                 // kucing mulai terlihat / petunjuk muncul
  WAKE_DIST: 7,                                  // cukup dekat (dan pelan) -> kucing bangun
  SPOOK_MS: 6000,                                // jeda antar peringatan "kucing kabur" bila terlalu cepat
  FIND_DIST: 9, FIND_MAX_KMH: 60,                // tahap 2: menemukan kucing di Pos Polisi
  WAKE_MS: 9500, FINAL_MS: 17000,                // lama sinematik (juga jendela kebal tangkap)
  REWARD_CAR: 'f40',
  STAGES: ['search', 'chase', 'done'],
};
export const grannyDist = (x, z, to) => Math.hypot(x - to.x, z - to.z);
export const nearGranny = (x, z, extra = 0) => grannyDist(x, z, GRANNY.NPC) <= GRANNY.TALK_DIST + extra;

// Konstanta & aturan balapan berkala. Dipakai server (jadwal, juara) dan client (arena, UI, hadiah).
//
// Tiap siklus 60 detik (diselaraskan ke menit jam server):
//   0-15 dtk   undangan: semua pemain mendapat notifikasi, boleh ikut
//   15 dtk     bila peserta >= MIN_RACERS: semua peserta di-teleport ke grid, hitung mundur 5 dtk
//   20 dtk     GO! balapan di jalan lurus (maks 30 dtk; setelah juara 1 finish, sisanya diberi waktu tambahan)
//   selesai    hasil + hadiah ditampilkan 8 dtk, lalu peserta dikembalikan ke posisi semula
export const RACE = {
  CYCLE_MS: 60000,
  INVITE_MS: 15000,
  COUNTDOWN_MS: 5000,
  MAX_RACE_MS: 30000,
  FINISH_GRACE_MS: 12000,      // waktu tambahan bagi yang lain setelah ada yang finish
  RESULT_MS: 8000,
  MIN_RACERS: 2,               // kurang dari ini: dibatalkan (cegah farming koin sendirian)
  TRACK_Z: -210,               // jalan lurus: jalan lingkar utara kota (z = -210), membentang x = -219..219 (panjang lomba ~375 m)
  START_X: 170,                // baris grid terdepan; baris berikutnya di belakangnya (x makin besar, tetap di atas aspal)
  FINISH_X: -205,              // garis finish: pusat mobil melewati x <= FINISH_X
  FINISH_HALF_WIDTH: 14,       // toleransi lebar lintasan (jalan selebar 18 m)
  GRID_ROW_GAP: 9,
  GRID_LANE: 3.2,
  REWARDS: [100, 50, 25],      // juara 1, 2, 3
  PARTICIPATION: 5,            // finish di luar tiga besar
};

// koin untuk peringkat (1-based); null/undefined = tidak finish = 0
export function rewardFor(rank) {
  if (!Number.isInteger(rank) || rank < 1) return 0;
  return RACE.REWARDS[rank - 1] ?? RACE.PARTICIPATION;
}

// posisi grid ke-i (0-based): 2 lajur, baris berurutan ke belakang. [x, z, yaw]; yaw 0 = menghadap -X
export function gridPos(i) {
  const row = Math.floor(i / 2), col = i % 2;
  return [RACE.START_X + row * RACE.GRID_ROW_GAP, RACE.TRACK_Z + (col ? RACE.GRID_LANE : -RACE.GRID_LANE), 0];
}

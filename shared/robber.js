// Misi "Tangkap Perampok": setelah misi polisi selesai (punya Skin Polisi), NPC polisi di kota meminta bantuan menangkap
// minimal ROBBER.NEED perampok yang berkeliaran. Perampok muncul SATU per menit (server) tanpa pemberitahuan; menabraknya = tertangkap
// (sinematik). Logika murni/konstanta; dipakai server (Room, RobberDirector) dan klien (NPC, sinematik, HUD).
export const ROBBER = {
  NEED: 10,
  REWARD_COINS: 3000,
  ID0: 240, MAX_ALIVE: 5,          // id snapshot 240..244 (pemain 1..199, polisi 250..253)
  SPAWN_MS: 60000,                 // satu perampok per menit
  FIRST_MS: 12000,                 // perampok pertama muncul tak lama setelah ada pemain yang menerima misi (selanjutnya tiap menit)
  LIFETIME_MS: 5 * 60000,          // perampok yang tidak tertangkap menghilang diam-diam
  SPAWN_MIN: 70, SPAWN_MAX: 300,   // jarak muncul dari pemain pemburu (m)
  WALK: 2.6, RUN: 7.5, FLEE_DIST: 55,
  LANE: 6,                         // berjalan di tepi jalan (m dari sumbu jalan), masih di aspal supaya bisa ditabrak
  CATCH_DIST: 3.6, CATCH_MIN_KMH: 8, CUT_MS: 9000,   // jarak tabrak (jalur gerak diperiksa, bukan hanya titik), kecepatan minimal, jeda antar tangkapan
  NPC: { x: 45, z: 23.2, yaw: Math.PI / 2 },   // polisi pemberi misi: di tepi jalan dekat titik spawn, menghadap jalan (+z)
  TALK_DIST: 5,
  STAGES: ['active', 'ready', 'done'],
};
// jarak terdekat titik (px,pz) ke ruas garis (ax,az)-(bx,bz)
export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}
export const nearNpc = (x, z, extra = 0) => Math.hypot(x - ROBBER.NPC.x, z - ROBBER.NPC.z) <= ROBBER.TALK_DIST + extra;

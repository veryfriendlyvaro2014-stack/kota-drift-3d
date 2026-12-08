import { clamp } from '../core/util.js';
import { spawnSmoke, spawnExhaust, addSkid } from './particles.js';
import { spawnFlame } from './flames.js';

export const newFxTimers = () => ({ skidT: 0, exAcc: 0, flAcc: 0, pop: 0, prevTh: false });
const DEFAULT_TIPS = [[2.2, -0.05, -0.5], [2.2, -0.05, 0.5]];
// laju semburan api (partikel/detik) per ujung knalpot menurut tingkat api 0..4 (4 = api roket Knalpot Tank)
const RATE_NITRO = [0, 22, 48, 78, 110], RATE_POP = [0, 70, 100, 140, 190], RATE_CRUISE = 20, RATE_ROCKET = 55;

/* asap ban, bekas ban, asap & api knalpot; dipakai mobil lokal maupun remote
   c: { th, hb, boost, steer, slip, speed, vx, vz, fx, fz, rear, tips?, flame?, onPop?, exhaust(x, y, z) → titik dunia } */
export function emitCarFx(t, c, dt) {
  t.skidT -= dt;
  if (t.skidT <= 0 && c.speed > 3 && (c.slip > 0.2 || (c.th && Math.abs(c.steer) > 0.2 && c.speed > 14))) {
    t.skidT = 0.035;
    for (const p of c.rear) if (p) { if (c.slip > 0.2) addSkid(p, c.vx, c.vz); spawnSmoke(p, c.vx, c.vz); if (c.slip > 0.6) spawnSmoke(p, c.vx, c.vz); }
  }
  const tips = c.tips || DEFAULT_TIPS;
  // asap knalpot: tipis saat idle, makin tebal saat gas, belok, drift & nitro (total konstan walau ujungnya banyak)
  const turning = Math.abs(c.steer) > 0.1 || c.slip > 0.1;
  const power = clamp((c.th ? 0.35 : 0) + (turning && c.th ? 0.3 : 0) + clamp(c.slip, 0, 1) * 0.4 + (c.boost ? 0.35 : 0) + (c.hb && c.th ? 0.2 : 0), 0, 1);
  t.exAcc += dt * (9 + power * 95) * (2 / tips.length);
  while (t.exAcc >= 1) {
    t.exAcc -= 1;
    for (const [x, y, z] of tips) spawnExhaust(c.exhaust(x, y, z), -c.fx, -c.fz, c.vx, c.vz, power);
  }
  // api (hanya mobil dengan knalpot api)
  const lvl = c.flame | 0;
  if (lvl > 0) {
    if (t.prevTh && !c.th && c.speed > 14 && t.pop <= 0) { t.pop = 0.32; if (c.onPop) c.onPop(); }   // letupan saat lepas gas
    t.prevTh = !!c.th;
    let rate = 0;
    if (c.boost && c.th) rate = RATE_NITRO[lvl];
    else if (lvl >= 4 && c.th) rate = RATE_ROCKET;               // api roket menyala terus selama gas
    else if (lvl >= 3 && c.th && c.speed > 40) rate = RATE_CRUISE;
    if (t.pop > 0) { t.pop -= dt; rate += RATE_POP[lvl]; }
    t.flAcc += dt * rate;
    const pw = (lvl - 1) / 2 + (t.pop > 0 ? 0.3 : 0);
    while (t.flAcc >= 1) {
      t.flAcc -= 1;
      for (const [x, y, z] of tips) spawnFlame(c.exhaust(x, y, z), -c.fx, -c.fz, c.vx, c.vz, pw, lvl >= 3 ? 1 : 0);
    }
  } else { t.prevTh = !!c.th; t.flAcc = 0; t.pop = 0; }
}

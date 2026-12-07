import { clamp } from '../core/util.js';
import { spawnSmoke, spawnExhaust, addSkid } from './particles.js';

export const newFxTimers = () => ({ skidT: 0, exAcc: 0 });

/* asap ban, bekas ban & asap knalpot; dipakai mobil lokal maupun remote
   c: { th, hb, boost, steer, slip, speed, vx, vz, fx, fz, rear: [titik|null, titik|null], exhaust(x, y, z) → titik dunia } */
export function emitCarFx(t, c, dt) {
  t.skidT -= dt;
  if (t.skidT <= 0 && c.speed > 3 && (c.slip > 0.2 || (c.th && Math.abs(c.steer) > 0.2 && c.speed > 14))) {
    t.skidT = 0.035;
    for (const p of c.rear) if (p) { if (c.slip > 0.2) addSkid(p, c.vx, c.vz); spawnSmoke(p, c.vx, c.vz); if (c.slip > 0.6) spawnSmoke(p, c.vx, c.vz); }
  }
  // asap knalpot: tipis saat idle, makin tebal saat gas, belok, drift & nitro
  const turning = Math.abs(c.steer) > 0.1 || c.slip > 0.1;
  const power = clamp((c.th ? 0.35 : 0) + (turning && c.th ? 0.3 : 0) + clamp(c.slip, 0, 1) * 0.4 + (c.boost ? 0.35 : 0) + (c.hb && c.th ? 0.2 : 0), 0, 1);
  t.exAcc += dt * (9 + power * 95);
  while (t.exAcc >= 1) {
    t.exAcc -= 1;
    for (const z of [-0.5, 0.5]) spawnExhaust(c.exhaust(2.2, -0.05, z), -c.fx, -c.fz, c.vx, c.vz, power);
  }
}

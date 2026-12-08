// Siklus waktu game: Pagi 5 menit -> Siang 5 menit -> Malam 5 menit -> ulang.
// Dihitung dari jam dinding (epoch), jadi semua pemain melihat waktu yang sama tanpa sinkronisasi server.
export const PHASES = ['Pagi', 'Siang', 'Malam'];
export const PHASE_SECONDS = 300;                       // 5 menit per fase
export const CYCLE_SECONDS = PHASE_SECONDS * PHASES.length;
export const BLEND_SECONDS = 30;                        // peralihan mulus di 30 detik terakhir tiap fase

// jam di dalam game: satu siklus penuh = 06:00 -> 24:00 (tiap fase = 6 jam game)
const START_MIN = 6 * 60, SPAN_MIN = 18 * 60;

export const fmtClock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const fmtLeft = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function cycleState(epochSec) {
  const t = ((epochSec % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS;
  const idx = Math.floor(t / PHASE_SECONDS);
  const into = t - idx * PHASE_SECONDS, left = PHASE_SECONDS - into;
  const blend = left < BLEND_SECONDS ? (BLEND_SECONDS - left) / BLEND_SECONDS : 0;   // 0..1 menuju fase berikutnya
  const minutes = Math.floor(START_MIN + (t / CYCLE_SECONDS) * SPAN_MIN) % 1440;
  return { idx, next: (idx + 1) % PHASES.length, name: PHASES[idx], into, left, blend, minutes, clock: fmtClock(minutes) };
}

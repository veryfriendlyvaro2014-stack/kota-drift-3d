// Logika murni keputusan tampilan untuk layar sentuh (HP): kapan tampilan diputar 90° dan kapan memakai tata letak ringkas.
// Dipakai client/src/core/viewport.js; dites di viewport.test.js.
//
// Game dirancang mendatar. Di HP yang ditahan tegak, tampilan diputar 90° supaya tetap tampil mendatar
// (cadangan bila penguncian orientasi layar tidak didukung/ditolak, mis. iPhone atau tab tanpa fullscreen).
export const SHORT_MAX_H = 520;       // tinggi (px, setelah diputar) sampai yang dianggap "pendek": HP mendatar -> HUD ringkas
export const NARROW_MAX_W = 700;      // lebar sampai yang dianggap "sempit"
export const PORTRAIT_RATIO = 1.05;   // tinggi/lebar di atas ini = tegak (ambang kecil menghindari bolak-balik di layar hampir persegi)

// iw, ih: ukuran viewport mentah. touch: perangkat sentuh. prev: hasil sebelumnya (atau null).
// Saat bidang isian fokus di perangkat sentuh, papan ketik mengecilkan viewport; pertahankan hasil sebelumnya
// (jangan hitung ulang) supaya tampilan tidak berputar atau mengerut saat mengetik nama.
export function computeView({ iw, ih, touch, prev = null, inputFocused = false }) {
  if (touch && inputFocused && prev) return prev;
  const rotated = touch && ih > iw * PORTRAIT_RATIO;
  const w = rotated ? ih : iw, h = rotated ? iw : ih;
  return { w, h, rotated, touch: !!touch, short: touch ? h <= SHORT_MAX_H : false, narrow: w <= NARROW_MAX_W };
}

// transformasi CSS untuk memutar <body> 90° searah jarum jam agar pas menutupi viewport tegak (iw x ih)
export function rotationStyle({ iw, ih }) {
  return { width: `${ih}px`, height: `${iw}px`, transform: `translateX(${iw}px) rotate(90deg)` };
}

// gerakan seret pada layar (dx, dy dalam koordinat layar) -> koordinat tampilan. Saat diputar 90° searah jarum jam,
// sumbu-x tampilan = sumbu-y layar dan sumbu-y tampilan = -sumbu-x layar.
export function toViewDelta(rotated, dx, dy) {
  return rotated ? { x: dy, y: -dx } : { x: dx, y: dy };
}

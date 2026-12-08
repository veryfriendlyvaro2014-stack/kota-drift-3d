import { computeView, rotationStyle } from '../../../shared/viewport.js';

// Ukuran tampilan game untuk layar sentuh. Di HP yang ditahan tegak, seluruh <body> diputar 90° (CSS) supaya game tetap
// tampil mendatar; view.w/view.h adalah ukuran SETELAH diputar dan dipakai renderer, kamera, dan efek (bukan innerWidth/innerHeight).
// Kelas pada <html>: touch, rotated, short (HP mendatar: HUD diringkas), narrow (jendela sempit). Variabel CSS --W/--H = ukuran tampilan.
const html = document.documentElement;
const mm = (q) => matchMedia(q).matches;
// ?touch=1 memaksa mode sentuh (untuk menguji tata letak HP di desktop, atau perangkat yang tidak terdeteksi)
export const isTouch = /[?&]touch=1(?:&|$)/.test(location.search) || mm('(pointer:coarse)') || (navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));

export const view = { w: innerWidth, h: innerHeight, rotated: false, touch: isTouch, short: false, narrow: false };
const hooks = [];
export const onViewChange = (fn) => hooks.push(fn);

let started = false;
export function measure() {
  const inputFocused = !!document.activeElement && document.activeElement.tagName === 'INPUT';
  const v = computeView({ iw: innerWidth, ih: innerHeight, touch: isTouch, prev: started ? { ...view } : null, inputFocused });
  started = true;
  const same = v.w === view.w && v.h === view.h && v.rotated === view.rotated;
  Object.assign(view, v);
  html.classList.toggle('touch', v.touch); html.classList.toggle('rotated', v.rotated);
  html.classList.toggle('short', v.short); html.classList.toggle('narrow', v.narrow);
  html.style.setProperty('--W', `${v.w}px`); html.style.setProperty('--H', `${v.h}px`);
  const b = document.body;
  if (v.rotated) Object.assign(b.style, rotationStyle({ iw: innerWidth, ih: innerHeight }));
  else { b.style.width = ''; b.style.height = ''; b.style.transform = ''; }
  if (!same) hooks.forEach((fn) => fn(view));
}
addEventListener('resize', measure);
addEventListener('orientationchange', () => setTimeout(measure, 200));
if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', () => setTimeout(measure, 100));
addEventListener('focusout', () => setTimeout(measure, 350));   // papan ketik tertutup: hitung ulang
measure();

// Dipanggil dari gestur pengguna (tombol MULAI): layar penuh + kunci mendatar. Android Chrome mendukungnya;
// iPhone/tab tanpa fullscreen menolak, dan tampilan tetap diputar lewat CSS (lihat atas).
export async function requestLandscape() {
  if (!isTouch) return false;
  try { if (!document.fullscreenElement && html.requestFullscreen) await html.requestFullscreen({ navigationUI: 'hide' }); } catch { /* ditolak: lanjut */ }
  try { if (screen.orientation && screen.orientation.lock) { await screen.orientation.lock('landscape'); return true; } } catch { /* tidak didukung */ }
  return false;
}

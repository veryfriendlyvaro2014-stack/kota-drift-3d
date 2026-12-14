// Sinematik pembuka: kamera meluncur di sekitar mobil (Muscle R) lalu mundur memperlihatkan kota. Murni jalur kamera;
// mobil, lampu, dan kota adalah adegan game yang sama. Waktu dalam detik; kunci = [t, sudut, jarak, tinggi, titik lihat, fov].
// Sudut 0 = tepat di depan mobil, PI = di belakang, searah jarum jam dilihat dari atas.
import * as THREE from 'three';

const K = [
  [0.0, 0.35, 4.4, 0.45, 0.45, 36],   // rendah dekat lampu depan
  [3.5, 0.95, 4.8, 0.75, 0.55, 32],   // menyisir sisi depan-samping
  [7.0, 1.6, 5.6, 1.0, 0.6, 36],      // samping penuh, velg & garis bodi
  [10.5, 2.7, 5.4, 0.95, 0.6, 38],    // belakang: knalpot & lampu belakang
  [14.0, 3.5, 16, 6.5, 0.8, 42],      // mundur & naik: mobil kecil di tengah kota
];
export const INTRO_LEN = K[K.length - 1][0];
export const TITLE_AT = 9.5;          // judul muncul
const smooth = (x) => x * x * (3 - 2 * x);

export function introPose(t, out = {}) {
  t = Math.max(0, Math.min(INTRO_LEN, t));
  let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const a = K[i], b = K[i + 1], u = smooth((t - a[0]) / (b[0] - a[0]));
  const m = (k) => a[k] + (b[k] - a[k]) * u;
  out.angle = m(1); out.radius = m(2); out.height = m(3); out.look = m(4); out.fov = m(5);
  return out;
}

const pose = {}, tmp = new THREE.Vector3();
export const cine = { t: 0 };
export function resetIntro() { cine.t = 0; }
// heading = arah depan mobil di bidang xz (radian, atan2(z, x))
export function updateIntro(dt, camera, cp, heading) {
  cine.t += dt;
  introPose(cine.t, pose);
  const ang = heading + pose.angle;
  camera.position.set(cp.x + Math.cos(ang) * pose.radius, cp.y + pose.height, cp.z + Math.sin(ang) * pose.radius);
  camera.lookAt(tmp.set(cp.x, cp.y + pose.look, cp.z));
  camera.fov = pose.fov; camera.updateProjectionMatrix();
  return cine.t >= INTRO_LEN;
}

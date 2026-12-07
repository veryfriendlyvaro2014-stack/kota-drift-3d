// Buffer snapshot berurutan waktu server. sample(t) mengisi out dengan pose terinterpolasi
// (posisi lerp, quaternion nlerp) dan mengembalikan state terbaru di sekitar t untuk flag.
export class SnapBuffer {
  constructor(max = 32) { this.items = []; this.max = max; }

  push(t, s) {
    const a = this.items;
    if (a.length && t <= a[a.length - 1].t) return false;   // duplikat dari tick yang sama
    a.push({ t, s });
    if (a.length > this.max) a.shift();
    return true;
  }

  clear() { this.items.length = 0; }
  get empty() { return this.items.length === 0; }

  sample(t, out, maxExtrapMs = 250) {
    const a = this.items;
    if (!a.length) return null;
    const last = a[a.length - 1];
    if (t >= last.t) {
      // ekstrapolasi singkat dengan kecepatan (kalau ada) agar tidak tersendat saat paket telat
      const k = Math.min(t - last.t, maxExtrapMs) / 1000, s = last.s;
      out.x = s.x + (s.vx || 0) * k; out.y = s.y + (s.vy || 0) * k; out.z = s.z + (s.vz || 0) * k;
      out.qx = s.qx; out.qy = s.qy; out.qz = s.qz; out.qw = s.qw;
      return s;
    }
    if (t <= a[0].t) { copyPose(a[0].s, out); return a[0].s; }
    let i = a.length - 1;
    while (i > 0 && a[i - 1].t > t) i--;
    const A = a[i - 1], B = a[i], k = (t - A.t) / (B.t - A.t);
    lerpPose(A.s, B.s, k, out);
    // buang yang sudah lewat, sisakan satu sebagai titik awal interpolasi
    if (i > 2) a.splice(0, i - 2);
    return B.s;
  }
}

function copyPose(s, o) {
  o.x = s.x; o.y = s.y; o.z = s.z; o.qx = s.qx; o.qy = s.qy; o.qz = s.qz; o.qw = s.qw;
}

function lerpPose(a, b, k, o) {
  o.x = a.x + (b.x - a.x) * k; o.y = a.y + (b.y - a.y) * k; o.z = a.z + (b.z - a.z) * k;
  const d = a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw, sb = d < 0 ? -1 : 1;
  const x = a.qx + (b.qx * sb - a.qx) * k, y = a.qy + (b.qy * sb - a.qy) * k, z = a.qz + (b.qz * sb - a.qz) * k, w = a.qw + (b.qw * sb - a.qw) * k;
  const n = Math.hypot(x, y, z, w) || 1;
  o.qx = x / n; o.qy = y / n; o.qz = z / n; o.qw = w / n;
}

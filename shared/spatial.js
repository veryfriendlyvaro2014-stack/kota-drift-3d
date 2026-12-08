// Indeks spasial untuk "streaming" benda statis fisika: hanya item di sekitar pusat (mobil) yang aktif.
//
// Mengapa: broadphase fisika (SAP) memproses SEMUA benda statis di dunia tiap langkah dan biayanya naik kuadratik
// terhadap jumlah benda. Peta 11x11 punya ~1850 benda statis (gedung, pohon, alas blok) -> 39 ms/langkah (peta lama
// 7x7: 4,7 ms). Dengan streaming hanya item dalam (2 x reach + 1)^2 sel di sekitar mobil yang ada di dunia fisika.
//
// Aman karena mobil hanya bergerak <= ~14 m per frame (langkah dibatasi 0,05 dtk x 278 m/s), jauh di bawah ukuran sel.
// Item didaftarkan di SEMUA sel yang tersentuh lingkarannya (pusat x,z + radius r), jadi item besar yang menjorok ke
// sel mobil tetap aktif walau pusatnya di sel tetangga.
export class CellStreamer {
  constructor({ cell = 60, reach = 1, onAdd = () => {}, onRemove = () => {} } = {}) {
    this.cell = cell; this.reach = reach; this.onAdd = onAdd; this.onRemove = onRemove;
    this.cells = new Map();       // 'ix,iz' -> [item]
    this.ref = new Map();         // item -> jumlah sel aktif yang memuatnya
    this.active = new Set();      // kunci sel aktif
    this.key = null;              // sel pusat terakhir
    this.count = 0;               // jumlah item terdaftar
  }

  register(item, x, z, r = 0) {
    const c = this.cell, x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c), z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const k = `${i},${j}`; let list = this.cells.get(k);
      if (!list) { list = []; this.cells.set(k, list); }
      list.push(item);
      if (this.active.has(k)) {   // sel ini sedang aktif: item baru langsung ikut aktif
        const n = this.ref.get(item) || 0; this.ref.set(item, n + 1);
        if (n === 0) this.onAdd(item);
      }
    }
    this.count++;
  }

  // pusat berpindah (mis. posisi mobil). Mengembalikan { added, removed } (jumlah item), atau null bila sel pusat tidak berubah.
  update(x, z) {
    const c = this.cell, ix = Math.floor(x / c), iz = Math.floor(z / c), key = `${ix},${iz}`;
    if (key === this.key) return null;
    this.key = key;
    const want = new Set();
    for (let dx = -this.reach; dx <= this.reach; dx++) for (let dz = -this.reach; dz <= this.reach; dz++) want.add(`${ix + dx},${iz + dz}`);
    let added = 0, removed = 0;
    for (const k of this.active) {
      if (want.has(k)) continue;
      this.active.delete(k);
      for (const item of this.cells.get(k) || []) { const n = this.ref.get(item) - 1; if (n <= 0) { this.ref.delete(item); this.onRemove(item); removed++; } else this.ref.set(item, n); }
    }
    for (const k of want) {
      if (this.active.has(k)) continue;
      this.active.add(k);
      for (const item of this.cells.get(k) || []) { const n = this.ref.get(item) || 0; this.ref.set(item, n + 1); if (n === 0) { this.onAdd(item); added++; } }
    }
    return { added, removed };
  }

  get activeCount() { return this.ref.size; }
  isActive(item) { return this.ref.has(item); }
}

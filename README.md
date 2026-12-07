# Kota Drift - game mobil 3D di browser

Game balap/drift 3D yang berjalan langsung di browser, dibuat dengan **Three.js** (grafik) dan **cannon-es** (fisika), di-bundle dengan **Vite**.

## Fitur
- Kota 3D prosedural (7x7 blok): gedung bertekstur jendela menyala, taman, pohon, lampu jalan, marka jalan & zebra cross
- Mobil sport dengan fisika `RaycastVehicle`: suspensi per roda, drift, rem tangan, nitro
- Ramp loncat, tumpukan peti, drum, dan kerucut yang bisa ditabrak
- Asap ban saat drift, asap knalpot yang makin tebal saat gas/belok/drift/nitro, bekas ban di aspal
- Siang / Sore / Malam (tombol `T`), bloom, bayangan lembut, pantulan lingkungan pada cat mobil
- Minimap, speedometer, suara mesin (WebAudio), tombol layar untuk HP
- Resolusi menyesuaikan otomatis bila FPS turun

## Kontrol
| Tombol | Fungsi |
|---|---|
| `W` / `↑` | Gas |
| `S` / `↓` | Rem / mundur |
| `A` `D` / `←` `→` | Belok |
| `Space` | Rem tangan (drift) |
| `Shift` | Nitro |
| `R` | Reset mobil |
| `C` | Ganti kamera (dekat / jauh / kokpit) |
| `T` | Ganti waktu (sore / siang / malam) |

## Menjalankan (development)
Butuh Node.js 20+.
```sh
npm install
npm run dev        # http://localhost:5180
npm run build      # hasil di client/dist
npm run preview    # coba hasil build
```

## Struktur
- `client/index.html` - halaman & HUD
- `client/src/main.js` - bootstrap dan game loop
- `client/src/core/` - util, renderer/composer, state permainan
- `client/src/world/` - langit & preset waktu, tekstur, fisika, kota, props
- `client/src/car/` - model mobil dan simulasi mobil pemain
- `client/src/fx/`, `audio.js`, `input.js`, `camera.js`, `hud.js` - partikel, suara, kontrol, kamera, HUD

Layout kota dibuat dari RNG berseed. Urutan import di `main.js` menentukan urutan pemanggilan `rnd()`, jadi jangan diubah.

## Lisensi
MIT

## CI/CD (auto deploy)
Workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):
- **Pull request ke `main`** -> hanya cek kode (sintaks JS, berkas wajib, `setup.sh`).
- **Push / merge ke `main`** -> cek kode, lalu deploy ke VPS lewat SSH (rsync), restart nginx hanya jika `nginx.conf` berubah, lalu smoke test.

Secret repo yang dibutuhkan (Settings -> Secrets and variables -> Actions):

| Secret | Isi |
|---|---|
| `DEPLOY_HOST` | IP/hostname VPS |
| `DEPLOY_USER` | user SSH khusus deploy (hak akses hanya folder web + restart container `web`) |
| `DEPLOY_SSH_KEY` | private key ed25519 untuk user tersebut |
| `DEPLOY_KNOWN_HOSTS` | isi `known_hosts` (hasil `ssh-keyscan -t ed25519 <host>`), supaya host key terverifikasi |

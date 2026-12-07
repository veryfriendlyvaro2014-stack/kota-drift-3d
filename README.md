# Kota Drift - game mobil 3D di browser

Game balap/drift 3D yang berjalan langsung di browser, dibuat dengan **Three.js** (grafik) dan **cannon-es** (fisika). Tanpa build step: cukup file statis yang dilayani nginx di Docker.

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

## Menjalankan dengan Docker
```sh
sh setup.sh              # unduh three.js & cannon-es ke ./lib (sekali saja)
docker compose up -d
# buka http://localhost:8080
```

Tanpa Docker, cukup layani folder ini dengan server statis apa pun, misalnya `python -m http.server 8080` (setelah `sh setup.sh`). Gunakan HTTP server; membuka `index.html` langsung dari file tidak bisa karena memakai ES modules.

## Struktur
- `index.html` - halaman, HUD, dan importmap
- `game.js` - seluruh game (kota, mobil, fisika, kamera, audio, partikel)
- `nginx.conf` - konfigurasi nginx dengan gzip
- `docker-compose.yml`, `setup.sh` - deploy dan unduh library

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

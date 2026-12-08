# Kota Drift - game mobil 3D di browser

Game balap/drift 3D yang berjalan langsung di browser, dibuat dengan **Three.js** (grafik) dan **cannon-es** (fisika), di-bundle dengan **Vite**.

## Fitur
- Kota 3D prosedural (7x7 blok): gedung bertekstur jendela menyala, taman, pohon, lampu jalan, marka jalan & zebra cross
- Mobil sport dengan fisika `RaycastVehicle`: suspensi per roda, drift, rem tangan, nitro
- Ramp loncat, tumpukan peti, drum, dan kerucut yang bisa ditabrak
- Asap ban saat drift, asap knalpot yang makin tebal saat gas/belok/drift/nitro, bekas ban di aspal
- Waktu berganti otomatis: pagi 5 menit, siang 5 menit, malam 5 menit (peralihan mulus 30 detik), jam game di pojok kanan bawah; bloom, bayangan lembut, pantulan lingkungan pada cat mobil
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
| `Y` / `N` | Ikut / lewati undangan balapan |
| `E` | Masuk Toko Part / Bengkel (saat berada di lingkaran bercahaya, kecepatan < 25 km/jam) |

## Menjalankan (development)
Butuh Node.js 20+.
```sh
npm install
npm run dev        # client http://localhost:5180 + game server ws://localhost:3001/ws
npm test           # tes protokol & logika room
npm run build      # hasil client di client/dist
```
Vite meneruskan `/ws` ke game server, jadi cukup buka `http://localhost:5180`. Untuk mencoba dari HP/PC lain di jaringan yang sama, buka alamat "Network" yang dicetak Vite.

Perintah lain:
- `npm run server` - hanya game server (port dari env `PORT`, default 3001; `HOST` opsional)
- `npm run bots -- 9` - 9 bot yang berkeliling blok tengah, untuk uji beban (pemain ke-11 akan ditolak)
- `VITE_WS_URL=ws://host:3001/ws npm run dev -w client` - client ke server lain

## Multiplayer
- Satu room, maksimal **10 pemain**. Tanpa server, game otomatis jalan solo dan menyambung sendiri begitu server hidup.
- **Client-authoritative**: fisika mobil dihitung di browser masing-masing, dikirim 20x/detik. Server meneruskan snapshot 20 Hz dan memvalidasi posisi, kecepatan, lompatan (teleport), serta jumlah pesan. Pelanggaran berulang berujung kick.
- Mobil pemain lain ditampilkan ~100 ms di belakang dengan interpolasi, dan bisa ditabrak (body kinematik).
- **Props tersinkron lewat kepemilikan**: yang menabrak pertama menjadi pemilik, mensimulasikan, dan mengirim posisinya. Prop yang ikut terdorong diklaim berantai. Saat diam, prop dilepas dengan pose akhirnya. Pemain yang baru masuk menerima posisi props terkini.
- Protokol: `shared/protocol.js` (biner untuk state, JSON untuk kontrol). Naikkan `PROTOCOL_VERSION` di `shared/constants.js` setiap kali format pesan, layout kota, atau urutan props berubah.

## Struktur
- `client/index.html` - halaman & HUD
- `client/src/main.js` - bootstrap dan game loop
- `client/src/core/` - util, renderer/composer, state permainan
- `client/src/world/` - langit & preset waktu, tekstur, fisika, kota, props
- `client/src/car/` - model mobil, mobil pemain, mobil pemain lain
- `client/src/net/` - koneksi WebSocket, interpolasi, sinkron props, perekat multiplayer
- `client/src/lobby.js` - nama, warna, status server, daftar pemain
- `client/src/fx/`, `audio.js`, `input.js`, `camera.js`, `hud.js` - partikel, suara, kontrol, kamera, HUD
- `server/` - game server Node + `ws` (`src/room.js` berisi semua logika room)
- `shared/` - konstanta & protokol yang dipakai client dan server

Layout kota dibuat dari RNG berseed. Urutan import di `main.js` menentukan urutan pemanggilan `rnd()`, jadi jangan diubah; kota harus identik di semua client.

## Deploy
Belum diperbarui untuk struktur baru: `docker-compose.yml` dan `nginx.conf` masih versi file statis lama. Yang dibutuhkan saat produksi:
1. Sajikan `client/dist` (hasil `npm run build`). File di `assets/` aman di-cache permanen, `index.html` jangan.
2. Jalankan `npm run server` (port 3001).
3. Proxy `/ws` di domain yang sama ke server itu, dengan header `Upgrade`/`Connection` (WebSocket).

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

## Error log
Error di browser pemain dicatat otomatis supaya masalah seperti "server tidak terjangkau" bisa dilacak.

**Yang ditangkap** (`client/src/core/errorlog.js`): error JavaScript, promise yang ditolak, resource gagal dimuat, `console.error`, WebGL context lost, dan kegagalan WebSocket. Untuk WebSocket, client juga memeriksa `/ws/health` lalu mencatat **diagnosa penyebab**:

| Hasil | Arti |
|---|---|
| `HTTP 404` | nginx belum mem-proxy `/ws` ke game server |
| `HTTP 502/503/504` | proxy aktif tetapi game server tidak berjalan |
| `HTTP 200` | game server hidup, cek header Upgrade/Connection di proxy |
| timeout / network error | host tidak terjangkau (server mati, firewall, internet putus) |

Error identik digabung (dedup 30 dtk), dibatasi 40 laporan/menit per sesi, dan kegagalan koneksi beruntun hanya dicatat pada percobaan ke-1 dan kelipatan 5.

**Panel debug di game:** tekan `F9` (atau klik lencana merah "⚠ N error"). Isinya daftar error, diagnosa jaringan, tombol *Salin*, *Kirim ke server*, dan *Bersihkan*. Daftar bertahan sampai tab ditutup.

**Di server:** browser mengirim batch JSON ke `POST /api/log`; nginx mencatatnya satu baris per laporan ke `/opt/web/logs/client-errors.log` (dibatasi 16 KB per body dan 30 req/menit per IP, hanya POST). Rotasi harian lewat logrotate, simpan 14 hari.

**Membaca log:**
```sh
ssh root@HOST "cat /opt/web/logs/client-errors.log" | npm run -s logs -- --since 24h
# opsi: --since 30m|2h|1d  --level error|warn|info  --grep teks  --raw (daftar lengkap + stack)  --json
```
Game server (Node) mencatat error fatal ke stdout: `docker logs <container>`.

**Setup sekali di VPS** (nginx.conf di repo mengasumsikan ini):
```sh
mkdir -p /opt/web/logs && touch /opt/web/logs/client-errors.log
# tambahkan volume di docker-compose nginx:
#   - ./logs/client-errors.log:/var/log/nginx/client-errors.log
```
`nginx.conf` divalidasi dengan `nginx -t` di CI sebelum deploy.

## Deploy multiplayer di VPS
Game server berjalan di container `kota-game` (`node:22-alpine`, user non-root, read-only, 256 MB, tanpa port publik). nginx meneruskan `/ws` ke `game:3001`, sehingga multiplayer lewat port 80 yang sama.

- Kode ada di `/opt/web/app` (`server/`, `shared/`, `node_modules/ws`), dikirim otomatis oleh CI dan container di-restart hanya jika kode berubah.
- Tanpa game server, nginx tetap hidup: `/ws/health` menjawab 502/504 dan client main solo sambil mencatat diagnosanya.
- Batas: 10 pemain per room, 10 koneksi WebSocket per IP (nginx).
- Setup sekali di VPS: servis `game` di `docker-compose.yml` (image `node:22-alpine`, `working_dir: /app`, `command: node server/src/index.js`, volume `./app:/app:ro`) dan izin sudo terbatas untuk user deploy: `docker restart web` dan `docker restart kota-game`.
- Cek: `curl http://HOST/ws/health` -> `{"ok":true,"players":N,...}`; log: `docker logs kota-game`.
- Uji beban dari lokal: `npm run bots -- 5 ws://HOST/ws`.

## Koin, Toko Part & Bengkel
- **Koin:** di atas **100 km/jam = 1 koin per detik**, di atas **200 km/jam = 3 koin per detik** (waktu terakumulasi; tepat 100 / 200 belum dihitung). Jumlah koin tampil di panel kanan bawah.
- **Toko Part** (gedung dengan lingkaran biru): beli part. Klik part untuk **melihatnya langsung di mobilmu** sebelum membeli; statistik sebelum/sesudah ditampilkan.
- **Bengkel** (gedung oranye di seberang jalan): pasang atau copot part yang sudah dibeli. Mobil ditampilkan berputar (seret mouse/jari untuk memutar).
- **Part** (26 item, harga 60-950 koin): knalpot (suara, tenaga, **api**: letupan saat lepas gas, semburan nitro, api penuh), mesin (Stage 1-3), gearbox (akselerasi / top speed), bumper depan & belakang, spoiler, side skirt, kap mesin. Part body menambah downforce (cengkeraman).
- Kemajuan (koin, inventori, part terpasang) disimpan di `localStorage` browser. Part belum terlihat oleh pemain lain.
- Katalog & aturan ekonomi: `shared/shop.js` (dites di `shared/shop.test.js`).

## Balapan tiap menit
Server membuka balapan **setiap menit** (selaras jam server, jadi semua pemain sinkron):

| Detik | Kejadian |
|---|---|
| 0-15 | Semua pemain mendapat notifikasi. Tekan `Y` (Ikut) atau `N` (Lewati). |
| 15 | Bila peserta ≥ 2: semua peserta di-**teleport ke grid** di jalan lurus (jalan lingkar utara, ±375 m) dan hitung mundur 5 detik. Bila kurang: dibatalkan. |
| 20 | **GO!** Balapan maksimal 30 detik; setelah juara 1 finish, yang lain punya 12 detik lagi. |
| selesai | Papan hasil 8 detik, hadiah koin otomatis masuk, peserta dikembalikan ke posisi semula. |

**Hadiah:** juara 1 = 100 koin, juara 2 = 50, juara 3 = 25, finish di luar tiga besar = 5 koin. Peserta yang **tidak finish** mendapat 0 (mencegah ikut lalu diam untuk farming koin). Minimal 2 peserta supaya tidak bisa farming sendirian.

Juara ditentukan **server** dari waktu melintas garis finish (diinterpolasi antar update posisi, jadi lag tidak merugikan). Teleport ke arena memakai token sekali pakai dari server; flag `reset` dari client saja tidak cukup untuk melompat posisi. Logika: `server/src/race.js` (mesin status murni, dites) dan `shared/race.js` (konstanta).

## Kode redeem
Pemain memasukkan kode di **layar mulai** (🎟️ *Punya kode redeem?*) atau di bagian atas **Toko Part**; bila benar, koin hadiah langsung masuk.

- **Kode tidak ada di repo.** Repo ini publik, jadi daftar kode dibaca server dari variabel lingkungan `REDEEM_CODES` (format `kode:jumlah,kode2:jumlah`) yang diatur di VPS, mis. di `docker-compose.yml` pada service `game`:
  ```yaml
  environment:
    REDEEM_CODES: "KODE-RAHASIA:1000,KODE-LAIN:250"
  ```
  Setelah mengubahnya jalankan `docker compose up -d` di VPS (restart biasa tidak membaca ulang env). Batasi izin file compose (`chmod 600`) karena berisi kode.
- Server hanya menyimpan **hash SHA-256** kode di memori, membandingkan lewat hash, dan **tidak pernah mencatat teks kode** di log (hanya `redeem <id> (+jumlah)`). Kode peka huruf besar/kecil; spasi di tepi diabaikan.
- **Anti tebak-tebakan:** maksimal 10 percobaan per 10 menit per IP.
- **Sekali pakai per simpanan:** server mengirim id kode (potongan hash) dan client mencatatnya di `localStorage`, jadi kode yang sama tidak bisa dipakai dua kali di perangkat/profil yang sama. Karena koin disimpan di client, menghapus data browser atau memakai perangkat lain bisa memakainya lagi.
- Kode hanya bisa ditukar saat terhubung ke server (online).

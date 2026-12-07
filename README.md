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

# Kota Drift - game mobil 3D di browser

Game balap/drift 3D yang berjalan langsung di browser, dibuat dengan **Three.js** (grafik) dan **cannon-es** (fisika), di-bundle dengan **Vite**.

## Fitur
- Kota 3D prosedural (**11x11 blok**, ±680 m; inti 7x7 dipertahankan, cincin luar lebih banyak taman): gedung bertekstur jendela menyala, taman, pohon, lampu jalan, marka jalan & zebra cross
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
| 15 | Bila peserta ≥ 2: semua peserta di-**teleport ke grid** di jalan lurus (jalan lingkar utara terluar, ±605 m) dan hitung mundur 5 detik. Bila kurang: dibatalkan. |
| 20 | **GO!** Balapan maksimal 30 detik; setelah juara 1 finish, yang lain punya 12 detik lagi. |
| selesai | Papan hasil 8 detik, hadiah koin otomatis masuk, peserta dikembalikan ke posisi semula. |

**Hadiah:** juara 1 = 100 koin, juara 2 = 50, juara 3 = 25, finish di luar tiga besar = 5 koin. Peserta yang **tidak finish** mendapat 0 (mencegah ikut lalu diam untuk farming koin). Minimal 2 peserta supaya tidak bisa farming sendirian.

Juara ditentukan **server** dari waktu melintas garis finish (diinterpolasi antar update posisi, jadi lag tidak merugikan). Teleport ke arena memakai token sekali pakai dari server; flag `reset` dari client saja tidak cukup untuk melompat posisi. Logika: `server/src/race.js` (mesin status murni, dites) dan `shared/race.js` (konstanta).

## Knalpot Tank (part bergerbang)
**Knalpot Tank** (90.000 koin) adalah knalpot bertenaga roket: dorongan langsung 33 kN ke depan (tidak lewat ban, jadi tanpa wheelspin), hambatan udara setengahnya, dan api roket. Kecepatan akhir sekitar **1000 km/jam** (diukur di simulasi: 1032 km/jam; dengan nitro dan part lain mentok di batas simulasi 1080 km/jam). Akselerasi: 500 km/jam dalam ±2,4 detik (±176 m), 800 km/jam dalam ±4,7 detik (±600 m).

Membelinya butuh **dua syarat**: koin 90.000 **dan** kode akses.
- Di Toko Part, kartunya terkunci dan menampilkan kolom kode. Setelah kode benar, tombol berubah menjadi **Beli**.
- **Kode tidak ada di repo.** Repo ini publik, jadi server membaca daftar kode dari variabel lingkungan `UNLOCK_CODES` (format `kode:idPart`) yang diatur di VPS, mis. pada service `game` di `docker-compose.yml`:
  ```yaml
  environment:
    UNLOCK_CODES: "KODE-RAHASIA:ex-tank"
  ```
  Jalankan `docker compose up -d` setelah mengubahnya (restart biasa tidak membaca ulang env) dan batasi izin file (`chmod 600`).
- Server hanya menyimpan **hash SHA-256** kode, tidak pernah mencatat teks kode di log, membatasi 10 percobaan per 10 menit per IP, dan menerima hanya masukan bertipe string. Kode peka huruf besar/kecil.
- Hanya part yang ditandai `gated` di `shared/shop.js` yang bisa dibuka; id lain di `UNLOCK_CODES` diabaikan.
- Status terbuka disimpan di `localStorage` (sama seperti koin), jadi bisa diakali dengan mengedit data browser. Pembatasan yang kuat butuh penyimpanan di server.

**Catatan teknis kecepatan tinggi:** kecepatan 1000 km/jam memerlukan beberapa penyesuaian yang aktif untuk semua pemain:
- Batas kecepatan server naik dari 120 ke 330 m/s, tetapi batas lompatan posisi (anti-teleport) kini mengikuti kecepatan yang dilaporkan, jadi mobil pelan tetap tidak bisa teleport.
- Langkah fisika mengecil otomatis (1/60 → 1/120 → 1/240 detik) saat ngebut supaya mobil tidak menembus tembok; CPU hanya naik saat benar-benar cepat.
- Gaya hambatan, downforce, dan dorongan diterapkan di tiap sub-langkah fisika. Downforce dibatasi 8.000 N karena di atas itu suspensi bottom-out dan mobil jatuh-bangun (hasil simulasi); mobil standar tidak terpengaruh.
- Kemudi diredam pada kecepatan sangat tinggi.

## Ukuran peta & performa
Peta 11x11 blok (±339 m dari pusat ke tepi jalan lingkar, tembok batas di ±382 m). Semua ukuran berasal dari satu sumber, `shared/map.js` (`HALF_BLOCKS`), yang dipakai kota (client), batas validasi posisi (server), dan lintasan balapan; mengubah `HALF_BLOCKS` otomatis menyesuaikan ketiganya. Inti 7x7 (`CORE_HALF`) dibuat dengan urutan acak yang sama seperti peta lama, jadi area sekitar spawn, plaza, toko, dan bengkel tidak berubah.

Memperbesar peta bukan sekadar menambah blok; dua hal dioptimalkan supaya tetap lancar:
- **Render:** geometri dinding gedung digabung per material (satu mesh per fasad + satu untuk atap) dan alas blok di-*instance*. Draw call turun dari 344 (peta 7x7) menjadi ±70 pada peta 11x11.
- **Fisika:** broadphase memproses semua benda statis tiap langkah dengan biaya kuadratik (peta baru tanpa optimasi: 39 ms/langkah, peta lama 4,7 ms). Benda statis kini di-*stream* (`shared/spatial.js`): hanya yang berada di 3x3 sel (60 m) di sekitar mobil yang ada di dunia fisika (±160 benda dari 1750). Aman karena mobil hanya bergerak ≤14 m per frame; tabrakan tetap diuji pada 1000 km/jam di sudut peta terjauh dan semua tembok. Area plaza (tempat props dinamis) selalu aktif.
- Versi protokol dinaikkan ke 2: client lama yang belum memuat ulang ditolak dengan pesan "Muat ulang halaman" (bukan salah posisi di peta lama).

## Bermain di HP
Game otomatis tampil **mendatar** di HP dan HUD-nya diringkas:
- **Kunci layar mendatar:** saat tombol MULAI ditekan, game meminta layar penuh dan mengunci orientasi mendatar (Android Chrome mendukungnya; butuh gestur sentuh, makanya dilakukan di tombol MULAI).
- **Cadangan bila kunci ditolak/tidak didukung** (iPhone, tab bawaan aplikasi lain): seluruh tampilan diputar 90° lewat CSS sehingga game tetap mendatar saat HP dipegang tegak; putar HP dan game langsung kembali normal. Saat mengetik nama, tampilan tidak ikut berputar walau papan ketik mengecilkan layar.
- **HUD ringkas** untuk layar pendek (tinggi <= 520 px): minimap kecil di kiri atas, speedometer/koin/jam ringkas di kanan atas, tombol kontrol 58 px di sudut bawah, panel toko di sisi kanan dengan tab satu baris, banner balapan dan hasil diperkecil. Daftar pemain disembunyikan di layar pendek.
- Logika keputusannya murni dan dites (`shared/viewport.js`); modul client: `client/src/core/viewport.js`. Tambahkan `?touch=1` di URL untuk memaksa mode sentuh (menguji tata letak HP di desktop).

## Garasi mobil (lobi)

Sebelum masuk game, lobi menampilkan mobil 3D yang berputar pelan. Panah ◀ ▶ (atau tombol panah keyboard) mengganti mobil; harga dibayar dengan koin hasil ngebut.

| Mobil | Harga | Kecepatan | Akurasi (grip + kemudi) |
|---|---|---|---|
| Kota GT (bawaan, buatan kode) | 0 | x1,00 | x1,00 |
| Sport Coupe | 1.000 | x1,10 | x1,08 |
| Muscle R | 2.000 | x1,22 | x1,15 |
| Super GT | 3.000 | x1,35 | x1,26 |

- Katalog & stat: `shared/cars.js` (dites di `shared/cars.test.js`). Pilihan mobil tersimpan di `kd-save-v1` (`cars`, `car`) dan dikirim ke server saat `hello`, sehingga pemain lain melihat model yang sama.
- Model glb ada di `client/public/models/` dan dimuat di `client/src/car/carModel.js` (diskalakan, diputar agar depan = -X, 4 roda dipisah supaya berputar/berbelok, material cat/kaca/lampu/ban dibuat ulang agar memantulkan cahaya lingkungan).
- Part toko tetap bisa dipasang di mobil model (digambar untuk badan standar lalu diregangkan mengikuti ukuran model).

### Kredit model 3D (poly.pizza)
- *Sports Car* oleh Quaternius, CC0: https://poly.pizza/m/1mkmFkAz5v
- *2015 Dodge Challenger* oleh Grzybek, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/): https://poly.pizza/m/1jB8I4t5w4
- *Nissan GTR* oleh David Sirera, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/): https://poly.pizza/m/a_HKCtYAv2W

Kredit juga tampil di lobi dan di `client/public/models/CREDITS.txt`.

## Akun, database & ekonomi di server

Pemain wajib punya akun (email + password). Koin, mobil, part, dan warna tersimpan di Postgres sehingga tidak hilang walau ganti perangkat/browser.

- **Alur layar**: sinematik pembuka (bisa dilewati) → masuk/daftar (mobil Muscle R berputar di sebelah panel) → lobi garasi → game.
- **API** (`server/src/api.js`, `economy.js`, Express 5): `POST /api/register|login|logout|verify-email|resend-verification|forgot|reset|password`, `GET /api/me`, `PATCH /api/account|profile`, `POST /api/shop/buy|equip|unlock`, `/api/cars/buy|select`, `/api/import`, `/api/ws-ticket`.
- **Keamanan**: password di-hash scrypt; token sesi/email disimpan sebagai hash SHA-256; cookie `kd_session` httpOnly + SameSite=Lax (+Secure di belakang HTTPS); pembatas laju (daftar/login/email/kode akses); cek `Origin` untuk POST; login & lupa-password tidak membocorkan apakah email terdaftar; reset password mencabut semua sesi.
- **Ekonomi di server**: aturan beli/pasang memakai `shared/shop.js` & `shared/cars.js` yang sama dengan klien, dijalankan di transaksi Postgres (`FOR UPDATE`). **Koin ngebut dihitung server dari perpindahan nyata mobil** (bukan kecepatan yang diklaim klien) dan hadiah balapan dikredit server. WebSocket memakai tiket sekali pakai (`/api/ws-ticket`); nama/warna/mobil diambil dari akun.
- **Data lama** (`localStorage`) bisa diimpor sekali per akun; disanitasi, kode akses tidak ikut, koin dibatasi 100.000.
- **Konfigurasi server** (env container `game`, lihat `deploy/README.md`): `DATABASE_URL`, `REQUIRE_AUTH=1`, `REQUIRE_VERIFIED=1` (opsional), `PUBLIC_URL`, `SMTP_URL` + `MAIL_FROM` (email), `UNLOCK_CODES`.
- **Tes**: `npm test`. Tes integrasi (`api.test.js`, `economy.test.js`) butuh Postgres lewat `TEST_DATABASE_URL` (CI menyediakannya); tanpa itu dilewati.
- **Dev lokal**: jalankan Postgres, set `DATABASE_URL`, lalu `npm run dev`. Tanpa database, klien jatuh ke mode lama (tanpa akun) selama server tidak memakai `REQUIRE_AUTH`. `npm run bots` memakai hello lama, jadi butuh server tanpa `REQUIRE_AUTH`.

### Kredit
Mobil di sinematik/layar masuk: *2015 Dodge Challenger* oleh Grzybek ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)), https://poly.pizza/m/1jB8I4t5w4.

## Pulau Polisi, jembatan & pengejaran polisi

- **Peta**: di luar tembok kota kini laut. Gerbang di tembok timur (jalan z=30) membuka ke **jembatan** 385 m (model *Elevated Road* oleh Jarlan Perez, CC BY 3.0, diulang 9 modul) menuju **Pulau Polisi** dengan Pos Polisi (garasi yang pintunya terbuka saat konvoi masuk). Konstanta & batas area sah ada di `shared/bridge.js` (server menolak posisi di luar kota/jembatan/pulau); jatuh ke laut = kembali ke gerbang.
- **Polisi** (`server/src/police.js`, dijalankan di SERVER): maksimal **4 mobil** di seluruh dunia (id snapshot 250–253). **Kota aman**: polisi hanya beraksi saat pemain ada di **jembatan atau Pulau Polisi**. Di sana, ngebut di atas **100 km/jam** selama 2,5 detik (kecepatan diukur server dari perpindahan nyata) → dikejar. Polisi muncul 150–280 m dari pemain di jalan jembatan/pulau, tetap di badan jalan, dan makin banyak pemain dikejar makin sedikit mobil per pengejaran (4 → 2+2 → ...). Keluar dari zona (kembali ke kota) mengakhiri pengejaran.
- **Semua pemain melihat siapa yang dikejar**: banner 🚨 di atas layar, label nama pemain berubah merah (🚨), tanda di daftar pemain dan minimap (lingkaran merah), mobil polisi bersirene berkedip, suara sirene mengikuti jarak.
- **Tertangkap**: ada polisi ≤ 14 m selama 1,2 detik, kecepatan berapa pun (ngebut di jembatan/pulau = tertangkap; polisi bisa menyusul sampai 173 km/jam dan menyudutkan di ujung pulau). **Lolos**: polisi tertinggal > 320 m selama 8 detik, tenang (di bawah 100 km/jam) 25 detik dengan polisi jauh, atau kembali ke kota. Setelah tertangkap/lolos ada kekebalan 60 detik. Peserta balapan tidak dikejar. Tertangkap tidak mengurangi koin.
- **Sinematik penangkapan** (hanya untuk yang ditangkap, `client/src/police/busted.js`): polisi mengepung mobil → konvoi (polisi di depan & belakang, mobil pemain di tengah) melaju lewat jembatan dan masuk garasi Pos Polisi → pemain dilepas di depan pos (server memberi izin teleport sekali) dan harus menyeberang kembali.
- **Kredit tambahan**: *Police Car* oleh Quaternius (CC0), *Elevated Road* oleh Jarlan Perez (CC BY 3.0) di `client/public/models/CREDITS.txt`.

### Misi "Kabur dari Pulau Polisi" & Skin Polisi
- **Penjara garasi**: setiap kali tertangkap (selama misi belum selesai) sinematik berakhir DI DALAM garasi Pos Polisi, pintu tertutup. Keluar = **tabrak pintu minimal 5 kali dengan kecepatan benturan minimal 7 km/jam** (tabrakan lebih pelan tidak dihitung). Tahap tersimpan di database (`police_stage`), jadi memutus koneksi tidak membebaskanmu.
- **Keluar & kabur**: pintu jebol → sinematik mobil keluar garasi → **pengejaran paksa**: harus menyeberangi jembatan sampai gerbang kota. Polisi muncul **di belakang** pemain (arah pulau) dan **lebih pelan** (maks 86 km/jam, percepatan lebih kecil) supaya misi lebih mudah; mereka **terus mengejar** walau pemain berhenti atau pelan, dan baru berhenti saat pemain tiba di kota (cutscene MISSION COMPLETE) atau menangkapnya.
- **Tertangkap lagi saat kabur**: **setengah koin disita** (dibulatkan ke bawah), sinematik berbeda (konvoi mengantar mobil kembali ke gerbang kota), misi gagal; tertangkap berikutnya mengulang dari penjara.
- **Lolos sampai kota**: polisi berhenti mengejar, sinematik MISSION COMPLETE (kabur di jembatan → slow-motion → mobil polisi di belakang meledak), hadiah **1.000 koin + Skin Polisi** (sekali).
- **Skin Polisi** (`shared/skins.js`): kosmetik untuk semua mobil (cat hitam, strip putih, lampu sirene biru/merah), dipakai/dilepas di lobi, terlihat oleh pemain lain. **Mobil berskin polisi tidak dikejar.** Pemain yang sudah menyelesaikan misi tetapi tidak memakai skin tetap bisa tertangkap: ada sinematik diantar kembali ke kota, tanpa denda dan tanpa misi.
- Server: `server/src/room.js` (tahap, tabrakan pintu divalidasi: dekat pintu, ≥ 7 km/jam, jeda ≥ 0,6 dtk), `auth/profile.js` (denda, hadiah, tahap), migrasi `003_police_quest.sql`. Klien: `client/src/police/{quest,scenes,busted}.js`, `fx/explosion.js`. PROTOCOL_VERSION 5.

### Misi "Tangkap Perampok" (setelah misi polisi selesai)
- **NPC polisi** (model *Male Officer*, J-Toastie, CC BY 3.0; perampok memakai model *Prisoner*, J-Toastie, CC BY 3.0) berdiri di tepi jalan dekat titik spawn; hanya terlihat oleh pemain yang sudah menyelesaikan misi polisi (punya Skin Polisi). Tekan **E** di dekatnya untuk bicara: terima misi, lihat kemajuan, ambil hadiah.
- **Tangkap minimal 10 perampok** dengan **menabraknya** (kecepatan ≥ 8 km/jam). Perampok (model *Prisoner*) berkeliaran di tepi jalan kota, berlari menjauh kalau didekati, dan **muncul satu per menit tanpa pemberitahuan** (hanya selama ada pemain bermisi aktif; maksimal 5 sekaligus; hilang sendiri setelah 5 menit). Semua pemain melihat perampok yang sama; hanya yang bermisi aktif yang bisa menangkap. Tabrakan diperiksa di SERVER dari jalur gerak mobil.
- **Setiap tangkapan ada sinematik**: perampok terpental (slow-motion), mobil polisi datang, petugas membangunkan dan menggiring perampok ke mobil, lalu pergi. Kemajuan tersimpan di database (`robber_stage`, `robbers_caught`).
- Setelah 10 tertangkap, temui polisi untuk **3.000 koin** (sekali). Server: `server/src/robbers.js` (RobberDirector), `room.js` (deteksi tabrak, terima/klaim dekat NPC), `auth/profile.js` (UPDATE atomik), migrasi `005_robber_quest.sql`. Klien: `client/src/npc/{human,officer,robbers}.js`, sinematik `police/scenes.js` (`startCatch`). PROTOCOL_VERSION 6.

### Misi "Nenek & Kucing" (setelah misi polisi DAN misi perampok selesai)
- **Nenek** (model *Generic Female*, J-Toastie, CC BY 3.0; rambut diwarnai uban saat dimuat) berdiri di tepi jalan dekat titik awal; muncul hanya setelah hadiah misi perampok diambil. Tekan **E** untuk bicara dan menerima misi.
- **Tahap 1, cari kucing**: kucing (*Cat*, Quaternius, CC0) tidur di tepi jalan di barat laut kota; HUD menunjukkan arah & jarak kasar, dan **peta mini** menampilkan penanda 🐈 oranye berdenyut (di luar jangkauan peta = panah di tepi peta). Dekati dengan kecepatan **di bawah 100 km/jam**: lebih cepat membuat kucing kaget dan kabur sebentar (bisa dicoba lagi). Cukup dekat dan pelan = sinematik kucing terbangun lalu kabur.
- **Tahap 2, cari lagi**: kucing ada di depan gedung Pos Polisi di Pulau Polisi. Ketemu = sinematik nenek mengejar kucing, lalu berterima kasih lewat tulisan.
- **Hadiah: mobil Ferrari F40** (*Ferrari F40*, PuKkBuMXDD, CC BY 3.0). Tidak dijual; hanya dari misi ini. Pakaian khusus: **tidak bisa memakai Skin Polisi** (memilih F40 melepas skin) dan **part toko/bengkel hanya menambah performa**: bentuk mobil dan efek visual knalpot/aksesoris tidak berubah (api knalpot dimatikan; tenaga, kecepatan, dan suara tetap mengikuti part).
- Server yang memutuskan semuanya: kucing "ketemu" diperiksa dari posisi & kecepatan pemain tiap tick; tahap dan hadiah memakai UPDATE atomik di Postgres (migrasi `006_granny_quest.sql`; F40 masuk garasi dalam UPDATE yang sama, tidak bisa terjadi dua kali). Kode: `shared/granny.js`, `server/src/room.js` (`tickGranny`), `auth/profile.js`; klien `client/src/npc/granny.js`, sinematik `police/scenes.js` (`startWake`, `startFinal`). PROTOCOL_VERSION 7.

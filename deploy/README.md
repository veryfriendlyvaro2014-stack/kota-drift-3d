# Infrastruktur VPS (tidak dideploy otomatis oleh CI)

CI hanya mengirim `client/dist`, `server/`, `shared/`, dan dependensi produksi. Berkas di VPS yang dimiliki root diatur manual:

| Berkas di VPS | Isi |
|---|---|
| `/opt/web/docker-compose.yml` (root, chmod 600) | layanan `web` (nginx), `game` (Node), `db` (Postgres 16). Berisi rahasia: `UNLOCK_CODES` dan password DB. **Jangan masuk repo.** |
| `/opt/web/pgdata/` | data Postgres (volume tetap, chmod 700) |
| `/opt/web/backups/` | hasil `pg_dump` harian, simpan 14 hari |
| `/opt/web/backup-db.sh` | salinan `deploy/backup-db.sh`; cron root `30 3 * * *` |

## Layanan db (di docker-compose.yml)
```yaml
  db:
    image: postgres:16-alpine
    container_name: kota-db
    restart: always
    environment:
      POSTGRES_USER: kota
      POSTGRES_PASSWORD: <acak, openssl rand -hex 24>
      POSTGRES_DB: kota
    command: ["postgres", "-c", "shared_buffers=64MB", "-c", "max_connections=30", "-c", "work_mem=4MB", "-c", "listen_addresses=*"]
    mem_limit: 384m
    pids_limit: 128
    cap_drop: [ALL]
    cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, SETGID, SETUID]
    security_opt: ["no-new-privileges:true"]
    volumes: ["./pgdata:/var/lib/postgresql/data"]
    healthcheck: { test: ["CMD-SHELL", "pg_isready -U kota -d kota"], interval: 10s, timeout: 3s, retries: 5 }
```
Port 5432 **tidak** dipublikasikan ke host; hanya container di jaringan compose (mis. `game`) yang bisa mengakses `db:5432`.
Layanan `game` mendapat `DATABASE_URL: postgres://kota:<password>@db:5432/kota`. Mengubah env butuh `docker compose up -d game` (recreate), bukan `docker restart`.

## Migrasi
`server/migrations/NNN_nama.sql` diterapkan otomatis saat server start (`server/src/db.js`), satu transaksi per berkas, tercatat di `schema_migrations`. Hanya boleh menambah (tes menolak DROP/TRUNCATE/DELETE).

## Backup & pemulihan
```bash
/opt/web/backup-db.sh                                  # backup manual
# pulihkan ke database kosong (uji dulu di database lain, mis. kota_restore):
docker exec kota-db psql -U kota -d kota -c 'CREATE DATABASE kota_restore'
gzip -dc /opt/web/backups/kota-YYYY-MM-DD-HHMM.sql.gz | docker exec -i kota-db psql -U kota -d kota_restore -v ON_ERROR_STOP=1 -q
```

## Health
`/ws/health` menyertakan `"db": "off" | "connecting" | "ok" | "down"`. Game tetap jalan walau DB `down` (multiplayer tidak bergantung pada DB); koneksi dicoba ulang tiap 5 detik.

## Environment container `game`
| Env | Fungsi |
|---|---|
| `DATABASE_URL` | `postgres://kota:<password>@db:5432/kota` (rahasia) |
| `REQUIRE_AUTH=1` | hanya pemain berakun yang boleh masuk room (aktifkan setelah klien v3 terdeploy) |
| `REQUIRE_VERIFIED=1` | beli & kode akses butuh email terverifikasi (aktifkan setelah SMTP berfungsi) |
| `PUBLIC_URL` | `https://kotadrift.biwebs.biz.id` (dipakai di tautan email) |
| `SMTP_URL`, `MAIL_FROM` | mis. `smtps://user:pass@smtp.brevo.com:465`, `Kota Drift <no-reply@kotadrift.biwebs.biz.id>`. Tanpa `SMTP_URL`, tautan email hanya dicatat di log server (`docker logs kota-game`) |
| `UNLOCK_CODES` | kode akses part bergerbang |

## HTTPS di origin
`web` melayani 80 dan 443. Sertifikat self-signed ada di `/opt/web/certs/` (`origin.crt`/`origin.key`, 10 tahun) dan di-mount ke `/etc/nginx/certs`.
- Cloudflare **Flexible**: CF -> VPS lewat HTTP port 80 (tidak terenkripsi).
- Cloudflare **Full**: CF -> VPS lewat HTTPS port 443, sertifikat self-signed diterima tanpa verifikasi (terenkripsi, tidak terautentikasi).
- Cloudflare **Full (strict)**: buat *Origin Certificate* di dashboard Cloudflare (SSL/TLS -> Origin Server), simpan sebagai `origin.crt`/`origin.key`, lalu `docker restart web`.
Tidak ada redirect http->https di nginx (menyebabkan loop pada Flexible); aktifkan *Always Use HTTPS* di Cloudflare.

## Mengaktifkan login wajib (urutan)
1. Deploy kode (klien v3 + server). 2. Tambah `REQUIRE_AUTH=1` ke compose, `docker compose up -d game` (recreate). 3. Cek `docker logs kota-game` memuat `wajib login: true`.
Bila perlu rollback cepat: hapus `REQUIRE_AUTH`, `docker compose up -d game`.

## Halaman status (Uptime Kuma) — status.biwebs.biz.id
- Container `kuma` (image `louislam/uptime-kuma:1`) ditambahkan di `/opt/web/docker-compose.yml` SERVER (file itu root-owned dan tidak ada di repo); data di `/opt/web/kuma` (SQLite, ikut dicadangkan bila folder itu dicadangkan).
- Nginx meneruskan `status.biwebs.biz.id` ke `kuma:3001` (server block di `nginx.conf` repo ini, dengan dukungan WebSocket). DNS: CNAME `status` -> `biwebs.biz.id` (proxied, Cloudflare).
- Akun admin dibuat sendiri oleh pemilik di halaman pertama kali dibuka; kata sandi tidak disimpan di repo/server oleh kami.

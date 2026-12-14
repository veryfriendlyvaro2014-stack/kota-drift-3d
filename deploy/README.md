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

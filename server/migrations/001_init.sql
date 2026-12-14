-- Skema awal akun & data pemain. Migrasi hanya boleh MENAMBAH (tes migrations.test.js menolak DROP/TRUNCATE/DELETE).

CREATE TABLE users (
  id            bigserial PRIMARY KEY,
  email         text NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
  password_hash text NOT NULL,                      -- scrypt: "scrypt$N$r$p$salt$hash" (diisi tahap auth)
  display_name  text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 16),
  email_verified boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

-- token sesi hanya disimpan dalam bentuk hash (SHA-256): isi tabel bocor tidak berarti sesi bisa dipakai
CREATE TABLE sessions (
  id         bigserial PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ip         text,
  user_agent text
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

-- verifikasi email & reset password (sekali pakai, berumur pendek)
CREATE TABLE email_tokens (
  id         bigserial PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('verify', 'reset')),
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
CREATE INDEX email_tokens_user_idx ON email_tokens (user_id, kind);

-- data game per pemain; bentuknya mengikuti shared/shop.js (createSave) dan shared/cars.js
CREATE TABLE profiles (
  user_id      bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  coins        bigint NOT NULL DEFAULT 100 CHECK (coins >= 0),
  total_earned bigint NOT NULL DEFAULT 0 CHECK (total_earned >= 0),
  cars         text[] NOT NULL DEFAULT ARRAY['kota'],
  car          text NOT NULL DEFAULT 'kota',
  owned_parts  text[] NOT NULL DEFAULT '{}',
  equipped     jsonb NOT NULL DEFAULT '{}'::jsonb,
  unlocked     text[] NOT NULL DEFAULT '{}',
  color        integer NOT NULL DEFAULT 0 CHECK (color >= 0),
  version      integer NOT NULL DEFAULT 0,          -- dinaikkan tiap perubahan: mencegah dua perubahan saling menimpa
  updated_at   timestamptz NOT NULL DEFAULT now()
);

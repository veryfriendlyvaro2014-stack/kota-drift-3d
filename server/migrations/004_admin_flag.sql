-- Akun admin (peralatan uji): koin tidak pernah habis (diisi ulang saat berubah). Diberikan hanya lewat kode admin di dalam garasi Pos Polisi.
ALTER TABLE profiles ADD COLUMN is_admin boolean NOT NULL DEFAULT false;

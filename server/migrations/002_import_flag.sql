-- Penanda impor data lokal (localStorage) sekali per akun
ALTER TABLE profiles ADD COLUMN imported_at timestamptz;

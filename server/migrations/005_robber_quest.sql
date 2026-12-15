-- Misi "Tangkap Perampok": tahap (aktif -> siap diklaim -> selesai) dan jumlah perampok tertangkap
ALTER TABLE profiles ADD COLUMN robber_stage text CHECK (robber_stage IS NULL OR robber_stage IN ('active', 'ready', 'done'));
ALTER TABLE profiles ADD COLUMN robbers_caught integer NOT NULL DEFAULT 0 CHECK (robbers_caught >= 0);

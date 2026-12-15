-- Misi "Nenek & Kucing": tahap (cari kucing -> kejar kucing ke Pulau Polisi -> selesai, hadiah mobil Ferrari F40)
ALTER TABLE profiles ADD COLUMN granny_stage text CHECK (granny_stage IS NULL OR granny_stage IN ('search', 'chase', 'done'));

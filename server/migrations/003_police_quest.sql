-- Misi Pulau Polisi: skin yang dimiliki/dipakai dan tahap misi (agar tidak bisa kabur dari penjara dengan memutus koneksi)
ALTER TABLE profiles ADD COLUMN skins text[] NOT NULL DEFAULT '{}';
ALTER TABLE profiles ADD COLUMN skin text;
ALTER TABLE profiles ADD COLUMN police_stage text CHECK (police_stage IS NULL OR police_stage IN ('jail', 'escape'));

// Pemanggil API akun/ekonomi. Tidak pernah melempar: selalu { ok, status, data } (status 0 = jaringan gagal).
export async function api(method, path, body) {
  try {
    const res = await fetch(`/api${path}`, {
      method, credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null; try { data = await res.json(); } catch { /* tanpa body */ }
    return { ok: res.ok, status: res.status, data: data || {} };
  } catch {
    return { ok: false, status: 0, data: { error: 'network' } };
  }
}

const TEXT = {
  network: 'Server tidak terjangkau. Periksa koneksi lalu coba lagi.',
  db_unavailable: 'Server sedang sibuk menyiapkan data. Coba lagi sebentar.',
  rate_limited: 'Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.',
  bad_credentials: 'Email atau password salah.',
  email_invalid: 'Format email tidak valid.',
  email_taken: 'Email ini sudah terdaftar. Coba masuk, atau atur ulang password.',
  name_invalid: 'Nama wajib diisi (maks 16 karakter).',
  password_short: 'Password minimal 8 karakter.',
  password_long: 'Password terlalu panjang (maks 128 karakter).',
  password_common: 'Password terlalu mudah ditebak. Pilih yang lain.',
  password_invalid: 'Password tidak valid.',
  token_invalid: 'Tautan tidak valid atau sudah kedaluwarsa. Minta tautan baru.',
  unauthorized: 'Sesi berakhir. Silakan masuk lagi.',
  verify_required: 'Verifikasi email dulu untuk melakukan ini. Cek kotak masukmu.',
  bad_origin: 'Permintaan ditolak.',
  bad_request: 'Permintaan tidak valid.',
  server_error: 'Terjadi kesalahan di server. Coba lagi.',
  invalid_code: 'Kode salah.',
  poor: 'Koin tidak cukup.', owned: 'Sudah dimiliki.', locked: 'Part ini butuh kode akses dulu.', notowned: 'Belum dimiliki.', unknown: 'Item tidak dikenal.', required: 'Slot ini wajib terisi.',
};
export const errText = (r) => TEXT[r?.data?.error] || (r?.status === 0 ? TEXT.network : 'Terjadi kesalahan. Coba lagi.');

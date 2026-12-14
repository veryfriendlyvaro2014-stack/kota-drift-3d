// Pengirim email. Dengan SMTP_URL (mis. smtps://user:pass@smtp.brevo.com:465) email sungguhan dikirim lewat nodemailer.
// Tanpa SMTP_URL: tautan hanya dicatat di log server (mode 'log'), supaya alur tetap bisa dicoba tanpa layanan email.
import nodemailer from 'nodemailer';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function createMailer({ smtpUrl = '', from = 'Kota Drift <no-reply@localhost>', publicUrl = 'http://localhost:5180', log = () => {}, transport = null } = {}) {
  const tx = transport || (smtpUrl ? nodemailer.createTransport(smtpUrl) : null);
  const base = publicUrl.replace(/\/+$/, '');
  async function send(to, subject, text, html) {
    if (!tx) { log(`[mail:log] ke=${to} subjek="${subject}"\n${text}`); return { mode: 'log' }; }
    await tx.sendMail({ from, to, subject, text, html });
    return { mode: 'smtp' };
  }
  const link = (q, token) => `${base}/?${q}=${encodeURIComponent(token)}`;
  return {
    mode: tx ? 'smtp' : 'log',
    link,
    sendVerify(to, name, token) {
      const url = link('verify', token);
      return send(to, 'Verifikasi email Kota Drift', `Halo ${name},\n\nKlik tautan ini untuk memverifikasi email kamu (berlaku 24 jam):\n${url}\n\nJika bukan kamu yang mendaftar, abaikan email ini.`,
        `<p>Halo ${esc(name)},</p><p><a href="${esc(url)}">Verifikasi email kamu</a> (berlaku 24 jam).</p><p>Jika bukan kamu yang mendaftar, abaikan email ini.</p>`);
    },
    sendReset(to, name, token) {
      const url = link('reset', token);
      return send(to, 'Atur ulang password Kota Drift', `Halo ${name},\n\nKlik tautan ini untuk membuat password baru (berlaku 1 jam):\n${url}\n\nJika bukan kamu yang meminta, abaikan email ini; password kamu tidak berubah.`,
        `<p>Halo ${esc(name)},</p><p><a href="${esc(url)}">Buat password baru</a> (berlaku 1 jam).</p><p>Jika bukan kamu yang meminta, abaikan email ini; password kamu tidak berubah.</p>`);
    },
  };
}

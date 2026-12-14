// HTTP API (Express): akun, sesi, verifikasi email, reset password. Dipasang di server yang sama dengan WebSocket game.
import express from 'express';
import { hashPassword, verifyPassword, DUMMY_HASH, newToken } from './auth/crypto.js';
import { RateLimiter } from './auth/limiter.js';
import { normalizeEmail, validEmail, checkPassword, cleanName } from './auth/validate.js';
import * as store from './auth/store.js';

export const COOKIE = 'kd_session';
const DAY = 24 * 3600 * 1000;

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
export const clientIp = (req) => {
  const f = req.headers['x-forwarded-for'];
  return (typeof f === 'string' && f.split(',')[0].trim()) || req.socket.remoteAddress || '?';
};
const publicUser = (u) => ({ id: Number(u.id), email: u.email, name: u.display_name, verified: !!u.email_verified });

export function createApi({ db, mailer, log = () => {}, sessionDays = 30, clock = Date.now, extend = null }) {
  const router = express.Router();
  const limits = {
    register: new RateLimiter({ max: 5, windowMs: 3600e3, clock }),            // per IP
    loginIp: new RateLimiter({ max: 20, windowMs: 10 * 60e3, clock }),         // percobaan gagal per IP
    loginEmail: new RateLimiter({ max: 6, windowMs: 15 * 60e3, clock }),       // percobaan gagal per email
    mail: new RateLimiter({ max: 3, windowMs: 3600e3, clock }),                // email verifikasi/reset per akun/alamat
    mailIp: new RateLimiter({ max: 10, windowMs: 3600e3, clock }),             // dan per IP
    token: new RateLimiter({ max: 20, windowMs: 3600e3, clock }),              // tebak token per IP
  };
  const sweep = setInterval(() => { for (const l of Object.values(limits)) l.sweep(); store.purgeExpired(db).catch(() => {}); }, 10 * 60e3); sweep.unref();

  router.use(express.json({ limit: '8kb' }));
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (db.status !== 'ok') return res.status(503).json({ error: 'db_unavailable' });
    // CSRF: browser selalu mengirim Origin pada POST lintas-situs; harus sama dengan host kita
    if (req.method !== 'GET' && req.headers.origin) {
      let host = ''; try { host = new URL(req.headers.origin).host; } catch { /* origin rusak */ }
      if (host !== req.headers.host) return res.status(403).json({ error: 'bad_origin' });
    }
    next();
  });

  const secure = (req) => req.headers['x-forwarded-proto'] === 'https';
  const setCookie = (req, res, token) => res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: secure(req), path: '/', maxAge: sessionDays * DAY });
  const clearCookie = (req, res) => res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: secure(req), path: '/' });
  async function startSession(req, res, userId) {
    const token = newToken();
    await store.createSession(db, userId, token, { days: sessionDays, ip: clientIp(req), ua: req.headers['user-agent'] });
    setCookie(req, res, token);
  }

  // muat sesi dari cookie -> req.auth = { user, sessionId, token } atau null
  router.use(async (req, res, next) => {
    req.auth = null;
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token && token.length < 100) {
      const s = await store.getSession(db, token);
      if (s) req.auth = { user: publicUser(s), userId: Number(s.id), sessionId: Number(s.session_id), token };
    }
    next();
  });
  const requireAuth = (req, res, next) => (req.auth ? next() : res.status(401).json({ error: 'unauthorized' }));

  /* ---------- daftar / masuk / keluar ---------- */
  router.post('/register', async (req, res) => {
    const ip = clientIp(req);
    if (!limits.register.allow(ip)) return res.status(429).json({ error: 'rate_limited' });
    const email = normalizeEmail(req.body?.email), name = cleanName(req.body?.name), password = req.body?.password;
    if (!validEmail(email)) return res.status(400).json({ error: 'email_invalid' });
    if (!name) return res.status(400).json({ error: 'name_invalid' });
    const pe = checkPassword(password, email);
    if (pe) return res.status(400).json({ error: pe });
    const user = await store.createUser(db, { email, passwordHash: await hashPassword(password), name });
    if (!user) return res.status(409).json({ error: 'email_taken' });
    log(`[auth] daftar #${user.id} dari ${ip}`);
    await sendVerification(user).catch((e) => log(`[auth] gagal kirim email verifikasi: ${e.message}`));
    await startSession(req, res, user.id);
    res.status(201).json({ user: publicUser(user) });
  });

  router.post('/login', async (req, res) => {
    const ip = clientIp(req), email = normalizeEmail(req.body?.email), password = req.body?.password;
    if (limits.loginIp.blocked(ip) || limits.loginEmail.blocked(email)) return res.status(429).json({ error: 'rate_limited' });
    if (typeof password !== 'string' || password.length > 128 || !validEmail(email)) return res.status(400).json({ error: 'bad_credentials' });
    const user = await store.findUserByEmail(db, email);
    const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);   // selalu menghitung hash: waktu sama untuk email tak dikenal
    if (!user || !ok) {
      limits.loginIp.allow(ip); limits.loginEmail.allow(email);   // hanya kegagalan yang dihitung
      return res.status(401).json({ error: 'bad_credentials' });
    }
    limits.loginEmail.reset(email);
    await store.touchLogin(db, user.id);
    await startSession(req, res, user.id);
    res.json({ user: publicUser(user) });
  });

  router.post('/logout', async (req, res) => {
    if (req.auth) await store.deleteSession(db, req.auth.token);
    clearCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/me', async (req, res) => {
    if (!req.auth) return res.status(401).json({ error: 'unauthorized' });
    const out = { user: req.auth.user };
    if (extend?.me) Object.assign(out, await extend.me(req.auth));
    res.json(out);
  });

  /* ---------- email: verifikasi & reset ---------- */
  async function sendVerification(user) {
    const token = newToken();
    await store.createEmailToken(db, user.id, 'verify', token, 24 * 60);
    await mailer.sendVerify(user.email, user.display_name, token);
  }

  router.post('/resend-verification', requireAuth, async (req, res) => {
    if (req.auth.user.verified) return res.json({ ok: true, already: true });
    if (!limits.mail.allow(`u${req.auth.userId}`) || !limits.mailIp.allow(clientIp(req))) return res.status(429).json({ error: 'rate_limited' });
    const u = await store.findUserById(db, req.auth.userId);
    await sendVerification(u).catch((e) => log(`[auth] gagal kirim email verifikasi: ${e.message}`));
    res.json({ ok: true });
  });

  router.post('/verify-email', async (req, res) => {
    if (!limits.token.allow(clientIp(req))) return res.status(429).json({ error: 'rate_limited' });
    const token = req.body?.token;
    const uid = typeof token === 'string' && token.length < 100 ? await store.consumeEmailToken(db, 'verify', token) : null;
    if (!uid) return res.status(400).json({ error: 'token_invalid' });
    await store.setVerified(db, uid);
    res.json({ ok: true });
  });

  router.post('/forgot', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const ip = clientIp(req);
    // jawaban selalu sama (tidak membocorkan apakah email terdaftar); pembatas tetap dihitung
    if (validEmail(email) && limits.mail.allow(`e${email}`) && limits.mailIp.allow(ip)) {
      const user = await store.findUserByEmail(db, email);
      if (user) {
        const token = newToken();
        await store.createEmailToken(db, user.id, 'reset', token, 60);
        mailer.sendReset(user.email, user.display_name, token).catch((e) => log(`[auth] gagal kirim email reset: ${e.message}`));
      }
    }
    res.json({ ok: true });
  });

  router.post('/reset', async (req, res) => {
    if (!limits.token.allow(clientIp(req))) return res.status(429).json({ error: 'rate_limited' });
    const { token, password } = req.body || {};
    const pe = checkPassword(password);
    if (pe) return res.status(400).json({ error: pe });
    const uid = typeof token === 'string' && token.length < 100 ? await store.consumeEmailToken(db, 'reset', token) : null;
    if (!uid) return res.status(400).json({ error: 'token_invalid' });
    await store.setPassword(db, uid, await hashPassword(password));
    await store.setVerified(db, uid);               // bisa menerima email reset = memegang kotak masuknya
    await store.deleteUserSessions(db, uid);        // semua perangkat harus masuk ulang
    log(`[auth] reset password #${uid}`);
    res.json({ ok: true });
  });

  /* ---------- akun ---------- */
  router.post('/password', requireAuth, async (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    const u = await store.findUserById(db, req.auth.userId);
    if (typeof oldPassword !== 'string' || !(await verifyPassword(oldPassword, u.password_hash))) return res.status(401).json({ error: 'bad_credentials' });
    const pe = checkPassword(newPassword, u.email);
    if (pe) return res.status(400).json({ error: pe });
    await store.setPassword(db, u.id, await hashPassword(newPassword));
    await store.deleteUserSessions(db, u.id, req.auth.sessionId);   // perangkat lain keluar, sesi ini tetap
    res.json({ ok: true });
  });

  router.patch('/account', requireAuth, async (req, res) => {
    const name = cleanName(req.body?.name);
    if (!name) return res.status(400).json({ error: 'name_invalid' });
    await store.setName(db, req.auth.userId, name);
    res.json({ user: { ...req.auth.user, name } });
  });

  if (extend?.routes) extend.routes(router, { requireAuth, limits, clientIp });

  // error terakhir: jangan bocorkan detail ke klien
  router.use((err, req, res, next) => {   // eslint-disable-line no-unused-vars
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') return res.status(400).json({ error: 'bad_request' });
    log(`[api] error ${req.method} ${req.path}: ${err?.stack || err}`);
    res.status(500).json({ error: 'server_error' });
  });
  router.close = () => clearInterval(sweep);
  return router;
}

// aplikasi lengkap: /api/* + health
export function createApp({ db, mailer, log, health, ...rest }) {
  const app = express();
  app.disable('x-powered-by');
  app.get(['/health', '/ws/health'], (req, res) => res.set('Cache-Control', 'no-store').json(health()));
  const api = createApi({ db, mailer, log, ...rest });
  app.use('/api', api);
  app.use((req, res) => res.status(404).end());
  app.close = api.close;
  return app;
}

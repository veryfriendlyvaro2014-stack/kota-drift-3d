// Endpoint ekonomi & profil (di bawah /api): semua perubahan koin/mobil/part terjadi di SERVER, bukan di client.
import { buy, equip, unlock, ITEM_BY_ID } from '../../shared/shop.js';
import { buyCar, selectCar } from '../../shared/cars.js';
import { selectSkin } from '../../shared/skins.js';
import * as profile from './auth/profile.js';

export function createEconomy({ db, unlockBook, unlockLimit, tickets, requireVerified = false, log = () => {} }) {
  const wire = (r) => ({ save: r.save, color: r.color });
  const needVerified = (req, res) => {
    if (requireVerified && !req.auth.user.verified) { res.status(403).json({ error: 'verify_required' }); return true; }
    return false;
  };
  const reply = (res, r, extra = {}) => (r.ok ? res.json({ ok: true, save: r.save, ...extra }) : res.status(400).json({ error: r.reason || 'failed', need: r.need, save: r.save }));
  const str = (v) => (typeof v === 'string' && v.length < 40 ? v : '');

  return {
    // disisipkan ke GET /api/me
    async me(auth) {
      const p = await profile.getProfile(db, auth.userId);
      return p ? { profile: p.save, color: p.color, imported: p.imported, robber: p.robber, granny: p.granny } : {};
    },
    // diterima juga oleh Room (koin dari ngebut / balapan)
    credit: (userId, n) => profile.credit(db, userId, n),
    adminGrant: (userId) => profile.adminGrant(db, userId),
    granny: {
      accept: (userId) => profile.grannyAccept(db, userId),
      found: (userId) => profile.grannyFound(db, userId),
      complete: (userId) => profile.grannyComplete(db, userId),
    },
    robber: {
      accept: (userId) => profile.robberAccept(db, userId),
      caught: (userId) => profile.robberCaught(db, userId),
      claim: (userId) => profile.robberClaim(db, userId),
    },
    // misi Pulau Polisi (dipakai Room)
    quest: {
      setStage: (userId, stage) => profile.setStage(db, userId, stage),
      fine: (userId) => profile.fine(db, userId),
      complete: (userId) => profile.completeQuest(db, userId),
    },
    routes(router, { requireAuth, clientIp }) {
      router.post('/shop/buy', requireAuth, async (req, res) => {
        if (needVerified(req, res)) return;
        const id = str(req.body?.id);
        reply(res, await profile.mutate(db, req.auth.userId, (s) => buy(s, id)));
      });
      router.post('/shop/equip', requireAuth, async (req, res) => {
        const slot = str(req.body?.slot), id = req.body?.id === null ? null : str(req.body?.id);
        reply(res, await profile.mutate(db, req.auth.userId, (s) => equip(s, slot, id)));
      });
      router.post('/cars/buy', requireAuth, async (req, res) => {
        if (needVerified(req, res)) return;
        const id = str(req.body?.id);
        reply(res, await profile.mutate(db, req.auth.userId, (s) => buyCar(s, id)));
      });
      router.post('/cars/select', requireAuth, async (req, res) => {
        const id = str(req.body?.id);
        reply(res, await profile.mutate(db, req.auth.userId, (s) => selectCar(s, id)));
      });
      // kode akses part bergerbang (Knalpot Tank): kode hanya ada di konfigurasi server; hasilnya dicatat di akun
      router.post('/shop/unlock', requireAuth, async (req, res) => {
        if (needVerified(req, res)) return;
        // dibatasi per akun DAN per IP (ganti IP tidak membuka batas akun; ganti akun tidak membuka batas IP)
        if (!unlockLimit.allow(`u${req.auth.userId}`, Date.now()) || !unlockLimit.allow(`ip${clientIp(req)}`, Date.now())) return res.status(429).json({ error: 'rate_limited' });
        const item = unlockBook.check(str(req.body?.code));
        if (!item || !ITEM_BY_ID[item]) { log(`[unlock] gagal akun #${req.auth.userId}`); return res.status(400).json({ error: 'invalid_code' }); }
        log(`[unlock] ${item} akun #${req.auth.userId}`);   // kode tidak dicatat
        reply(res, await profile.mutate(db, req.auth.userId, (s) => unlock(s, item)), { item });
      });
      router.post('/skin', requireAuth, async (req, res) => {   // pakai / lepas skin (null)
        const id = req.body?.skin === null ? null : str(req.body?.skin);
        reply(res, await profile.mutate(db, req.auth.userId, (s) => selectSkin(s, id)));
      });
      router.patch('/profile', requireAuth, async (req, res) => {
        if (!(await profile.setColor(db, req.auth.userId, req.body?.color))) return res.status(400).json({ error: 'color_invalid' });
        res.json({ ok: true, color: req.body.color });
      });
      router.post('/import', requireAuth, async (req, res) => {
        if (!req.body || typeof req.body.save !== 'object') return res.status(400).json({ error: 'bad_request' });
        const r = await profile.importLocal(db, req.auth.userId, req.body.save);
        if (!r.ok) return res.status(r.reason === 'already' ? 409 : 400).json({ error: r.reason });
        log(`[import] akun #${req.auth.userId} koin=${r.save.coins} refund=${r.refund}`);
        res.json({ ok: true, save: r.save, refund: r.refund });
      });
      // tiket sekali pakai untuk membuka WebSocket game (cookie tidak ikut ke WebSocket lintas-proses/proxy dengan andal)
      router.post('/ws-ticket', requireAuth, async (req, res) => {
        const p = await profile.getProfile(db, req.auth.userId);
        if (!p) return res.status(400).json({ error: 'no_profile' });
        res.json({ ticket: tickets.issue({ userId: req.auth.userId, name: req.auth.user.name, color: p.color, car: p.save.car, skin: p.save.skin, stage: p.stage, done: p.save.skins.includes('police'), rq: p.robber.stage, rn: p.robber.n, gq: p.granny.stage }) });
      });
    },
  };
}

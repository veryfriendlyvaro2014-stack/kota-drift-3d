// Profil game di Postgres. Aturan (beli, pasang, buka kunci, stat) SELALU memakai fungsi bersama shared/shop.js & shared/cars.js
// yang sama dengan client, jadi server dan client tidak bisa berbeda pendapat; yang berbeda hanya: server yang memegang datanya.
import { sanitizeSave, ITEM_BY_ID, SLOTS, ITEMS } from '../../../shared/shop.js';
import { CARS } from '../../../shared/cars.js';
import { SKINS } from '../../../shared/skins.js';
import { CAR_COLORS } from '../../../shared/constants.js';
import { grantSkin } from '../../../shared/skins.js';
import { QUEST } from '../../../shared/bridge.js';

export const IMPORT_MAX_COINS = 100_000;
export const ADMIN_COINS = 1_000_000_000;   // batas atas koin di sistem (sanitizeSave): praktis tak terbatas

export function rowToSave(r) {
  return sanitizeSave({ v: 2, coins: Number(r.coins), total: Number(r.total_earned), owned: r.owned_parts, equipped: r.equipped, unlocked: r.unlocked, cars: r.cars, car: r.car, skins: r.skins, skin: r.skin });
}
const saveToParams = (s) => [s.coins, s.total, s.cars, s.car, s.owned, JSON.stringify(s.equipped), s.unlocked, s.skins, s.skin];

export async function getProfile(db, userId) {
  const { rows } = await db.query('SELECT * FROM profiles WHERE user_id = $1', [userId]);
  return rows[0] ? { save: rowToSave(rows[0]), color: rows[0].color, imported: !!rows[0].imported_at, stage: rows[0].police_stage || null } : null;
}

// Ubah profil secara atomik: baris dikunci (FOR UPDATE), fn(save) memutasi memakai fungsi shared dan mengembalikan {ok,...};
// hanya bila ok, perubahan disimpan. Dua permintaan bersamaan (mis. beli ganda) diserialkan oleh kunci baris.
export async function mutate(db, userId, fn) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM profiles WHERE user_id = $1 FOR UPDATE', [userId]);
    if (!rows[0]) { await client.query('ROLLBACK'); return { ok: false, reason: 'no_profile' }; }
    const save = rowToSave(rows[0]);
    const r = fn(save);
    if (r && r.ok) {
      if (rows[0].is_admin) save.coins = ADMIN_COINS;   // akun admin: koin tak terbatas (diisi ulang tiap perubahan; denda & belanja tidak berpengaruh)
      await client.query(
        'UPDATE profiles SET coins=$2, total_earned=$3, cars=$4, car=$5, owned_parts=$6, equipped=$7::jsonb, unlocked=$8, skins=$9, skin=$10, version=version+1, updated_at=now() WHERE user_id=$1',
        [userId, ...saveToParams(save)]);
      await client.query('COMMIT');
      return { ...r, save };
    }
    await client.query('ROLLBACK');
    return { ...(r || { ok: false, reason: 'unknown' }), save };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

// koin masuk dari server (ngebut / hadiah balapan). Satu UPDATE atomik; mengembalikan saldo baru atau null.
export async function credit(db, userId, amount) {
  const n = Math.floor(amount);
  if (!(n > 0) || !Number.isSafeInteger(n)) return null;
  const { rows } = await db.query('UPDATE profiles SET coins = coins + $2, total_earned = total_earned + $2, version = version + 1, updated_at = now() WHERE user_id = $1 RETURNING coins', [userId, n]);
  return rows[0] ? Number(rows[0].coins) : null;
}

export async function setColor(db, userId, color) {
  if (!Number.isInteger(color) || color < 0 || color >= CAR_COLORS.length) return false;
  await db.query('UPDATE profiles SET color = $2 WHERE user_id = $1', [userId, color]);
  return true;
}

// Impor sekali dari localStorage lama. Data klien tidak bisa dipercaya, jadi:
//  - disanitasi (id tak dikenal dibuang), kode akses (`unlocked`) TIDAK diimpor, part bergerbang tidak diimpor (harganya dikembalikan sebagai koin),
//  - koin dibatasi IMPORT_MAX_COINS; hanya menambah (union) ke profil yang ada, tidak pernah mengurangi.
export async function importLocal(db, userId, raw) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM profiles WHERE user_id = $1 FOR UPDATE', [userId]);
    if (!rows[0]) { await client.query('ROLLBACK'); return { ok: false, reason: 'no_profile' }; }
    if (rows[0].imported_at) { await client.query('ROLLBACK'); return { ok: false, reason: 'already' }; }
    const cur = rowToSave(rows[0]), inc = sanitizeSave(raw);
    let refund = 0;
    const owned = new Set(cur.owned);
    for (const id of inc.owned) { if (ITEM_BY_ID[id].gated) refund += ITEM_BY_ID[id].price; else owned.add(id); }
    const cars = new Set([...cur.cars, ...inc.cars]);
    const equipped = { ...cur.equipped };
    for (const s of SLOTS) { const id = inc.equipped[s.id]; if (id === null ? s.stock === null : owned.has(id) && !ITEM_BY_ID[id].gated) equipped[s.id] = id; }
    const out = {
      ...cur, owned: [...owned], cars: [...cars], equipped,
      car: cars.has(inc.car) ? inc.car : cur.car,
      coins: Math.max(cur.coins, Math.min(inc.coins + refund, IMPORT_MAX_COINS)),
      total: Math.max(cur.total, Math.min(inc.total, IMPORT_MAX_COINS * 10)),
    };
    const clean = sanitizeSave({ ...out, v: 2 });
    await client.query(
      'UPDATE profiles SET coins=$2, total_earned=$3, cars=$4, car=$5, owned_parts=$6, equipped=$7::jsonb, unlocked=$8, skins=$9, skin=$10, imported_at=now(), version=version+1, updated_at=now() WHERE user_id=$1',
      [userId, ...saveToParams(clean)]);
    await client.query('COMMIT');
    return { ok: true, save: clean, refund };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

/* ---------------- misi Pulau Polisi ---------------- */
// tahap misi tersimpan di DB supaya memutus koneksi tidak membebaskan dari penjara garasi: null | 'jail' | 'escape'
export async function setStage(db, userId, stage) {
  if (stage !== null && stage !== 'jail' && stage !== 'escape') return false;
  await db.query('UPDATE profiles SET police_stage = $2 WHERE user_id = $1', [userId, stage]);
  return true;
}
// tertangkap lagi saat kabur: koin dipotong setengah (dibulatkan ke bawah). Mengembalikan { fine, coins } atau null.
export async function fine(db, userId) {
  const r = await mutate(db, userId, (s) => { const f = Math.floor(s.coins / 2); s.coins -= f; return { ok: true, fine: f }; });
  return r.ok ? { fine: r.fine, coins: r.save.coins, save: r.save } : null;
}
// misi selesai: hadiah koin + Skin Polisi, tahap dihapus. Idempotent untuk skin; koin hanya diberikan bila skin belum dimiliki.
export async function completeQuest(db, userId) {
  let first = false;
  const r = await mutate(db, userId, (s) => {
    first = !s.skins.includes(QUEST.REWARD_SKIN);
    grantSkin(s, QUEST.REWARD_SKIN);
    if (first) { s.coins += QUEST.REWARD_COINS; s.total += QUEST.REWARD_COINS; }
    return { ok: true };
  });
  if (!r.ok) return null;
  await setStage(db, userId, null);
  return { first, coins: r.save.coins, save: r.save };
}

// Peralatan uji untuk admin (kode admin benar): semua mobil, semua part (termasuk yang bergerbang), semua skin, dan KOIN TAK TERBATAS
// (akun ditandai is_admin: saldo selalu diisi penuh setiap ada perubahan).
export async function adminGrant(db, userId) {
  const r = await mutate(db, userId, (s) => {
    for (const c of CARS) if (!s.cars.includes(c.id)) s.cars.push(c.id);
    for (const it of ITEMS) { if (!s.owned.includes(it.id)) s.owned.push(it.id); if (it.gated && !s.unlocked.includes(it.id)) s.unlocked.push(it.id); }
    for (const k of SKINS) if (!s.skins.includes(k.id)) s.skins.push(k.id);
    s.coins = ADMIN_COINS;
    return { ok: true };
  });
  if (!r.ok) return null;
  await db.query('UPDATE profiles SET is_admin = true WHERE user_id = $1', [userId]);
  return r.save;
}

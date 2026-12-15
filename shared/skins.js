// Skin mobil (kosmetik, berlaku untuk SEMUA mobil). Skin Polisi didapat dengan menyelesaikan misi kabur dari Pulau Polisi.
// Memakai skin polisi = mobil tidak dikejar polisi (disangka mobil dinas). Logika murni; dites di skins.test.js.

export const SKINS = [
  { id: 'police', name: 'Skin Polisi', desc: 'Livery hitam-putih dengan lampu sirene. Polisi tidak mengejar mobil berskin ini.' },
];
export const SKIN_BY_ID = Object.fromEntries(SKINS.map((s) => [s.id, s]));
export const ownsSkin = (save, id) => save.skins.includes(id);

export function grantSkin(save, id) {
  if (!SKIN_BY_ID[id]) return { ok: false, reason: 'unknown' };
  if (!save.skins.includes(id)) save.skins.push(id);
  return { ok: true };
}
// id = null melepas skin
export function selectSkin(save, id) {
  if (id === null) { save.skin = null; return { ok: true }; }
  if (!SKIN_BY_ID[id]) return { ok: false, reason: 'unknown' };
  if (!ownsSkin(save, id)) return { ok: false, reason: 'notowned' };
  save.skin = id;
  return { ok: true };
}
export function sanitizeSkins(raw) {
  const skins = Array.isArray(raw?.skins) ? [...new Set(raw.skins.filter((id) => typeof id === 'string' && SKIN_BY_ID[id]))] : [];
  const skin = typeof raw?.skin === 'string' && skins.includes(raw.skin) ? raw.skin : null;
  return { skins, skin };
}

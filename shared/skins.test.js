import test from 'node:test';
import assert from 'node:assert/strict';
import { SKINS, grantSkin, selectSkin, ownsSkin, sanitizeSkins } from './skins.js';
import { createSave, sanitizeSave } from './shop.js';
import { QUEST, nearDoor, STATION, inChaseZone } from './bridge.js';

test('save baru: tanpa skin; skin hanya bisa dipakai bila dimiliki', () => {
  const s = createSave();
  assert.deepEqual([s.skins, s.skin], [[], null]);
  assert.equal(selectSkin(s, 'police').reason, 'notowned'); assert.equal(selectSkin(s, 'x').reason, 'unknown');
  assert.equal(grantSkin(s, 'police').ok, true); grantSkin(s, 'police'); assert.deepEqual(s.skins, ['police'], 'tidak ganda');
  assert.equal(grantSkin(s, 'x').reason, 'unknown');
  assert.equal(selectSkin(s, 'police').ok, true); assert.equal(s.skin, 'police');
  assert.equal(selectSkin(s, null).ok, true); assert.equal(s.skin, null); assert.ok(ownsSkin(s, 'police'));
});

test('sanitize: skin tak dikenal dibuang; skin terpasang harus dimiliki; save lama otomatis valid', () => {
  assert.deepEqual(sanitizeSkins({ skins: ['police', 'x', 5, 'police'], skin: 'police' }), { skins: ['police'], skin: 'police' });
  assert.deepEqual(sanitizeSkins({ skins: [], skin: 'police' }), { skins: [], skin: null });
  assert.deepEqual(sanitizeSkins(null), { skins: [], skin: null });
  const s = sanitizeSave({ v: 2, coins: 5, skins: ['police'], skin: 'police' }); assert.equal(s.skin, 'police');
  assert.deepEqual(sanitizeSave({ v: 2, coins: 5 }).skins, []);
  assert.equal(SKINS.length, 1);
});

test('konstanta misi: 5 tabrakan >= 7 km/jam, hadiah 1000 + skin polisi; titik penting masuk akal', () => {
  assert.equal(QUEST.DOOR_HITS, 5); assert.equal(QUEST.DOOR_MIN_KMH, 7); assert.equal(QUEST.REWARD_COINS, 1000); assert.equal(QUEST.REWARD_SKIN, 'police');
  assert.ok(nearDoor(QUEST.JAIL.x, QUEST.DOOR_Z - 3), 'dekat pintu dari dalam');
  assert.ok(!nearDoor(QUEST.JAIL.x, QUEST.JAIL.z), 'posisi penjara jauh dari pintu (ada ruang melaju)');
  assert.ok(!nearDoor(STATION.X + 40, QUEST.DOOR_Z - 3));
  assert.ok(QUEST.DOOR_Z - QUEST.JAIL.z >= 15, 'ruang ancang cukup');
  assert.ok(inChaseZone(QUEST.EXIT.x, QUEST.EXIT.z) && !inChaseZone(QUEST.CITY.x, QUEST.CITY.z), 'EXIT di zona polisi, CITY di kota');
  assert.ok(QUEST.WIN_X < QUEST.EXIT.x && QUEST.CITY.x < QUEST.WIN_X + 1000);
});

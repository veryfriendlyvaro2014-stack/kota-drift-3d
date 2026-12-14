import { net, on, connect, join, sendCar, serverNow } from './client.js';
import * as propSync from './propSync.js';
import { RemoteCar } from '../car/remoteCar.js';
import { getNetState, placeCar } from '../car/localCar.js';
import { CAR_SEND_HZ, INTERP_DELAY_MS, SPAWNS } from '../../../shared/constants.js';

export const remotes = new Map();          // id → RemoteCar
export const roster = new Map();           // id → { id, name, color, ping, me }
const listeners = [];
export const onRoster = (fn) => listeners.push(fn);
const rosterChanged = () => listeners.forEach((fn) => fn());
const toastFns = [];
export const onToast = (fn) => toastFns.push(fn);
const toast = (msg) => toastFns.forEach((fn) => fn(msg));
export const refreshRoster = () => rosterChanged();
export const say = toast;

let spawned = false, profile = null;

function addRemote(p) {
  if (remotes.has(p.id)) return;
  remotes.set(p.id, new RemoteCar(p));
  roster.set(p.id, { id: p.id, name: p.name, color: p.color, car: p.car, ping: 0, me: false });
}

function removeRemote(id) {
  const r = remotes.get(id);
  if (r) { r.dispose(); remotes.delete(id); }
  roster.delete(id);
}

function clearRemotes() {
  for (const id of [...remotes.keys()]) removeRemote(id);
  roster.clear();
}

on('welcome', (m) => {
  clearRemotes();
  roster.set(m.id, { id: m.id, name: profile.name, color: profile.color, ping: 0, me: true });
  for (const p of m.players) addRemote(p);
  propSync.onWelcome(m.props);
  if (!spawned) {
    spawned = true;
    const [x, z, yaw] = SPAWNS[m.slot];
    placeCar(x, z, yaw);
  }
  rosterChanged();
});
on('join', (m) => { addRemote(m.p); rosterChanged(); toast(`${m.p.name} masuk`); });
on('leave', (m) => { const r = roster.get(m.id); removeRemote(m.id); rosterChanged(); if (r) toast(`${r.name} keluar`); });
on('car', (id, t, s) => { const r = remotes.get(id); if (r) r.push(t, s); });
on('prop', (t, s) => propSync.onPropState(t, s));
on('own', (m) => propSync.onOwn(m));
on('pings', (m) => { for (const [id, ping] of m.p) { const r = roster.get(id); if (r) r.ping = ping; } rosterChanged(); });
on('disconnected', () => { clearRemotes(); propSync.reset(); rosterChanged(); toast('Koneksi ke server terputus, mencoba lagi…'); });

export function startNetwork() { connect(); }

export function joinGame(p) { profile = p; join(p); }

let carAcc = 0;
const st = {};
export function updateNet(dt) {
  if (!net.joined) return;
  const rt = serverNow() - INTERP_DELAY_MS;
  for (const r of remotes.values()) r.update(rt, dt);
  propSync.update(rt, dt);
  carAcc += dt;
  if (carAcc >= 1 / CAR_SEND_HZ) { carAcc %= 1 / CAR_SEND_HZ; sendCar(getNetState(st)); }
}

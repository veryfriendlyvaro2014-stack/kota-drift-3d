import { PROTOCOL_VERSION, PING_INTERVAL_MS } from '../../../shared/constants.js';
import { decodeSnapshot, encodeCarMsg, encodePropsMsg } from '../../../shared/protocol.js';
import { logError, logWarn, logInfo, probeServer } from '../core/errorlog.js';
import { api } from '../auth/api.js';

// default: server di host yang sama (/ws diproxy Vite saat dev, nginx saat produksi)
const WS_URL = import.meta.env.VITE_WS_URL || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

export const net = {
  status: 'connecting',   // connecting | online | offline
  joined: false, id: 0,
  online: 0, max: 0,
  rtt: 0, offset: 0, wallOffset: 0,      // offset: waktu server − performance.now()
  reject: null,           // 'full' | 'version' | 'kicked' | 'auth' | null
};

const handlers = new Map();
export function on(type, fn) { if (!handlers.has(type)) handlers.set(type, []); handlers.get(type).push(fn); }
function emit(type, ...args) { for (const fn of handlers.get(type) || []) fn(...args); }

let ws = null, retry = 0, pingTimer = 0, profile = null, wantJoin = false, gotPong = false;
let connectAt = 0, failCount = 0, everOnline = false;

export const serverNow = () => performance.now() + net.offset;
// jam dinding SERVER (ms epoch): siklus pagi/siang/malam memakainya supaya semua pemain sama walau jam HP/PC mereka berbeda
export const serverWall = () => Date.now() + net.wallOffset;
const isOpen = () => ws && ws.readyState === WebSocket.OPEN;

export function connect() {
  net.status = 'connecting'; emit('status');
  connectAt = performance.now();
  try { ws = new WebSocket(WS_URL); } catch (e) { logError('net', `WebSocket tidak bisa dibuat: ${e && e.message}`, { data: { url: WS_URL } }); scheduleReconnect(); return; }
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => {
    if (failCount) logInfo('net', 'WebSocket tersambung kembali', { data: { gagalSebelumnya: failCount, ms: Math.round(performance.now() - connectAt) } });
    failCount = 0; everOnline = true;
    retry = 0; gotPong = false; net.status = 'online'; emit('status');
    ping(); pingTimer = setInterval(ping, PING_INTERVAL_MS);
    if (wantJoin) sendHello();
  };
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') { decodeSnapshot(e.data, onCar, onProp); return; }
    let m; try { m = JSON.parse(e.data); } catch { return; }
    onJson(m);
  };
  ws.onclose = (e) => {
    clearInterval(pingTimer);
    const was = net.joined;
    reportClose(e, was);
    net.joined = false; net.id = 0; net.status = 'offline'; net.online = 0;
    if (was) emit('disconnected');
    emit('status');
    scheduleReconnect();
  };
  ws.onerror = () => {};
}

// Catat pemutusan/kegagalan koneksi. Kegagalan beruntun tidak membanjiri log: percobaan pertama
// dan tiap kelipatan 5 saja yang dicatat (sisanya dihitung oleh dedup), plus diagnosa penyebab.
function reportClose(e, was) {
  failCount++;
  const code = e && e.code, reason = (e && e.reason) || '-';
  const data = { url: WS_URL, kode: code, alasan: reason, bersih: !!(e && e.wasClean), percobaan: failCount, pernahOnline: everOnline, ms: Math.round(performance.now() - connectAt) };
  if (was) { logWarn('net', `koneksi ke game server terputus (kode ${code})`, { data }); probeServer(WS_URL); return; }
  if (failCount === 1 || failCount % 5 === 0) {
    logError('net', `server tidak terjangkau: WebSocket gagal tersambung (kode ${code})`, { data });
    probeServer(WS_URL);
  }
}

function scheduleReconnect() { setTimeout(connect, Math.min(15000, 1000 * 2 ** retry++)); }

function onCar(id, t, s) { if (id !== net.id) emit('car', id, t, s); }
function onProp(t, s) { emit('prop', t, s); }

function onJson(m) {
  switch (m.t) {
    case 'info':
      net.online = m.n; net.max = m.max; emit('status');
      if (wantJoin && !net.joined && net.reject === 'full' && m.n < m.max) sendHello();
      return;
    case 'welcome':
      net.joined = true; net.id = m.id; net.reject = null; net.online = m.players.length + 1;
      if (!gotPong) net.offset = m.s - performance.now();
      if (Number.isFinite(m.w)) net.wallOffset = m.w - Date.now();
      emit('welcome', m); emit('status');
      return;
    case 'reject':
      net.reject = m.reason; emit('status');
      return;
    case 'kicked':
      net.reject = 'kicked'; wantJoin = false; emit('status');
      return;
    case 'pong': {
      const t = performance.now(), rtt = t - m.c, off = m.s + rtt / 2 - t;
      net.offset = gotPong ? net.offset + (off - net.offset) * 0.2 : off;
      net.rtt = gotPong ? net.rtt + (rtt - net.rtt) * 0.3 : rtt;
      if (Number.isFinite(m.w)) { const wo = m.w + rtt / 2 - Date.now(); net.wallOffset = gotPong ? net.wallOffset + (wo - net.wallOffset) * 0.2 : wo; }
      gotPong = true;
      return;
    }
    case 'join': case 'leave': case 'own': case 'pings': case 'race': case 'unlock': case 'coins': case 'police': case 'admin': case 'robber': case 'granny':
      emit(m.t, m);
  }
}

function ping() { sendJson({ t: 'ping', c: performance.now(), r: Math.round(net.rtt) }); }
// hello membawa TIKET sekali pakai dari server (cookie sesi -> /api/ws-ticket); nama/warna/mobil diambil server dari akun.
// Tanpa API akun (dev tanpa database: 404/503) jatuh ke hello lama supaya server lokal tetap bisa dicoba.
let helloBusy = false;
async function sendHello() {
  if (helloBusy) return;
  helloBusy = true;
  const r = await api('POST', '/ws-ticket');
  helloBusy = false;
  if (!isOpen()) return;
  if (r.ok) { sendJson({ t: 'hello', v: PROTOCOL_VERSION, ticket: r.data.ticket }); return; }
  if (r.status === 401) { net.reject = 'auth'; wantJoin = false; emit('status'); emit('auth-lost'); return; }
  if (r.status === 404 || r.status === 503) { sendJson({ t: 'hello', v: PROTOCOL_VERSION, name: profile.name, color: profile.color, car: profile.car }); return; }
  logWarn('net', 'gagal mengambil tiket WebSocket', { data: { status: r.status } });
}

// dipanggil saat MULAI; bila server belum tersambung, hello dikirim begitu koneksi terbuka
export function join(p) {
  profile = p; wantJoin = true;
  if (isOpen()) sendHello();
}

export function sendJson(o) { if (isOpen()) ws.send(JSON.stringify(o)); }
export function sendCar(state) { if (isOpen() && net.joined) ws.send(encodeCarMsg(state)); }
export function sendProps(list) { if (isOpen() && net.joined && list.length) ws.send(encodePropsMsg(list)); }

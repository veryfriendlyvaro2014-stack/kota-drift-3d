import http from 'node:http';
import { WebSocketServer } from 'ws';
import { Room } from './room.js';
import { createDb } from './db.js';
import { createApp } from './api.js';
import { createMailer } from './auth/mailer.js';
import { MAX_PLAYERS, PROTOCOL_VERSION } from '../../shared/constants.js';

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST; // kosong = semua alamat IPv4 & IPv6
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// error yang lolos dicatat (docker logs) lalu proses keluar supaya di-restart oleh supervisor/Docker
const fatal = (kind) => (err) => { console.error(new Date().toISOString(), `[FATAL] ${kind}:`, err && err.stack ? err.stack : err); process.exit(1); };
process.on('uncaughtException', fatal('uncaughtException'));
process.on('unhandledRejection', fatal('unhandledRejection'));

const room = new Room({ log, unlock: process.env.UNLOCK_CODES });
log(`kode akses terpasang: ${room.unlockBook.size}`);   // jumlahnya saja; isi kode tidak dicatat

// database akun (opsional; lihat db.js). Mati/tidak ada -> multiplayer tetap berjalan.
const db = createDb({ url: process.env.DATABASE_URL, dir: new URL('../migrations/', import.meta.url), log });
db.start();

const mailer = createMailer({ smtpUrl: process.env.SMTP_URL, from: process.env.MAIL_FROM || undefined, publicUrl: process.env.PUBLIC_URL || undefined, log });
log(`email: mode ${mailer.mode}`);
const app = createApp({
  db, mailer, log,
  health: () => ({ ok: true, players: room.players.size, max: MAX_PLAYERS, protocol: PROTOCOL_VERSION, db: db.status }),
});
const server = http.createServer(app);

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
wss.on('connection', (ws, req) => {
  const fwd = req.headers['x-forwarded-for'];
  const ip = (typeof fwd === 'string' && fwd.split(',')[0].trim()) || req.socket.remoteAddress;
  room.connect(ws, ip);
});

server.listen(PORT, HOST, () => log(`Kota Drift server: ws://${HOST || 'localhost'}:${PORT}/ws (maks ${MAX_PLAYERS} pemain, protokol v${PROTOCOL_VERSION})`));

function shutdown() {
  log('mematikan server...');
  room.close(); app.close(); db.close();
  for (const ws of wss.clients) ws.close(1001, 'server restart');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

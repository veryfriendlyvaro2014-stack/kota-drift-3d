import http from 'node:http';
import { WebSocketServer } from 'ws';
import { Room } from './room.js';
import { createDb } from './db.js';
import { createApp } from './api.js';
import { createMailer } from './auth/mailer.js';
import { createEconomy } from './economy.js';
import { Tickets } from './auth/tickets.js';
import { MAX_PLAYERS, PROTOCOL_VERSION } from '../../shared/constants.js';

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST; // kosong = semua alamat IPv4 & IPv6
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// error yang lolos dicatat (docker logs) lalu proses keluar supaya di-restart oleh supervisor/Docker
const fatal = (kind) => (err) => { console.error(new Date().toISOString(), `[FATAL] ${kind}:`, err && err.stack ? err.stack : err); process.exit(1); };
process.on('uncaughtException', fatal('uncaughtException'));
process.on('unhandledRejection', fatal('unhandledRejection'));

// database akun (opsional; lihat db.js). Mati/tidak ada -> multiplayer tetap berjalan.
const db = createDb({ url: process.env.DATABASE_URL, dir: new URL('../migrations/', import.meta.url), log });
db.start();

// REQUIRE_AUTH=1: hanya pemain berakun (tiket dari /api/ws-ticket) yang boleh masuk room; koin disimpan di akun oleh server
const requireAuth = process.env.REQUIRE_AUTH === '1';
const tickets = new Tickets();
let economy = null;   // diisi setelah room ada (butuh unlockBook milik room)
const room = new Room({ log, unlock: process.env.UNLOCK_CODES, tickets, requireAuth, credit: (uid, n) => economy.credit(uid, n),
  granny: { accept: (u) => economy.granny.accept(u), found: (u) => economy.granny.found(u), complete: (u) => economy.granny.complete(u) },
  robber: { accept: (u) => economy.robber.accept(u), caught: (u) => economy.robber.caught(u), claim: (u) => economy.robber.claim(u) },
  admin: { code: process.env.ADMIN_CODE || '', grant: (u) => economy.adminGrant(u) },
  quest: { setStage: (u, s) => economy.quest.setStage(u, s), fine: (u) => economy.quest.fine(u), complete: (u) => economy.quest.complete(u) } });
economy = createEconomy({ db, unlockBook: room.unlockBook, unlockLimit: room.unlockLimit, tickets, requireVerified: process.env.REQUIRE_VERIFIED === '1', log });
log(`kode akses terpasang: ${room.unlockBook.size}; wajib login: ${requireAuth}; wajib verifikasi email: ${process.env.REQUIRE_VERIFIED === '1'}`);   // jumlahnya saja; isi kode tidak dicatat

const mailer = createMailer({ smtpUrl: process.env.SMTP_URL, from: process.env.MAIL_FROM || undefined, publicUrl: process.env.PUBLIC_URL || undefined, log });
log(`email: mode ${mailer.mode}`);
const app = createApp({
  db, mailer, log, extend: economy,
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

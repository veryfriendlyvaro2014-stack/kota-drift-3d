// Bot uji beban: N mobil mengelilingi blok tengah (jalan x/z = ±30).
// Pemakaian: node scripts/bots.js [jumlah=9] [url=ws://localhost:3001/ws]
// Bot juga ikut balapan menit-an: mendaftar, melaju di lintasan dengan kecepatan berbeda-beda, lalu kembali.
import WebSocket from 'ws';
import { encodeCarMsg } from '../../shared/protocol.js';
import { PROTOCOL_VERSION, CAR_SEND_HZ, PING_INTERVAL_MS } from '../../shared/constants.js';

const N = Number(process.argv[2]) || 9;
const URL = process.argv[3] || 'ws://localhost:3001/ws';
const SPEED = 18, R = 30, PERIM = 8 * R;
let rx = 0, joined = 0;

// posisi & arah di keliling persegi berpusat (0,0) dengan sisi 2R
function onLoop(d) {
  d = ((d % PERIM) + PERIM) % PERIM;
  const side = Math.floor(d / (2 * R)), u = d % (2 * R) - R;
  return [[u, -R, 1, 0], [R, u, 0, 1], [-u, R, -1, 0], [-R, -u, 0, -1]][side];
}

function bot(i) {
  const ws = new WebSocket(URL);
  let myId = 0;
  const st = { th: true, br: false, hb: false, boost: false, reset: false, rl: true, rr: true, y: 0.62, qx: 0, qz: 0, vy: 0, steer: 0, slip: 0 };
  let dist = (i / N) * PERIM, timer, pinger, last = performance.now();
  let race = null;   // { x, z, speed, phase: 'grid' | 'go', reset }
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name: `Bot ${i + 1}`, color: i % 10 })));
  ws.on('message', (data, isBinary) => {
    if (isBinary) { rx += data.length; return; }
    const m = JSON.parse(data.toString());
    if (m.t === 'welcome') {
      joined++; myId = m.id; console.log(`bot ${i + 1}: masuk sebagai #${m.id} (slot ${m.slot})`);
      timer = setInterval(() => {
        const t = performance.now(), dt = (t - last) / 1000; dist += SPEED * dt; last = t;
        if (race && race.back) { dist = (i / N) * PERIM; race = null; st.reset = true; }   // balik ke lingkaran: teleport (token dari server)
        if (race && !race.back) {   // mode balapan: lurus ke arah -X
          if (race.phase === 'go') race.x -= race.speed * dt;
          Object.assign(st, { x: race.x, z: race.z, vx: race.phase === 'go' ? -race.speed : 0, vz: 0, qy: 0, qw: 1, slip: 0, reset: race.reset });
          race.reset = false;
        } else {
          const [x, z, dx, dz] = onLoop(dist), yaw = Math.atan2(dz, -dx);   // depan model = -X
          Object.assign(st, { x, z, vx: dx * SPEED, vz: dz * SPEED, qy: Math.sin(yaw / 2), qw: Math.cos(yaw / 2), slip: (dist % (2 * R)) < 4 ? 0.8 : 0 });
        }
        ws.send(encodeCarMsg(st)); st.reset = false;
      }, 1000 / CAR_SEND_HZ);
      pinger = setInterval(() => ws.send(JSON.stringify({ t: 'ping', c: performance.now(), r: 0 })), PING_INTERVAL_MS);
    } else if (m.t === 'reject') console.log(`bot ${i + 1}: ditolak (${m.reason})`);
    else if (m.t === 'race') {
      if (m.e === 'open') setTimeout(() => ws.send(JSON.stringify({ t: 'race-join' })), 500 + i * 300);
      else if (m.e === 'grid') { race = { x: m.x, z: m.z, speed: 48 + i * 4, phase: 'grid', reset: true }; console.log(`bot ${i + 1}: di grid #${m.i}`); }
      else if (m.e === 'go' && race) race.phase = 'go';
      else if (m.e === 'fin' && m.id === myId) { if (race) race.phase = 'done'; console.log(`bot ${i + 1}: finish #${m.rank} (${m.ms} ms)`); }   // berhenti setelah finish (jangan menabrak batas kota)
      else if (m.e === 'result') console.log(`bot ${i + 1}: hasil ${m.ranking.map((r) => `${r.rank}:${r.name}(+${r.reward})`).join(' ')}`);
      else if (m.e === 'back') { race = { back: true, reset: true }; }
    }
  });
  ws.on('close', (code) => { clearInterval(timer); clearInterval(pinger); console.log(`bot ${i + 1}: terputus (${code})`); });
  ws.on('error', (e) => console.log(`bot ${i + 1}: ${e.message}`));
}

for (let i = 0; i < N; i++) setTimeout(() => bot(i), i * 100);
setInterval(() => { console.log(`${joined}/${N} bot online, terima ${(rx / 1024 / 5).toFixed(1)} KB/s total`); rx = 0; }, 5000);

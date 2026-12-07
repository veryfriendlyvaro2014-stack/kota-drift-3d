import * as CANNON from 'cannon-es';
import { props } from '../world/props.js';
import { chassis } from '../car/localCar.js';
import { SnapBuffer } from './interp.js';
import { net, sendJson, sendProps } from './client.js';
import { PROP_SEND_HZ } from '../../../shared/constants.js';

/* Kepemilikan props:
   - owner 0  : tak bertuan; dynamic di semua client, biasanya tidur di pose terakhir dari server
   - owner aku: aku yang mensimulasikan dan mengirim state 15 Hz; saat tidur → kirim pose akhir + release
   - owner lain: kinematic di sisiku, diinterpolasi dari stream owner
   Menabrak prop tak bertuan langsung disimulasikan lokal (optimis) sambil mengirim claim. */

const { DYNAMIC, KINEMATIC, SLEEPING } = CANNON.Body;
const claimQueue = new Set();
const pose = {};
let sendAcc = 0;

for (const p of props) {
  const b = p.body;
  p.owner = 0; p.releasing = false; p.buf = new SnapBuffer(16);
  p.init = [b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w];
  p.net = p.init; p.netSleep = true;   // pose terakhir dari server: [x,y,z,qx,qy,qz,qw] + apakah diam
  b.addEventListener('collide', (e) => { if (p.owner === net.id) touch(e.body.propId); });
  b.addEventListener('sleep', () => onSleep(p));
}
chassis.addEventListener('collide', (e) => touch(e.body.propId));

function touch(id) {
  if (!net.joined || id === undefined) return;
  const p = props[id];
  if (p.owner !== 0) return;
  p.owner = net.id; p.releasing = false;
  claimQueue.add(id);
}

function setOwner(p, o) {
  if (p.owner === o) return;
  p.owner = o; p.releasing = false; p.buf.clear();
  const b = p.body;
  if (o !== 0 && o !== net.id) {
    b.type = KINEMATIC; b.allowSleep = false; b.velocity.setZero(); b.angularVelocity.setZero(); b.wakeUp();
  } else if (b.type !== DYNAMIC) {
    b.type = DYNAMIC; b.allowSleep = true; b.velocity.setZero(); b.angularVelocity.setZero(); b.wakeUp();
  }
}

function applyPose(p, s) {
  const b = p.body;
  b.position.set(s[0], s[1], s[2]); b.quaternion.set(s[3], s[4], s[5], s[6]);
  b.velocity.setZero(); b.angularVelocity.setZero();
  p.mesh.position.copy(b.position); p.mesh.quaternion.copy(b.quaternion);
}

// prop tak bertuan yang tergeser di sisiku saja (mis. didorong prop kinematic) kembali ke pose server saat diam
function onSleep(p) {
  if (p.owner !== 0 || !net.joined || !p.netSleep) return;
  const b = p.body, s = p.net;
  if (Math.hypot(b.position.x - s[0], b.position.y - s[1], b.position.z - s[2]) > 0.3) applyPose(p, s);
}

export function onWelcome(list) {
  claimQueue.clear();
  const known = new Map(list.map((e) => [e.i, e]));
  for (const p of props) {
    const e = known.get(p.id);
    setOwner(p, e ? e.o : 0);
    p.net = e && e.s ? e.s : p.init; p.netSleep = e && e.s ? e.s[7] === 1 : true;
    applyPose(p, p.net);
    if (p.owner === 0) p.body.sleep();
  }
}

export function onOwn(m) {
  const states = new Map((m.s || []).map((s) => [s[0], s.slice(1)]));
  for (const id of m.ids) {
    const p = props[id];
    if (!p) continue;
    const wasMine = p.owner === net.id;
    setOwner(p, m.o);
    const s = states.get(id);
    if (s) { p.net = s; p.netSleep = s[7] === 1; }
    if (m.o === net.id) continue;
    if (m.o === 0 && wasMine) {
      // release-ku dikonfirmasi; kalau prop sudah ditabrak lagi sementara itu, klaim ulang
      if (p.body.sleepState !== SLEEPING) touch(id);
      continue;
    }
    if (s) applyPose(p, s);
  }
}

export function onPropState(t, s) {
  const p = props[s.id];
  if (!p || p.owner === 0 || p.owner === net.id) return;
  p.buf.push(t, s);
  p.net = [s.x, s.y, s.z, s.qx, s.qy, s.qz, s.qw]; p.netSleep = s.sleep;
}

// koneksi putus: semua props kembali disimulasikan lokal
export function reset() {
  claimQueue.clear();
  for (const p of props) setOwner(p, 0);
}

export function update(rt, dt) {
  // props milik pemain lain: ikuti stream, kecepatan diisi untuk respons tabrakan
  for (const p of props) {
    if (p.owner === 0 || p.owner === net.id || p.buf.empty) continue;
    p.buf.sample(rt, pose, 100);
    const b = p.body;
    if (dt > 0) b.velocity.set((pose.x - b.position.x) / dt, (pose.y - b.position.y) / dt, (pose.z - b.position.z) / dt);
    b.position.set(pose.x, pose.y, pose.z); b.quaternion.set(pose.qx, pose.qy, pose.qz, pose.qw);
  }

  if (claimQueue.size) { sendJson({ t: 'claim', ids: [...claimQueue] }); claimQueue.clear(); }

  sendAcc += dt;
  if (sendAcc < 1 / PROP_SEND_HZ) return;
  sendAcc %= 1 / PROP_SEND_HZ;
  const list = [], release = [];
  for (const p of props) {
    if (p.owner !== net.id || p.releasing) continue;
    const b = p.body, sleep = b.sleepState === SLEEPING;
    list.push({ id: p.id, sleep, x: b.position.x, y: b.position.y, z: b.position.z, qx: b.quaternion.x, qy: b.quaternion.y, qz: b.quaternion.z, qw: b.quaternion.w });
    if (sleep) { p.releasing = true; release.push(p.id); }
  }
  sendProps(list);
  if (release.length) sendJson({ t: 'release', ids: release });
}

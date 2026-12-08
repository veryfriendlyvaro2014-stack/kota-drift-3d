import * as THREE from 'three';
import { canvasTex } from './textures.js';
import { staticBox } from './physics.js';
import { SLAB } from './layout.js';
import { onPreset } from './sky.js';

// Gedung Toko Part & Bengkel + zona masuk (lingkaran bercahaya di depan gedung).
export const places = [];            // { kind, name, x, z, r, color }
export const PLACE_RADIUS = 5.6;

const emissiveMats = [];
onPreset((p) => { for (const m of emissiveMats) m.emissiveIntensity = 0.9 + p.lamp * 1.1; });

const THEME = {
  shop: { name: 'TOKO PART', tag: 'Knalpot · Mesin · Gearbox · Body', color: '#2bd4ff', hex: 0x2bd4ff, wall: 0x1d2a36 },
  garage: { name: 'BENGKEL', tag: 'Pasang & lihat mobilmu', color: '#ff9a2b', hex: 0xff9a2b, wall: 0x33261a },
};

function signTex(th, w, h, withShop) {
  return canvasTex(w, h, (ctx) => {
    ctx.fillStyle = '#0c1118'; ctx.fillRect(0, 0, w, h);
    ctx.shadowColor = th.color; ctx.shadowBlur = 28; ctx.fillStyle = th.color;
    ctx.font = `900 ${Math.floor(h * 0.5)}px system-ui, Segoe UI, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(th.name, w / 2, h * 0.42);
    ctx.shadowBlur = 8; ctx.fillStyle = '#e8f6ff'; ctx.font = `600 ${Math.floor(h * 0.16)}px system-ui, sans-serif`;
    ctx.fillText(th.tag, w / 2, h * 0.82);
    ctx.shadowBlur = 0; ctx.strokeStyle = th.color; ctx.lineWidth = 6; ctx.strokeRect(8, 8, w - 16, h - 16);
  });
}

function frontTex(th, kind) {
  const w = 1024, h = 320;
  return canvasTex(w, h, (ctx) => {
    ctx.fillStyle = '#10161d'; ctx.fillRect(0, 0, w, h);
    // kaca etalase menyala
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#ffe7b3'); g.addColorStop(1, '#ffc46b');
    for (let i = 0; i < 4; i++) { ctx.fillStyle = g; ctx.fillRect(40 + i * 235, 40, 215, 200); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(40 + i * 235, 40, 215, 14); }
    if (kind === 'shop') {          // rak knalpot & ban
      ctx.fillStyle = '#7e8896'; for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) ctx.fillRect(70 + i * 235 + k * 62, 120 + (k % 2) * 30, 38, 100);
    } else {                        // pintu rolling
      ctx.fillStyle = '#4a5360'; ctx.fillRect(330, 40, 360, 200); ctx.fillStyle = '#2d343e'; for (let y = 50; y < 240; y += 22) ctx.fillRect(330, y, 360, 5);
    }
    ctx.fillStyle = th.color; ctx.fillRect(0, 262, w, 10); ctx.fillStyle = '#0a0e13'; ctx.fillRect(0, 272, w, 48);
  }, [1, 1]);
}

// kind: 'shop' | 'garage'. (cx,cz) = pusat blok. Kembalikan [x,z,w,d] untuk minimap.
export function buildPlace(group, kind, cx, cz) {
  const th = THEME[kind], dir = kind === 'shop' ? 1 : -1;   // arah depan gedung (+z / -z), menghadap jalan
  const w = 30, d = 26, h = kind === 'shop' ? 15 : 13;
  const bz = cz + (kind === 'shop' ? -4 : 6);
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: th.wall, roughness: 0.8, metalness: 0.15 }));
  body.position.set(cx, SLAB + h / 2, bz); body.castShadow = body.receiveShadow = true; group.add(body);
  staticBox(cx, SLAB + h / 2, bz, w / 2, h / 2, d / 2);
  const frontZ = bz + dir * (d / 2 + 0.06);

  const storeMat = new THREE.MeshStandardMaterial({ map: frontTex(th, kind), emissiveMap: null, roughness: 0.6 });
  storeMat.emissive = new THREE.Color(0xffffff); storeMat.emissiveMap = storeMat.map; emissiveMats.push(storeMat);
  const store = new THREE.Mesh(new THREE.PlaneGeometry(w - 2, 8.2), storeMat);
  store.position.set(cx, SLAB + 4.3, frontZ); if (dir < 0) store.rotation.y = Math.PI; group.add(store);

  const signMat = new THREE.MeshStandardMaterial({ map: signTex(th, 1024, 256), roughness: 0.5 });
  signMat.emissive = new THREE.Color(0xffffff); signMat.emissiveMap = signMat.map; emissiveMats.push(signMat);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(w - 6, (w - 6) / 4), signMat);
  sign.position.set(cx, SLAB + 8.2 + (w - 6) / 8 + 0.3, frontZ + dir * 0.02); if (dir < 0) sign.rotation.y = Math.PI; group.add(sign);

  const awn = new THREE.Mesh(new THREE.BoxGeometry(w - 4, 0.4, 3.2), new THREE.MeshStandardMaterial({ color: th.hex, roughness: 0.5, emissive: th.hex, emissiveIntensity: 0.25 }));
  awn.position.set(cx, SLAB + 4.6, frontZ + dir * 1.6); awn.castShadow = true; group.add(awn);
  const neon = new THREE.Mesh(new THREE.BoxGeometry(w - 2, 0.18, 0.18), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: th.hex, emissiveIntensity: 2.5 }));
  neon.position.set(cx, SLAB + 8.45, frontZ + dir * 0.1); group.add(neon);

  // zona masuk di depan gedung
  const px = cx, pz = cz + (kind === 'shop' ? 15.5 : -15);
  const pad = new THREE.Group(); pad.position.set(px, SLAB + 0.05, pz); group.add(pad);
  const ringMat = new THREE.MeshBasicMaterial({ color: th.hex, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(PLACE_RADIUS - 0.9, PLACE_RADIUS, 64).rotateX(-Math.PI / 2), ringMat);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(PLACE_RADIUS - 0.9, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: th.hex, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -11, polygonOffsetUnits: -11 }));
  const beamMat = new THREE.MeshBasicMaterial({ color: th.hex, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(PLACE_RADIUS - 0.3, PLACE_RADIUS - 0.3, 16, 40, 1, true), beamMat); beam.position.y = 8;
  const tex = canvasTex(512, 128, (ctx, cw, ch) => {
    ctx.shadowColor = th.color; ctx.shadowBlur = 18; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '800 54px system-ui, sans-serif'; ctx.fillText(th.name, cw / 2, ch * 0.4);
    ctx.shadowBlur = 0; ctx.fillStyle = th.color; ctx.font = '600 32px system-ui, sans-serif'; ctx.fillText('tekan E untuk masuk', cw / 2, ch * 0.8);
  });
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); label.scale.set(9, 2.25, 1); label.position.y = 8.5;
  pad.add(ring, disc, beam, label);
  pad.userData = { ringMat, beamMat, phase: Math.random() * 6 };
  pads.push(pad);
  places.push({ kind, name: th.name, x: px, z: pz, r: PLACE_RADIUS, color: th.hex });
  return [cx, bz, w, d];
}

const pads = [];
export function updatePlaces(t) {   // denyut cahaya zona (t = detik)
  for (const p of pads) {
    const k = 0.5 + 0.5 * Math.sin(t * 2.4 + p.userData.phase);
    p.userData.ringMat.opacity = 0.55 + 0.4 * k; p.userData.beamMat.opacity = 0.09 + 0.1 * k;
  }
}

// zona yang sedang diinjak mobil (atau null)
export function placeAt(x, z) {
  for (const p of places) if (Math.hypot(x - p.x, z - p.z) < p.r) return p;
  return null;
}

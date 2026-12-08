import * as THREE from 'three';
import { worldGroup } from './city.js';
import { canvasTex } from './textures.js';
import { staticBox } from './physics.js';
import { onPreset } from './sky.js';
import { RACE, gridPos } from '../../../shared/race.js';

// Arena balapan di jalan lurus (jalan lingkar utara, z = RACE.TRACK_Z): gantry START & FINISH,
// garis finish kotak-kotak, penanda grid, dan deretan bendera. Tidak memakai rnd() supaya tata kota tidak bergeser.
const Z = RACE.TRACK_Z, HALF = 11.6;                 // tiang gantry di luar badan jalan (jalan selebar 18 m)
const glowMats = [];
onPreset((p) => { for (const m of glowMats) m.emissiveIntensity = 0.8 + p.lamp * 1.2; });

const signMat = (text, color, sub) => {
  const tex = canvasTex(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#0b0f15'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 32; i++) for (let j = 0; j < 2; j++) { ctx.fillStyle = (i + j) % 2 ? '#fff' : '#111'; ctx.fillRect(i * 32, j * 20, 32, 20); ctx.fillRect(i * 32, h - 40 + j * 20, 32, 20); }
    ctx.shadowColor = color; ctx.shadowBlur = 30; ctx.fillStyle = color; ctx.font = '900 128px system-ui, Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h * 0.5);
    ctx.shadowBlur = 0; ctx.fillStyle = '#e8f6ff'; ctx.font = '600 30px system-ui, sans-serif'; ctx.fillText(sub, w / 2, h * 0.84);
  });
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, emissive: new THREE.Color(0xffffff), emissiveMap: tex });
  glowMats.push(m); return m;
};
const dark = new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.6, metalness: 0.5 });

function gantry(x, text, color, sub) {
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.9, 10, 0.9), dark); post.position.set(x, 5, Z + s * HALF); post.castShadow = true; worldGroup.add(post);
    staticBox(x, 5, Z + s * HALF, 0.45, 5, 0.45);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 60, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.position.set(x, 30, Z + s * HALF); worldGroup.add(beam);   // sinar tipis: terlihat dari jauh
  }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, HALF * 2 + 0.9), dark); bar.position.set(x, 10.1, Z); bar.castShadow = true; worldGroup.add(bar);
  for (const dir of [-1, 1]) {                                   // papan di kedua sisi (terlihat dari depan & belakang)
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 - 1, (HALF * 2 - 1) / 4), signMat(text, color === 0x3ddc84 ? '#3ddc84' : '#ff4d3d', sub));
    panel.position.set(x + dir * 0.75, 10.1, Z); panel.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2; worldGroup.add(panel);
  }
}
gantry(RACE.START_X - 4, 'START', 0x3ddc84, 'KOTA DRIFT GRAND PRIX');
gantry(RACE.FINISH_X, 'FINISH', 0xff4d3d, 'JUARA 1: 100 KOIN');

// garis start (putih) dan garis finish kotak-kotak di aspal
{
  const poly = { polygonOffset: true, polygonOffsetFactor: -14, polygonOffsetUnits: -14 };
  const line = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 17.6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, ...poly }));
  line.position.set(RACE.START_X - 4, 0.06, Z); worldGroup.add(line);
  const chk = canvasTex(64, 512, (ctx, w, h) => { const s = 32; for (let i = 0; i < h / s; i++) for (let j = 0; j < w / s; j++) { ctx.fillStyle = (i + j) % 2 ? '#fff' : '#111'; ctx.fillRect(j * s, i * s, s, s); } }, [1, 1]);
  const fin = new THREE.Mesh(new THREE.PlaneGeometry(2, 17.6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: chk, roughness: 0.5, ...poly }));
  fin.position.set(RACE.FINISH_X, 0.06, Z); worldGroup.add(fin);
  // penanda kotak grid: garis depan tiap slot
  const gm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.02, 2.4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, ...poly }), 10);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 10; i++) { const [gx, gz] = gridPos(i); gm.setMatrixAt(i, m4.makeTranslation(gx - 3.1, 0.065, gz)); }
  worldGroup.add(gm);
}

// deretan bendera di kedua sisi lintasan (tiap 20 m), warna berurutan (deterministik)
{
  const xs = []; for (let x = RACE.START_X + 36; x >= RACE.FINISH_X - 10; x -= 20) xs.push(x);
  const n = xs.length * 2, colors = [0xe0368c, 0x19b5c9, 0xf2b705, 0x12a150, 0xf26b1d, 0x8e2bd9];
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 5, 6).translate(0, 2.5, 0), dark, n);
  const flags = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.5, 0.9).translate(0.75, 4.4, 0), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }), n);
  const m4 = new THREE.Matrix4(), c = new THREE.Color(); let i = 0;
  for (const x of xs) for (const s of [-1, 1]) {
    const z = Z + s * 10.4, ry = s > 0 ? 0.25 : Math.PI - 0.25;
    m4.makeRotationY(ry).setPosition(x, 0, z); poles.setMatrixAt(i, m4); flags.setMatrixAt(i, m4); flags.setColorAt(i, c.setHex(colors[i % colors.length])); i++;
  }
  poles.castShadow = true; worldGroup.add(poles, flags);
}

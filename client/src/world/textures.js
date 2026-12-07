import * as THREE from 'three';
import { renderer } from '../core/renderer.js';
import { rnd, rr } from '../core/util.js';
import { E, RW } from './layout.js';
import { onPreset } from './sky.js';

const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
export function canvasTex(w, h, draw, repeat = [1, 1], srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export function speckle(ctx, w, h, n, lo, hi, a, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = Math.floor(rr(lo, hi));
    ctx.fillStyle = `rgba(${v},${v},${v},${a})`;
    ctx.fillRect(rnd() * w, rnd() * h, size * rr(0.5, 1.5), size * rr(0.5, 1.5));
  }
}
export const asphaltTex = canvasTex(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#303236'; ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, 14000, 20, 90, 0.35, 2); speckle(ctx, w, h, 2500, 90, 140, 0.25, 1.5);
  ctx.strokeStyle = 'rgba(10,10,12,.55)'; ctx.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) { ctx.beginPath(); let x = rnd() * w, y = rnd() * h; ctx.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rr(-30, 30); y += rr(-30, 30); ctx.lineTo(x, y); } ctx.stroke(); }
  // jejak ban halus
  ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.fillRect(w * 0.22, 0, w * 0.1, h); ctx.fillRect(w * 0.68, 0, w * 0.1, h);
}, [2 * E / 14, RW / 14]);
export const concreteTex = canvasTex(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#8c8e8e'; ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, 9000, 90, 190, 0.25, 2);
  ctx.strokeStyle = 'rgba(40,40,40,.5)'; ctx.lineWidth = 3; ctx.strokeRect(0, 0, w, h); ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
}, [7, 7]);
export const grassTex = (rep) => canvasTex(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#4b6c34'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 16000; i++) { ctx.fillStyle = `rgba(${Math.floor(rr(40, 90))},${Math.floor(rr(90, 150))},${Math.floor(rr(30, 60))},.35)`; ctx.fillRect(rnd() * w, rnd() * h, 2, rr(2, 5)); }
}, rep);
export const woodTex = canvasTex(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#9a6b3c'; ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 32) { ctx.fillStyle = `rgba(60,35,15,${rr(.1, .3)})`; ctx.fillRect(0, y, w, 3); }
  speckle(ctx, w, h, 2500, 40, 120, 0.15, 2);
  ctx.strokeStyle = '#5a3a1c'; ctx.lineWidth = 12; ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.beginPath(); ctx.moveTo(6, 6); ctx.lineTo(w - 6, h - 6); ctx.moveTo(w - 6, 6); ctx.lineTo(6, h - 6); ctx.lineWidth = 8; ctx.stroke();
});
export const radialTex = canvasTex(128, 128, (ctx, w, h) => {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}, [1, 1]);
radialTex.wrapS = radialTex.wrapT = THREE.ClampToEdgeWrapping;

/* fasad gedung: tekstur 16m x 24m (8 kolom x 8 baris) */
export const PALS = [
  { wall: '#b9b2a6', win: '#2c3b4c', rough: 0.85, metal: 0.0 },
  { wall: '#7d8084', win: '#1c2733', rough: 0.8, metal: 0.05 },
  { wall: '#8d5a45', win: '#26303a', rough: 0.9, metal: 0.0 },
  { wall: '#2f4a66', win: '#6fa0c8', rough: 0.22, metal: 0.55, glass: true },
  { wall: '#cfc5ad', win: '#33414f', rough: 0.85, metal: 0.0 },
];
export const facade = PALS.map((pal) => {
  const lit = [], W = 256, H = 384;
  const color = canvasTex(W, H, (ctx) => {
    ctx.fillStyle = pal.wall; ctx.fillRect(0, 0, W, H); speckle(ctx, W, H, 2500, 60, 200, 0.12, 2);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const x = c * 32, y = r * 48, on = rnd() < 0.38; lit.push([x, y, on]);
      if (pal.glass) {
        const g = ctx.createLinearGradient(x, y, x + 32, y + 48); g.addColorStop(0, '#9cc4e6'); g.addColorStop(1, '#3d6a92');
        ctx.fillStyle = g; ctx.fillRect(x + 1, y + 2, 30, 44);
      } else {
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(x + 4, y + 7, 24, 34);
        ctx.fillStyle = on ? '#ffe2a8' : pal.win; ctx.fillRect(x + 5, y + 8, 22, 32);
        ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(x + 5, y + 8, 22, 3);
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,.18)'; for (let r = 0; r < 8; r++) ctx.fillRect(0, r * 48, W, 2);
  });
  const emi = canvasTex(W, H, (ctx) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    for (const [x, y, on] of lit) if (on) { ctx.fillStyle = rnd() < 0.75 ? '#ffc772' : '#9fd0ff'; ctx.fillRect(x + 5, y + 8, 22, 32); }
  });
  return new THREE.MeshStandardMaterial({ map: color, emissiveMap: emi, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: pal.rough, metalness: pal.metal });
});
onPreset((p) => facade.forEach((m) => (m.emissiveIntensity = p.win)));
export const roofMat = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.95 });

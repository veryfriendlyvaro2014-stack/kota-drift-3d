// Urutan import di sini menentukan urutan pemanggilan rnd() saat membangun dunia.
// Jangan diubah: kota harus identik dengan versi sebelumnya (dan nanti di semua client).
import { $ } from './core/util.js';
import { game } from './core/game.js';
import { scene, camera, renderer, composer, quality, applyResize } from './core/renderer.js';
import { applyPreset, timeOfDay, PRESETS, updateSky } from './world/sky.js';
import './world/textures.js';
import { world } from './world/physics.js';
import './world/city.js';
import { syncProps } from './world/props.js';
import { chassis, vehicle, state, drive, resetCar, syncLocalCar } from './car/localCar.js';
import { updateParticles } from './fx/particles.js';
import { initAudio, resumeAudio } from './audio.js';
import { keys } from './input.js';
import { updateCamera } from './camera.js';
import { hud, drawMini } from './hud.js';

addEventListener('keydown', (e) => {
  if (e.code === 'KeyR') resetCar();
  if (e.code === 'KeyC') game.camMode = (game.camMode + 1) % 3;
  if (e.code === 'KeyT') applyPreset((timeOfDay.idx + 1) % PRESETS.length);
});

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  drive(dt);
  world.step(1 / 60, dt, 5);
  syncLocalCar(); syncProps(); updateParticles(dt); updateSky(chassis.position);
  updateCamera(dt); hud(dt); drawMini();
  composer.render(dt);
}

/* ====================== mulai ====================== */
applyPreset(0);
applyResize();
requestAnimationFrame(frame);
const go = $('go');
go.disabled = false; go.textContent = 'MULAI MENGEMUDI';
go.addEventListener('click', () => { initAudio(); resumeAudio(); game.started = true; $('start').style.display = 'none'; });
addEventListener('keydown', (e) => { if (!game.started && (e.code === 'Enter')) go.click(); });
window.__g = { chassis, vehicle, keys, camera, state, scene, renderer, world, drive, resetCar, get pr() { return quality.pr; }, get started() { return game.started; }, go: () => go.click() };

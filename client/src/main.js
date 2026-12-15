// Urutan import di sini menentukan urutan pemanggilan rnd() saat membangun dunia.
// Jangan diubah: kota harus identik dengan versi sebelumnya (dan nanti di semua client).
import { setLogContext, logInfo } from './core/errorlog.js';
import { view, requestLandscape } from './core/viewport.js'; // harus pertama: tangkap error saat memuat dunia
import { $ } from './core/util.js';
import { game } from './core/game.js';
import { scene, camera, renderer, composer, quality, applyResize } from './core/renderer.js';
import { updateTimeOfDay, updateSky } from './world/sky.js';
import './world/textures.js';
import { world, streamStatics, staticStats } from './world/physics.js';
import './world/city.js';
import './world/arena.js';   // setelah city.js: arena tidak memakai rnd(), tata kota tidak bergeser
import { updateHarbor } from './world/harbor.js';   // laut, jembatan, Pulau Polisi (tanpa rnd())
import { props, syncProps } from './world/props.js';
import { chassis, vehicle, state, drive, resetCar, syncLocalCar } from './car/localCar.js';
import { updateShop, shop } from './shop/shop.js';
import { updateRace, race, raceMessage } from './race/race.js';
import { updateParticles } from './fx/particles.js';
import { updatePolice } from './police/police.js';
import { updateFlames } from './fx/flames.js';
import { initAudio, resumeAudio } from './audio.js';
import { keys, typing } from './input.js';
import { updateCamera } from './camera.js';
import { hud, drawMini } from './hud.js';
import { startNetwork, joinGame, updateNet, remotes } from './net/multiplayer.js';
import { net, on, serverWall } from './net/client.js';
import { getProfile, lobbyReady, leaveLobby } from './lobby.js';
import { runFlow } from './auth/ui.js';
import './police/admin.js';
import { updateRobbers } from './npc/robbers.js';
import { updateGranny } from './npc/granny.js';
import { updateOfficer } from './npc/officer.js';

addEventListener('keydown', (e) => {
  if (typing(e)) return;
  if (e.code === 'KeyR') resetCar();
  if (e.code === 'KeyC') game.camMode = (game.camMode + 1) % 3;
});

let fpsNow = 0;
setLogContext(() => ({ n: net.status, g: game.started ? 1 : 0, fps: fpsNow, pr: +quality.pr.toFixed(2), cam: game.camMode }));
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  fpsNow = Math.round(fpsNow * 0.9 + (1 / Math.max(dt, 0.001)) * 0.1);
  updateTimeOfDay(serverWall());
  drive(dt);
  updateNet(dt); updatePolice(dt); updateRobbers(dt); updateGranny(dt); updateOfficer(dt); updateHarbor(dt, now / 1000);
  // Kecepatan tinggi (Knalpot Tank ~278 m/s = 4,6 m per langkah 1/60 dtk) bisa menembus dinding setebal 2 m:
  // makin cepat, langkah fisika makin kecil (CPU hanya naik saat benar-benar ngebut)
  streamStatics(chassis.position.x, chassis.position.z);   // hanya benda statis di sekitar mobil yang aktif di fisika
  const h = state.speed > 150 ? 1 / 240 : state.speed > 75 ? 1 / 120 : 1 / 60;
  world.step(h, dt, Math.ceil(0.05 / h) + 1);
  syncLocalCar(); syncProps(); updateParticles(dt); updateFlames(dt); updateShop(dt); updateRace(dt); updateSky(chassis.position);
  updateCamera(dt); hud(dt); drawMini();
  composer.render(dt);
}

/* ====================== mulai ====================== */
updateTimeOfDay();
applyResize();
requestAnimationFrame(frame);
startNetwork();
logInfo('app', 'game dimuat', { data: { layar: `${innerWidth}x${innerHeight}`, tampilan: `${view.w}x${view.h}`, diputar: view.rotated, sentuh: view.touch, dpr: devicePixelRatio } });
const go = $('go');
lobbyReady();
go.addEventListener('click', async () => {
  requestLandscape(); initAudio(); resumeAudio();   // harus sinkron di dalam gestur klik
  go.disabled = true;
  const prof = await getProfile();
  joinGame(prof); leaveLobby(); game.started = true; $('start').classList.add('off');
});
runFlow();   // sinematik -> login -> lobi
on('auth-lost', () => { alert('Sesi login berakhir. Halaman akan dimuat ulang.'); location.reload(); });
addEventListener('keydown', (e) => { if (!game.started && !game.cine && !$('start').classList.contains('off') && e.code === 'Enter' && !typing(e)) go.click(); });
window.__g = { frame, staticStats, streamStatics, race, raceMessage, shop, chassis, vehicle, keys, camera, state, scene, renderer, world, drive, resetCar, props, net, remotes, get pr() { return quality.pr; }, get started() { return game.started; }, go: () => go.click() };

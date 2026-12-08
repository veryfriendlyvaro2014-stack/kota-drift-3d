import { $ } from '../core/util.js';
import { game } from '../core/game.js';
import { on, net, sendJson } from '../net/client.js';
import { remotes } from '../net/multiplayer.js';
import { chassis, placeCar, fwdW } from '../car/localCar.js';
import { typing } from '../input.js';
import { awardCoins, shop } from '../shop/shop.js';
import { RACE } from '../../../shared/race.js';

// Balapan berkala (server memegang jadwal, peserta, dan juara; lihat server/src/race.js):
//   undangan -> daftar -> teleport ke grid + hitung mundur -> GO -> finish -> hasil & hadiah -> kembali.
const S = { phase: 'idle', closeAt: 0, goAt: 0, startT: 0, nextAt: 0, count: 0, racers: [], origin: null, me: 0, finished: null, rewards: RACE.REWARDS, part: RACE.PARTICIPATION, awarded: false };
const el = { banner: $('raceBanner'), count: $('raceCount'), hud: $('raceHud'), result: $('raceResult'), next: $('raceNext'), toasts: $('toasts') };
const now = () => performance.now();
const fmtT = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
const fmtMs = (ms) => (ms / 1000).toFixed(2) + ' dtk';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MEDAL = ['🥇', '🥈', '🥉'];

function toast(text) {
  const d = document.createElement('div'); d.className = 'panel'; d.textContent = text; el.toasts.appendChild(d);
  setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 450); }, 3200);
}
const setNext = (ms) => { if (Number.isFinite(ms)) S.nextAt = now() + ms; };

/* ---------------- undangan ---------------- */
// struktur banner dibuat sekali per perubahan status; per frame hanya bilah & teks waktu yang diperbarui
// (merender ulang tombol tiap frame membuat klik gagal karena tombolnya diganti di antara mouse-down dan mouse-up)
function renderBanner() {
  const prize = `🥇 ${S.rewards[0]} · 🥈 ${S.rewards[1]} · 🥉 ${S.rewards[2]} · lainnya ${S.part} 🪙`;
  if (S.phase === 'invited') {
    el.banner.innerHTML = `<div class="rb-title">🏁 BALAPAN DIBUKA!</div><div class="rb-sub">${prize}</div>
      <div class="rb-btns"><button id="rbYes">Ikut <kbd>Y</kbd></button><button id="rbNo" class="alt">Lewati <kbd>N</kbd></button></div>
      <div class="rb-bar"><i id="rbBar"></i></div><div class="rb-sub" id="rbLeft"></div>`;
    $('rbYes').onclick = joinRace; $('rbNo').onclick = skipRace;
  } else if (S.phase === 'joined') {
    el.banner.innerHTML = `<div class="rb-title">✅ Kamu terdaftar</div><div class="rb-sub">${S.count} peserta${S.count < RACE.MIN_RACERS ? ` · butuh minimal ${RACE.MIN_RACERS} peserta` : ' · bersiap!'}</div>
      <div class="rb-bar"><i id="rbBar"></i></div><div class="rb-sub" id="rbLeft"></div>`;
  }
  el.banner.hidden = false; tickBanner();
}
function tickBanner() {
  const bar = $('rbBar'), left = $('rbLeft'); if (!bar) return;
  const rem = Math.max(0, S.closeAt - now());
  bar.style.width = `${(rem / RACE.INVITE_MS) * 100}%`;
  left.textContent = S.phase === 'invited' ? `Ditutup dalam ${Math.ceil(rem / 1000)} dtk · kamu akan dipindah ke arena jalan lurus` : `Dimulai dalam ${Math.ceil(rem / 1000)} dtk`;
}
function hideBanner() { el.banner.hidden = true; el.banner.innerHTML = ''; }

function joinRace() { if (S.phase !== 'invited') return; sendJson({ t: 'race-join' }); S.phase = 'joined'; renderBanner(); }
function skipRace() { if (S.phase !== 'invited') return; S.phase = 'idle'; hideBanner(); }
addEventListener('keydown', (e) => {
  if (typing(e) || !game.started || e.repeat) return;
  if (S.phase === 'invited') { if (e.code === 'KeyY') joinRace(); else if (e.code === 'KeyN') skipRace(); }
});

/* ---------------- alur balapan ---------------- */
function startCountdown(m) {
  S.phase = 'countdown'; S.racers = m.racers; S.finished = null; S.awarded = false; S.goAt = now() + m.goIn;
  S.origin = { x: chassis.position.x, z: chassis.position.z, yaw: Math.atan2(fwdW.z, -fwdW.x) };   // untuk kembali nanti
  if (game.menu) shop.close();
  game.raceActive = true; game.frozen = true; game.camMode = 0;
  placeCar(m.x, m.z, m.yaw);
  hideBanner(); el.result.hidden = true; el.count.hidden = false;
}
function go() {
  S.phase = 'racing'; S.startT = now(); game.frozen = false;
  el.count.textContent = 'GO!'; el.count.className = 'go';
  setTimeout(() => { if (S.phase === 'racing') el.count.hidden = true; }, 900);
  el.hud.hidden = false;
}
function showResult(m) {
  const mine = m.ranking.find((r) => r.id === S.me), winner = m.ranking.find((r) => r.rank === 1);
  if (!mine) {   // penonton: cukup notifikasi
    if (winner) toast(`🏆 Juara balapan: ${winner.name} (${fmtMs(winner.ms)}) +${winner.reward} 🪙`);
    return;
  }
  el.hud.hidden = true; el.count.hidden = true;
  const rows = m.ranking.map((r) => `<li class="${r.id === S.me ? 'me' : ''}"><span>${r.rank ? (MEDAL[r.rank - 1] || r.rank) : '–'}</span><b>${esc(r.name)}</b><em>${r.ms != null ? fmtMs(r.ms) : 'tidak finish'}</em><u>${r.reward ? '+' + r.reward + ' 🪙' : '0'}</u></li>`).join('');
  const msg = mine.rank === 1 ? '🏆 JUARA 1!' : mine.rank ? `Posisi ${mine.rank}` : 'Tidak finish';
  el.result.innerHTML = `<h3>${msg}</h3><ol>${rows}</ol><p>${mine.reward ? `Kamu dapat <b>+${mine.reward} koin</b>` : 'Selesaikan lintasan untuk mendapat koin.'} · kembali ke posisi semula sebentar lagi</p>`;
  el.result.hidden = false;
  if (!S.awarded) { S.awarded = true; if (mine.reward > 0) awardCoins(mine.reward); }
  S.phase = 'result';
}
function backHome() {
  if (S.origin) placeCar(S.origin.x, S.origin.z, S.origin.yaw);
  resetRace(); toast('Kembali ke posisi semula');
}
function resetRace() {
  S.phase = 'idle'; S.origin = null; S.finished = null;
  game.raceActive = false; game.frozen = false;
  hideBanner(); el.count.hidden = true; el.hud.hidden = true; el.result.hidden = true;
}

on('welcome', (m) => { S.me = m.id; setNext(m.rn); });
on('pings', (m) => setNext(m.rn));
on('disconnected', () => { if (S.origin && S.phase !== 'idle') placeCar(S.origin.x, S.origin.z, S.origin.yaw); resetRace(); });
function onRace(m) {
  switch (m.e) {
    case 'open':
      if (S.phase !== 'idle' || !game.started) return;
      S.phase = 'invited'; S.closeAt = now() + m.closeIn; S.count = 0; S.rewards = m.rewards || S.rewards; S.part = m.part ?? S.part; renderBanner(); break;
    case 'joined': S.count = m.n; if (S.phase === 'joined') renderBanner(); break;
    case 'cancel':
      if (S.phase === 'invited' || S.phase === 'joined') { toast(`Balapan dibatalkan: peserta ${m.n}/${m.min}`); S.phase = 'idle'; hideBanner(); } break;
    case 'grid': if (S.phase === 'joined') startCountdown(m); break;
    case 'go': if (S.phase === 'countdown') go(); break;
    case 'fin':
      if (S.phase !== 'racing' && S.phase !== 'countdown') return;
      if (m.id === S.me) {
        S.finished = { rank: m.rank, ms: m.ms };
        el.count.hidden = false; el.count.className = 'fin'; el.count.innerHTML = `🏁 FINISH!<small>Posisi sementara #${m.rank} · ${fmtMs(m.ms)}</small>`;
        setTimeout(() => { if (S.phase === 'racing') el.count.hidden = true; }, 2500);
      } else { const r = S.racers.find((x) => x.id === m.id); if (r) toast(`${r.name} finish #${m.rank}`); }
      break;
    case 'result': showResult(m); break;
    case 'back': if (S.phase !== 'idle') backHome(); break;
  }
}
on('race', onRace);

/* ---------------- per frame ---------------- */
let hudT = 0;
export function updateRace(dt) {
  const t = now();
  // "balapan berikutnya" (hanya saat online dan tidak sedang ikut)
  const showNext = net.joined && game.started && S.phase === 'idle' && S.nextAt > 0;
  if (showNext) el.next.textContent = `🏁 Balapan berikutnya ${fmtT(Math.max(0, S.nextAt - t))}`;
  el.next.hidden = !showNext;
  if (S.phase === 'invited' || S.phase === 'joined') {
    tickBanner();
    // undangan lewat tanpa tanggapan / server tidak mengirim grid maupun pembatalan: bereskan sendiri
    if (S.phase === 'invited' && t > S.closeAt + 600) { S.phase = 'idle'; hideBanner(); }
    else if (S.phase === 'joined' && t > S.closeAt + 5000) { S.phase = 'idle'; hideBanner(); }
  }
  if (S.phase === 'countdown') {
    const rem = S.goAt - t;
    if (rem > 0) { el.count.className = ''; el.count.textContent = String(Math.ceil(rem / 1000)); }
    else if (rem < -1500) go();                    // pesan GO hilang: jangan biarkan mobil beku selamanya
    else { el.count.className = 'go'; el.count.textContent = 'SIAP...'; }
  }
  if (S.phase === 'racing' && !el.hud.hidden) {
    hudT += dt;
    if (hudT >= 0.1) {
      hudT = 0;
      const ids = new Set(S.racers.map((r) => r.id)); const myX = chassis.position.x;
      let ahead = 0; for (const [id, r] of remotes) if (ids.has(id) && r.position.x < myX - 0.3) ahead++;
      const rank = S.finished ? S.finished.rank : ahead + 1, dist = Math.max(0, Math.round(myX - RACE.FINISH_X));
      el.hud.innerHTML = `<b>P${rank}</b><span>/${S.racers.length}</span><em>${((t - S.startT) / 1000).toFixed(1)} dtk</em><i>${S.finished ? 'FINISH' : dist + ' m'}</i>`;
    }
  }
}
export const race = S;
export const raceMessage = onRace;   // untuk uji manual (window.__g.raceMessage)

// Sistem error log client.
// - menangkap error JS, promise yang ditolak, resource gagal dimuat, console.error, WebGL context lost
// - dedup + rate limit (shared/errorlog-core.js), dikirim berkala ke /api/log (dicatat nginx di server)
// - panel debug: tekan F9 (atau klik lencana merah) untuk melihat, menyalin, atau mengirim log
// Modul ini harus diimport PALING AWAL di main.js supaya error saat memuat dunia ikut tertangkap.
import { createLogCore } from '../../../shared/errorlog-core.js';
import { view } from './viewport.js';

const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
const ENDPOINT = '/api/log';
const SID = Math.random().toString(36).slice(2, 10);
const STORE_KEY = 'kd-errlog-v1';
const SEND = !!import.meta.env.PROD;     // saat dev (Vite) tidak ada /api/log, panel tetap jalan

let ctxFn = () => ({});
export const setLogContext = (fn) => { ctxFn = fn; };

const core = createLogCore({ context: () => { try { return ctxFn(); } catch { return {}; } } });
export const errorLog = core;
export const diag = { text: '', at: 0 };   // hasil diagnosa jaringan terakhir (ditampilkan di panel)

const meta = () => ({ sid: SID, v: BUILD, ua: navigator.userAgent.slice(0, 160), w: `${view.w}x${view.h}${view.rotated ? 'r' : ''}` });

/* ---------------- API untuk modul lain ---------------- */
export const logError = (cat, msg, extra) => core.add('error', cat, msg, extra);
export const logWarn = (cat, msg, extra) => core.add('warn', cat, msg, extra);
export const logInfo = (cat, msg, extra) => core.add('info', cat, msg, extra);

/* ---------------- pengiriman ---------------- */
function send(batch) {
  if (!SEND) return;
  const body = JSON.stringify(batch);
  try { if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain' }))) return; } catch { /* lanjut ke fetch */ }
  try { fetch(ENDPOINT, { method: 'POST', body, keepalive: true, headers: { 'content-type': 'text/plain' } }).catch(() => {}); } catch { /* abaikan */ }
}
export function flushNow() {
  for (let i = 0; i < 5; i++) { const b = core.takeBatch(meta()); if (!b) break; send(b); }
}
setInterval(flushNow, 5000);
addEventListener('pagehide', flushNow);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });

/* ---------------- persist ringan antar reload (hanya untuk panel) ---------------- */
try { const old = JSON.parse(sessionStorage.getItem(STORE_KEY) || '[]'); if (Array.isArray(old)) core.seed(old.map((e) => ({ ...e, old: true }))); } catch { /* abaikan */ }
let saveT = 0;
core.subscribe(() => {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { sessionStorage.setItem(STORE_KEY, JSON.stringify(core.entries().slice(-40))); } catch { /* abaikan */ } }, 400);
});

/* ---------------- penangkap error global ---------------- */
const shortFile = (f) => String(f || '').replace(location.origin, '').split('?')[0];
const fmt = (a) => { if (a instanceof Error) return a.stack || a.message; if (typeof a === 'string') return a; try { return JSON.stringify(a); } catch { return String(a); } };

addEventListener('error', (e) => {
  const t = e.target;
  if (t && t !== window && (t.src || t.href)) {            // resource (script/img/css) gagal dimuat
    logError('resource', `gagal memuat ${String(t.tagName).toLowerCase()}: ${shortFile(t.src || t.href)}`);
    return;
  }
  logError('js', e.message || 'error tanpa pesan', { src: `${shortFile(e.filename)}:${e.lineno}:${e.colno}`, stack: e.error && e.error.stack });
}, true);

addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  logError('promise', (r && r.message) || fmt(r) || 'promise ditolak', { stack: r && r.stack });
});

const origConsoleError = console.error.bind(console);
console.error = (...a) => { origConsoleError(...a); try { logError('console', a.map(fmt).join(' ')); } catch { /* abaikan */ } };

const canvas = document.getElementById('c');
if (canvas) {
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); logError('webgl', 'konteks WebGL hilang (GPU/driver)'); });
  canvas.addEventListener('webglcontextrestored', () => logInfo('webgl', 'konteks WebGL pulih'));
}

/* ---------------- diagnosa kegagalan WebSocket ---------------- */
let lastProbe = 0;
// Dipanggil client.js saat WebSocket gagal. Memeriksa /ws/health untuk membedakan penyebabnya.
export async function probeServer(wsUrl) {
  const t0 = Date.now();
  if (t0 - lastProbe < 30000) return diag.text;
  lastProbe = t0;
  let hint, status = 0;
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch('/ws/health', { cache: 'no-store', signal: ctl.signal });
    status = r.status;
    if (r.ok) hint = 'game server hidup (health OK) tetapi koneksi WebSocket gagal: cek proxy Upgrade/Connection di nginx';
    else if (r.status === 404) hint = 'nginx belum mem-proxy /ws ke game server (HTTP 404)';
    else if (r.status === 502 || r.status === 503 || r.status === 504) hint = `proxy /ws aktif tetapi game server tidak berjalan (HTTP ${r.status})`;
    else hint = `respons tak terduga dari /ws/health (HTTP ${r.status})`;
  } catch (e) {
    hint = e && e.name === 'AbortError' ? 'host tidak merespons dalam 4 detik (timeout / firewall / server mati)' : 'host tidak terjangkau (internet putus atau server mati)';
  } finally { clearTimeout(to); }
  diag.text = hint; diag.at = Date.now();
  logWarn('net-diag', `diagnosa: ${hint}`, { data: { url: wsUrl, status, ms: Date.now() - t0 } });
  render();
  return hint;
}

/* ---------------- panel debug ---------------- */
let panel = null, list = null, badge = null, head = null, open = false;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hhmmss = (t) => new Date(t).toLocaleTimeString('id-ID', { hour12: false });
const LV = { error: '#ff6b5e', warn: '#ffd23d', info: '#6bd0ff' };

function ensureUi() {
  if (panel) return;
  const st = document.createElement('style');
  st.textContent = `html.short #errbadge{bottom:6px !important;padding:3px 10px !important;font-size:10px !important}
html.short #errpanel{inset:auto 6px 6px 6px;max-height:calc(var(--H,100vh)*.74);font-size:11px}
#errbadge{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:30;background:#c0392b;color:#fff;border:0;border-radius:20px;padding:6px 14px;font:600 12px system-ui;cursor:pointer;display:none;box-shadow:0 4px 18px rgba(0,0,0,.5)}
#errpanel{position:fixed;inset:auto 16px 16px 16px;max-width:760px;margin:0 auto;max-height:calc(var(--H,100vh)*.62);z-index:31;display:none;flex-direction:column;background:rgba(10,13,20,.94);border:1px solid rgba(255,255,255,.18);border-radius:12px;color:#e8ecf2;font:12px/1.5 ui-monospace,Consolas,monospace;user-select:text;-webkit-user-select:text;touch-action:auto}
#errpanel header{display:flex;gap:8px;align-items:center;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,.12);flex-wrap:wrap}
#errpanel header b{flex:1;font:700 13px system-ui}
#errpanel button{background:#27303f;color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:6px;padding:3px 9px;font:12px system-ui;cursor:pointer}
#errpanel #erradiag{padding:6px 10px;background:rgba(255,210,61,.1);color:#ffd23d;display:none}
#errpanel ol{margin:0;padding:6px 10px;list-style:none;overflow:auto}
#errpanel li{padding:4px 0;border-bottom:1px solid rgba(255,255,255,.07);word-break:break-word}
#errpanel li small{opacity:.6} #errpanel pre{margin:3px 0 0;white-space:pre-wrap;opacity:.75;font-size:11px}`;
  document.head.appendChild(st);
  badge = document.createElement('button'); badge.id = 'errbadge'; badge.onclick = () => toggle(true); document.body.appendChild(badge);
  panel = document.createElement('div'); panel.id = 'errpanel';
  panel.innerHTML = `<header><b>Log error <small id="errmeta"></small></b><button data-a="send">Kirim ke server</button><button data-a="copy">Salin</button><button data-a="clear">Bersihkan</button><button data-a="close">Tutup (F9)</button></header><div id="erradiag"></div><ol></ol>`;
  list = panel.querySelector('ol'); head = panel.querySelector('#errmeta');
  panel.addEventListener('click', (e) => {
    const a = e.target && e.target.dataset && e.target.dataset.a; if (!a) return;
    if (a === 'close') toggle(false);
    if (a === 'clear') { core.clear(); try { sessionStorage.removeItem(STORE_KEY); } catch { /* abaikan */ } render(); }
    if (a === 'send') { flushNow(); e.target.textContent = 'Terkirim'; setTimeout(() => (e.target.textContent = 'Kirim ke server'), 1500); }
    if (a === 'copy') { const txt = JSON.stringify({ ...meta(), diag: diag.text, entries: core.entries() }, null, 2); (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => { e.target.textContent = 'Tersalin'; }, () => { window.prompt('Salin log:', txt.slice(0, 4000)); }); setTimeout(() => (e.target.textContent = 'Salin'), 1500); }
  });
  document.body.appendChild(panel);
}

function render() {
  if (!panel) return;
  const errs = core.count('error');
  badge.style.display = errs && !open ? 'block' : 'none';
  badge.textContent = `⚠ ${errs} error · lihat log (F9)`;
  if (!open) return;
  head.textContent = `· sesi ${SID} · build ${BUILD}`;
  const d = panel.querySelector('#erradiag'); d.style.display = diag.text ? 'block' : 'none'; d.textContent = diag.text ? `Diagnosa jaringan (${hhmmss(diag.at)}): ${diag.text}` : '';
  const items = core.entries().slice().reverse();
  list.innerHTML = items.length ? items.map((e) => `<li><span style="color:${LV[e.lvl] || '#fff'}">[${esc(e.lvl)}/${esc(e.cat)}]</span> ${esc(e.msg)}${e.count > 1 ? ` <b>×${e.count}</b>` : ''} <small>${hhmmss(e.last || e.t)}${e.old ? ' · sesi sebelumnya' : ''}${e.src ? ' · ' + esc(e.src) : ''}</small>${e.data ? `<pre>${esc(JSON.stringify(e.data))}</pre>` : ''}${e.stack ? `<pre>${esc(e.stack)}</pre>` : ''}</li>`).join('') : '<li style="opacity:.6">Belum ada error. 🎉</li>';
}

function toggle(v) { ensureUi(); open = v === undefined ? !open : v; panel.style.display = open ? 'flex' : 'none'; render(); }
let renderT = 0;
core.subscribe(() => { if (renderT || !document.body) return; ensureUi(); renderT = setTimeout(() => { renderT = 0; render(); }, 200); });
addEventListener('keydown', (e) => { if (e.code === 'F9') { e.preventDefault(); toggle(); } });

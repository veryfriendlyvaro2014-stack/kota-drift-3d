import { $ } from './core/util.js';

export const keys = {}, touch = {};
export const typing = (e) => e.target instanceof HTMLInputElement;
addEventListener('keydown', (e) => {
  if (typing(e)) return;
  keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
[['tl', 'left'], ['tr', 'right'], ['tg', 'up'], ['tb', 'down']].forEach(([id, k]) => {
  const el = $(id); const on = (v) => (e) => { touch[k] = v; e.preventDefault(); };
  el.addEventListener('pointerdown', on(true)); el.addEventListener('pointerup', on(false)); el.addEventListener('pointerleave', on(false)); el.addEventListener('pointercancel', on(false));
});

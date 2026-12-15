// Penghubung kecil antar modul sinematik & misi (menghindari impor melingkar): quest.js mendaftar, scenes.js/busted.js memanggil.
const sceneEnd = [], bustedEnd = [];
export const onSceneEnd = (kind, m) => sceneEnd.forEach((fn) => fn(kind, m));
export const addSceneEnd = (fn) => sceneEnd.push(fn);
export const onBustedEnd = (m) => bustedEnd.forEach((fn) => fn(m));
export const addBustedEnd = (fn) => bustedEnd.push(fn);

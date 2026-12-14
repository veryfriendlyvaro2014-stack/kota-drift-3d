// state permainan yang dibaca lintas modul
// menu: null | 'shop' | 'garage'; frozen: mobil ditahan (hitung mundur balapan); raceActive: sedang jadi peserta balapan
// cine: null | 'intro' | 'auth' (layar sebelum lobi: kamera sinematik / mobil di sisi layar login)
export const game = { scripted: false, cine: null, started: false, camMode: 0, shake: 0, menu: null, frozen: false, raceActive: false };

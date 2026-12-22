// pb_jalur.js — pembagi antrean ke beberapa JALUR (tab/jendela) dengan SATU akun/login.
// Letak: ckg_bot_modular_MODULAR\ (sejajar pb_notif_ok.js). Dipakai bot layanan (mulai dari Lansia).
//
// Cara kerja: satu daftar pasien, tiap jalur mengambil pasien BERIKUTNYA yang belum dikerjakan
// (antrean bersama). Tidak ada pasien yang dikerjakan dua jalur; jalur yang cepat otomatis mengambil
// lebih banyak, jadi jumlah tiap jalur hampir sama dan tidak ada jalur yang menganggur.
//
// Jumlah jalur: env PUSAKA_JALUR (bawaan 4, 1 = seperti dulu satu jalur, maks 4).

function jumlahJalur(totalPasien, bawaan = 4) {
  const n = Math.floor(Number(process.env.PUSAKA_JALUR || bawaan));
  const diminta = Number.isFinite(n) ? Math.max(1, Math.min(4, n)) : 1;
  return Math.max(1, Math.min(diminta, Number(totalPasien) || 1));
}

const tunda = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {{jalur:Array<{nama:string}>, antrean:Array, proses:(jalur:object, item:any, indeks:number)=>Promise<void>, jedaMulaiMs?:number}} o
 */
async function jalankanBerjalur({ jalur, antrean, proses, jedaMulaiMs = 4000 }) {
  let berikut = 0;
  const hitung = new Map(jalur.map((j) => [j.nama, 0]));
  if (_penjagaAktif) _penjagaAktif.awasi(jalur);
  try {
  await Promise.all(jalur.map(async (lane, urut) => {
    if (urut > 0 && jedaMulaiMs > 0) await tunda(urut * jedaMulaiMs);   // jalur dimulai bergantian, tidak serentak
    while (true) {
      const i = berikut++;               // sinkron: tidak mungkin dua jalur mengambil nomor yang sama
      if (i >= antrean.length) break;
      hitung.set(lane.nama, hitung.get(lane.nama) + 1);
      await proses(lane, antrean[i], i);
    }
  }));
  } finally { if (_penjagaAktif) _penjagaAktif.berhenti(); }
  return Object.fromEntries(hitung);
}


// ---- Penjaga sesi login ----
// Satu PENGAWAS di latar belakang memeriksa semua jendela jalur setiap 1,5 dtk. Begitu SATU jalur ketemu
// halaman login: semua jalur berhenti (penanda globalThis.__pbSesiHabis), CAPTCHA cukup diisi di SATU jendela
// (jalur yang ketemu login lebih dulu), lalu login itu disalin ke jalur lain dan pasien yang tersentuh diulang.
let _penjagaAktif = null;
const SESI_URL_LOGIN = /sehatindonesiaku\.kemkes\.go\.id\/auth\/login/i;

function buatPenjagaSesi({ maksMenit = 30 } = {}) {
  const st = { habis: false, pemulih: null, state: null, versi: 0, tunggu: null, jalur: [], timer: null };
  const diLogin = (lane) => {
    try {
      if (!lane || !lane.context) return false;
      return lane.context.pages().some((p) => !p.isClosed() && SESI_URL_LOGIN.test(p.url()));
    } catch (_) { return false; }
  };
  async function terapkan(lane) {
    if (!st.state || (lane.versi || 0) >= st.versi) return;
    try {
      await lane.context.clearCookies();
      await lane.context.addCookies(st.state.cookies || []);
      for (const o of st.state.origins || []) {
        if (!o.localStorage || !o.localStorage.length) continue;
        try {
          await lane.page.goto(o.origin, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await lane.page.evaluate((items) => { for (const i of items) localStorage.setItem(i.name, i.value); }, o.localStorage);
        } catch (_) {}
      }
      await lane.page.goto('https://sehatindonesiaku.kemkes.go.id/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    } catch (e) { console.log('⚠ Gagal menyalin login baru ke jalur ini:', e && e.message ? e.message : e); }
    lane.versi = st.versi;
  }
  async function pulihkan(lane) {
    const batas = Date.now() + maksMenit * 60000; let n = 0, ok = false;
    try { await lane.page.bringToFront(); } catch (_) {}
    while (Date.now() < batas) {
      await tunda(2000);
      ok = lane.context.pages().some((p) => !p.isClosed() && /sehatindonesiaku\.kemkes\.go\.id/i.test(p.url()) && !/\/auth\//i.test(p.url()));
      if (ok) break;
      if (++n % 30 === 0) console.log(`⏳ Masih menunggu login ulang di jendela ${lane.nama}...`);
    }
    if (ok) {
      await tunda(1500);
      try { st.state = await lane.context.storageState(); st.versi++; lane.versi = st.versi; } catch (_) {}
      console.log('✓ Login ulang berhasil. Jalur lain menyalin login baru, lalu semua lanjut.');
    } else console.log(`⚠ Batas ${maksMenit} menit login habis; bot lanjut apa adanya.`);
    st.habis = false;
    globalThis.__pbSesiHabis = false;
  }
  function mulaiHabis(lane) {
    if (st.habis) return;
    st.habis = true; st.pemulih = lane.nama; st.state = null;
    globalThis.__pbSesiHabis = true;
    for (const l of st.jalur) l.__tersentuh = true;   // semua jalur yang sedang bekerja perlu mengulang pasiennya
    lane.__tersentuh = true;
    console.log('\n##################################################');
    console.log('# SESI LOGIN HABIS. SEMUA JALUR BERHENTI.');
    console.log(`# LOGIN ULANG HANYA di jendela jalur ${lane.nama} (isi CAPTCHA lalu klik Masuk).`);
    console.log('# Jendela jalur lain tidak perlu disentuh. Setelah masuk, bot lanjut sendiri dan mengulang pasien yang terganggu.');
    console.log('##################################################\n');
    st.tunggu = pulihkan(lane).catch(() => { st.habis = false; globalThis.__pbSesiHabis = false; });
  }
  const perluPulih = (lane) => st.habis || diLogin(lane) || !!(lane && lane.__tersentuh);
  // true bila sempat menunggu (artinya pekerjaan sebelumnya sebaiknya diulang).
  async function jaga(lane) {
    if (!st.habis && diLogin(lane)) mulaiHabis(lane);
    let menunggu = false;
    if (st.habis && st.tunggu) { menunggu = true; await st.tunggu; }
    await terapkan(lane);
    lane.__tersentuh = false;
    return menunggu;
  }
  // Pengawas latar belakang; dipanggil otomatis oleh jalankanBerjalur.
  function awasi(jalur) {
    st.jalur = jalur;
    if (st.timer) clearInterval(st.timer);
    st.timer = setInterval(() => {
      if (st.habis) return;
      for (const lane of jalur) { if (diLogin(lane)) { mulaiHabis(lane); break; } }
    }, 1500);
  }
  function berhenti() { if (st.timer) { clearInterval(st.timer); st.timer = null; } }
  const api = { jaga, perluPulih, awasi, berhenti };
  _penjagaAktif = api;
  return api;
}

// Susun jendela tiap jalur BERUNDAK (cascade) supaya keempat jendela tampak di layar, tidak saling menutupi penuh.
// Ukuran jendela tetap besar (lebar layar - 160 px) agar tampilan halaman SATUSEHAT tidak berubah.
async function aturJendelaBerundak(jalur) {
  try {
    const p0 = jalur[0] && jalur[0].page;
    if (!p0 || p0.isClosed()) return;
    const sc = await p0.evaluate(() => ({ w: window.screen.availWidth, h: window.screen.availHeight })).catch(() => null);
    if (!sc || !sc.w || !sc.h) return;
    const geser = 42, n = jalur.length;
    for (let i = 0; i < n; i++) {
      const { page, context } = jalur[i];
      if (!page || page.isClosed()) continue;
      const cdp = await context.newCDPSession(page);
      const { windowId } = await cdp.send('Browser.getWindowForTarget');
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } }).catch(() => {});
      await cdp.send('Browser.setWindowBounds', {
        windowId,
        bounds: { left: i * geser * 2, top: i * geser, width: Math.max(900, sc.w - (n - 1) * geser * 2), height: Math.max(500, sc.h - (n - 1) * geser) }
      });
      await cdp.detach().catch(() => {});
    }
    console.log('Jendela jalur disusun berundak (klik judul jendela di bilah tugas/atasnya untuk melihat tiap jalur).');
  } catch (e) { console.log('(info) susun jendela dilewati:', e && e.message ? e.message : e); }
}

module.exports = { jumlahJalur, jalankanBerjalur, buatPenjagaSesi, aturJendelaBerundak };

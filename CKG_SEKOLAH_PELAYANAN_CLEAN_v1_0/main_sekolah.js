'use strict';
// Bot CKG Sekolah (SMA/SMK Kelas 10-12) dari antrean PUSAKA (queue_sma.json), dijalankan lewat bridge_sekolah.js.
// Per siswa: CKG Sekolah > Pelayanan > sekolah > kelas > Nomor Tiket > Mulai > Mandiri > Mulai Pemeriksaan > Nakes.
// Bot TIDAK menekan "Selesaikan Layanan" (petugas menekannya sendiri di SATUSEHAT).
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { AsyncLocalStorage } = require('async_hooks');
const { jumlahJalur, jalankanBerjalur, buatPenjagaSesi } = require('../pb_jalur');
const penjaga = buatPenjagaSesi();
const { maskNik } = require('./shared/dom');
const { pastikanLogin, isiLoginOtomatis, loginSedangBerjalan } = require('./core/login');
let periksaNotifOk = async () => false, pasangPenutupNotif = () => {};
try { ({ periksaNotifOk, pasangPenutupNotif } = require('../pb_notif_ok')); } catch (_) {}
const { masukKeDetailPelayanan, bukaPelayananSekolah } = require('./core/pelayanan_sekolah');
const { jalankanMandiri } = require('./mandiri/runner_mandiri');
const { jalankanNakes } = require('./nakes/runner_nakes');
const { bacaPasien, tulisStatus } = require('./core/queue_sekolah');

const BUILD = '1.2-sesi';
const tagJalur = new AsyncLocalStorage();   // menandai baris log dengan nomor jalur

function opsi(args, nama) {
  const p = `--${nama}=`;
  const a = args.find((x) => x.startsWith(p));
  return a ? a.slice(p.length) : null;
}
const csv = (v) => '"' + String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"';

function laporan() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  fs.mkdirSync(path.resolve('hasil_sekolah'), { recursive: true });
  const f = path.resolve('hasil_sekolah', `hasil_sekolah_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.csv`);
  fs.writeFileSync(f, '﻿' + ['Waktu', 'Nomor', 'NIK', 'Nama', 'Sekolah', 'Kelas', 'Tiket', 'Hasil', 'Tahap', 'Keterangan'].map(csv).join(',') + '\r\n', 'utf8');
  return f;
}
const tambah = (f, r) => fs.appendFileSync(f, [new Date().toISOString(), r.nomor, r.nik, r.nama, r.sekolah, r.kelas, r.tiket, r.hasil, r.tahap, r.ket].map(csv).join(',') + '\r\n', 'utf8');

// Stempel jam di setiap baris log agar bagian yang lambat mudah terlihat.
{
  const asli = console.log.bind(console);
  const jam = () => { const d = new Date(); const p2 = (n) => String(n).padStart(2, '0'); return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
  console.log = (...a) => {
    const tj = tagJalur.getStore();
    if (a.length && typeof a[0] === 'string' && a[0].trim() !== '' && !/^[=\-]{5,}/.test(a[0].trim())) a[0] = `[${jam()}]${tj ? ' [' + tj + ']' : ''} ` + a[0];
    asli(...a);
  };
}

// Notifikasi SATUSEHAT "Terjadi kesalahan ... hubungi helpdesk" (popup oranye + tombol Ok) menutup halaman dan
// menghentikan bot. Tekan Ok otomatis; bot lalu lanjut/mengulang sendiri seperti biasa.
// Popup Privasi ASIK ("SAYA TELAH MEMBACA DAN MENGERTI...") bisa muncul kapan saja (login ulang, halaman dimuat ulang).
// Gulir isi popup, centang kotaknya, lalu klik Setuju.
const FIELD_EMAIL_PANTAU = 'input[type="email"], input[placeholder*="email" i]';
async function tutupPopupPrivasi(pg) {
  const teks = pg.getByText(/SAYA TELAH MEMBACA DAN MENGERTI/i).first();
  const setuju = pg.getByRole('button', { name: /^Setuju$/i }).first();
  const aktif = async () => (await setuju.isVisible({ timeout: 200 }).catch(() => false)) && (await setuju.isEnabled({ timeout: 200 }).catch(() => false));
  await pg.evaluate(() => {
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (el.scrollHeight > el.clientHeight + 40 && /(auto|scroll)/.test(cs.overflowY) && /Pemberitahuan|Privasi|Ketentuan|Pengguna|Data Pribadi/i.test(el.innerText || '')) {
        el.scrollTop = el.scrollHeight;
        el.dispatchEvent(new Event('scroll', { bubbles: true }));
      }
    }
  }).catch(() => {});
  await pg.waitForTimeout(400).catch(() => {});
  const h = await teks.evaluateHandle((node) => {
    const pola = 'input[type="checkbox"], [role="checkbox"], [aria-checked], [class*="checkbox" i]';
    const cari = (e) => (!e || !e.querySelector) ? null : ((e.matches && e.matches(pola)) ? e : e.querySelector(pola));
    let el = node.nodeType === 3 ? node.parentElement : node;
    for (let d = 0; el && d < 6; d++, el = el.parentElement) {
      const dalam = cari(el); if (dalam) return dalam;
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling) { const f = cari(s); if (f) return f; }
      for (let s = el.nextElementSibling; s; s = s.nextElementSibling) { const f = cari(s); if (f) return f; }
    }
    return null;
  }).catch(() => null);
  const el = h ? h.asElement() : null;
  const tercentang = () => el ? el.evaluate((e) => {
    const c = e.className ? String(e.className) : '';
    return !!e.checked || (e.getAttribute('aria-checked') || '').toLowerCase() === 'true' || (e.getAttribute('data-checked') || '').toLowerCase() === 'true' || /(^|[\s_-])(checked|is-checked|active|selected)([\s_-]|$)/i.test(c);
  }).catch(() => false) : Promise.resolve(false);
  if (el && !(await tercentang())) {
    await el.click({ force: true, timeout: 1500 }).catch(() => el.evaluate((e) => e.click()).catch(() => {}));
    await pg.waitForTimeout(350).catch(() => {});
  }
  if (!(await aktif())) {
    const bb = await teks.boundingBox().catch(() => null);
    if (bb) { await pg.mouse.click(bb.x - 47, bb.y + 12).catch(() => {}); await pg.waitForTimeout(450).catch(() => {}); }
  }
  for (let i = 0; i < 6 && !(await aktif()); i++) await pg.waitForTimeout(250).catch(() => {});
  if (!(await aktif())) { console.log('⚠ Popup Privasi ASIK belum bisa dicentang otomatis. Centang manual lalu klik Setuju.'); return false; }
  await setuju.click({ timeout: 1500 }).catch(() => setuju.evaluate((e) => e.click()).catch(() => {}));
  console.log('✓ Popup Privasi ASIK dicentang dan Setuju diklik otomatis.');
  await pg.waitForTimeout(800).catch(() => {});
  return true;
}

async function pasangPenutupNotifGalat(context) {
  // Pemantau dari sisi bot (klik asli Playwright, berlaku juga untuk halaman yang sudah terbuka).
  let sibuk = false;
  const privTerlihat = new WeakMap();
  const loginState = new WeakMap();
  const periksa = async () => {
    if (sibuk) return;
    sibuk = true;
    try {
      for (const pg of context.pages()) {
        if (pg.isClosed() || !/sehatindonesiaku\.kemkes\.go\.id|form\.kemkes\.go\.id/i.test(pg.url())) continue;
        // Halaman login (awal, atau sesi habis di tengah kerja) kosong: isi email/password lagi. CAPTCHA tetap manual.
        if (/\/auth\/login/i.test(pg.url())) {
          const st = loginState.get(pg) || { n: 0, t: 0 };
          if (Date.now() - st.t > 15000 && st.n < 40) {
            const v = await pg.locator(FIELD_EMAIL_PANTAU).first().inputValue({ timeout: 300 }).catch(() => null);
            const vp = await pg.locator('input[type="password"]').first().inputValue({ timeout: 300 }).catch(() => null);
            if (v === '' || vp === '') {
              st.t = Date.now(); st.n++; loginState.set(pg, st);
              console.log('↷ Halaman login terlihat kosong, mengisi email/password otomatis...');
              await isiLoginOtomatis(pg).catch(() => {});
            }
          }
          continue;
        }
        loginState.delete(pg);          // keluar dari halaman login -> hitungan isi-ulang dimulai dari awal
        // Popup Privasi: beri waktu 3 pemeriksaan berturut-turut (~2 dtk) agar alur login bot sendiri sempat menanganinya dulu.
        const priv = pg.getByText(/SAYA TELAH MEMBACA DAN MENGERTI/i).first();
        if (await priv.isVisible({ timeout: 80 }).catch(() => false)) {
          if (loginSedangBerjalan()) continue;        // alur login bot sedang menanganinya sendiri
          const n = (privTerlihat.get(pg) || 0) + 1;
          privTerlihat.set(pg, n);
          if (n >= 3 && n <= 12) { await tutupPopupPrivasi(pg); }
          continue;
        }
        privTerlihat.delete(pg);
        await periksaNotifOk(pg);          // dialog ber-tombol Ok (apa pun tulisannya) -> klik Ok
      }
    } catch (_) {}
    sibuk = false;
  };
  const t = setInterval(periksa, 700);
  if (t.unref) t.unref();
  context.on('close', () => clearInterval(t));
}

async function prosesSatu(page, p) {
  // rowExcel = isi antrean PUSAKA (header sama dengan yang dibaca modul Mandiri/Nakes).
  const rowExcel = { ...p.row, Sekolah: p.sekolah, Kelas: p.kelas, 'Nomor Tiket': p.nomorTiket, 'Finalisasi Layanan': 'Tidak' };
  const pasien = { rowExcel: p.nomor, sekolah: p.sekolah, kelas: p.kelas, nik: p.nik, tiket: p.nomorTiket, nama: p.namaLengkap, tanggalLahir: rowExcel['Tanggal Lahir'] || '', jenisKelamin: rowExcel['Jenis Kelamin'] || '', raw: rowExcel };

  const masuk = await masukKeDetailPelayanan(page, pasien);
  if (!masuk.ok) return { hasil: 'GAGAL', tahap: masuk.status, ket: 'Gagal masuk detail pelayanan. Siswa dilewati; antrean dilanjutkan.' };
  if (masuk.status === 'SELESAI') return { hasil: 'SUDAH_SELESAI', tahap: 'PELAYANAN', ket: 'Sudah di tab Selesai Pemeriksaan; tidak diinput ulang.' };
  if (!(await jalankanMandiri(page, rowExcel))) return { hasil: 'GAGAL', tahap: 'MANDIRI', ket: 'Berhenti di pemeriksaan Mandiri (lihat log).' };
  if (!(await jalankanNakes(page, rowExcel))) return { hasil: 'GAGAL', tahap: 'NAKES', ket: 'Berhenti di pemeriksaan Nakes (lihat log).' };
  return { hasil: 'BERHASIL', tahap: 'FORM', ket: 'Mandiri dan Nakes terisi. Selesaikan Layanan belum ditekan.' };
}

async function main() {
  const args = process.argv.slice(2);
  const queuePath = opsi(args, 'pusaka-queue') || path.resolve(__dirname, '..', '..', '..', 'data', 'ckg', 'queue_sma.json');
  const semua = args.includes('--semua');
  const batas = Number(opsi(args, 'batas') || Number.MAX_SAFE_INTEGER);

  // Mode GABUNGAN (satu login untuk semua kelas): PUSAKA_SEKOLAH_GABUNGAN = JSON [{queue, dir, ids:[...]}, ...]
  // Tanpa itu: mode lama satu antrean (PUSAKA_SEKOLAH_QUEUE_IDS + --pusaka-queue).
  let sumber;
  if (process.env.PUSAKA_SEKOLAH_GABUNGAN) {
    try { sumber = JSON.parse(process.env.PUSAKA_SEKOLAH_GABUNGAN); } catch (_) { throw new Error('PUSAKA_SEKOLAH_GABUNGAN bukan JSON yang valid.'); }
    if (!Array.isArray(sumber) || !sumber.length) throw new Error('PUSAKA_SEKOLAH_GABUNGAN kosong.');
  } else {
    const idsLama = String(process.env.PUSAKA_SEKOLAH_QUEUE_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!semua && idsLama.length === 0) throw new Error('Tidak ada ID antrean. Jalankan dari tombol di PUSAKA atau pakai --semua.');
    sumber = [{ queue: queuePath, dir: process.env.PUSAKA_SEKOLAH_STATUS_DIRNAME || 'status_sma', ids: idsLama }];
  }
  const galatSemua = [];
  let pasienSemua = [];
  for (const sm of sumber) {
    for (const id of sm.ids) if (!/^[a-f0-9]{16}$/.test(id)) throw new Error('ID antrean tidak valid.');
    process.env.PUSAKA_SEKOLAH_STATUS_DIRNAME = sm.dir;
    const d = bacaPasien(sm.queue, { allowedIds: new Set(sm.ids), semua: semua && !process.env.PUSAKA_SEKOLAH_GABUNGAN });
    for (const e of d.galat) {
      if (e.queueId) tulisStatus(sm.queue, e.queueId, { status: 'GAGAL', progress: e.message, tahap: 'VALIDASI DATA' });
      galatSemua.push(e);
    }
    for (const p of d.pasien) { p.queuePath = sm.queue; p.statusDir = sm.dir; pasienSemua.push(p); }
  }
  // Kelompokkan per sekolah lalu kelas supaya pindah sekolah/kelas di SATUSEHAT seminimal mungkin.
  const kelasNo = (p) => { const m = String(p.kelas || '').match(/\d+/); return m ? Number(m[0]) : 99; };
  pasienSemua.sort((a, b) => String(a.sekolah).localeCompare(String(b.sekolah)) || kelasNo(a) - kelasNo(b));
  const data = { pasien: pasienSemua, galat: galatSemua };
  const pasien = data.pasien.slice(0, batas);
  if (!pasien.length) throw new Error('Tidak ada siswa valid untuk diproses.');

  const lap = laporan();
  for (const e of data.galat) tambah(lap, { nomor: e.nomor, nik: e.nik, nama: '', sekolah: '', kelas: '', tiket: '', hasil: 'DATA_TIDAK_VALID', tahap: 'PUSAKA', ket: e.message });

  console.log('\n========================================\n CKG SEKOLAH - INPUT MULTI-SISWA (DARI PUSAKA)\n========================================');
  console.log(` BUILD BOT SEKOLAH: v${BUILD}`);
  console.log(`Siswa dalam antrean: ${pasien.length} | data tidak valid: ${data.galat.length}`);
  console.log('Laporan:', lap);
  console.log('CATATAN: Mandiri diisi dulu, lalu Mulai Pemeriksaan, lalu Nakes. Bot TIDAK menekan "Selesaikan Layanan".');

  const ring = { BERHASIL: 0, SUDAH_SELESAI: 0, GAGAL: 0 };
  const nJalur = jumlahJalur(pasien.length);
  const browser = await chromium.launch({ headless: false, channel: 'chrome' }).catch(() => chromium.launch({ headless: false }));
  const context = await browser.newContext({ viewport: null });
  await pasangPenutupNotifGalat(context);
  const page0 = await context.newPage();
  const jalurAktif = [];

  // Memproses SATU siswa di satu jalur (isi sama seperti loop lama; hanya page/context milik jalur itu).
  const prosesSiswa = async (lane, p, i) => {
    console.log(`\n========================================\n SISWA ${i + 1}/${pasien.length} - ${p.namaLengkap}\n========================================`);
    console.log('NIK:', maskNik(p.nik), '| Sekolah:', p.sekolah, '|', p.kelas, '| Tiket:', p.nomorTiket);
    let r;
    for (let coba = 0; ; coba++) {
    await penjaga.jaga(lane);
    try {
      process.env.PUSAKA_SEKOLAH_STATUS_DIRNAME = p.statusDir; tulisStatus(p.queuePath, p.queueId, { status: 'DIPROSES', progress: `Siswa ${i + 1}/${pasien.length} sedang diproses`, tahap: 'PELAYANAN SEKOLAH' });
      r = await prosesSatu(lane.page, p);
    } catch (err) {
      r = { hasil: 'GAGAL', tahap: 'ERROR TIDAK TERDUGA', ket: err && err.message ? err.message : String(err) };
      console.log('❌ ERROR SISWA DILOKALISIR:', err && err.stack ? err.stack : err);
    }
    if (r.hasil === 'GAGAL' && coba < 2 && penjaga.perluPulih(lane)) { console.log('↻ Sesi habis saat memproses; ini diulang setelah login ulang.'); continue; }
    break;
    }
    tambah(lap, { nomor: p.nomor, nik: p.nik, nama: p.namaLengkap, sekolah: p.sekolah, kelas: p.kelas, tiket: p.nomorTiket, ...r });
    const selesai = ['BERHASIL', 'SUDAH_SELESAI'].includes(r.hasil);
    process.env.PUSAKA_SEKOLAH_STATUS_DIRNAME = p.statusDir;
    tulisStatus(p.queuePath, p.queueId, { status: selesai ? 'SELESAI' : 'GAGAL', progress: selesai ? r.ket : `${r.tahap}: ${r.ket}`, tahap: r.tahap });
    ring[r.hasil] = (ring[r.hasil] || 0) + 1;
    console.log(`\nHASIL SISWA: ${r.hasil}\nTAHAP: ${r.tahap}\n${r.ket}`);

    // Bersihkan tab sisa HANYA di jendela (context) milik jalur ini; jalur lain tidak tersentuh.
    for (const pg of lane.context.pages()) if (pg !== lane.page && !pg.isClosed()) await pg.close().catch(() => {});
    if (lane.page.isClosed()) lane.page = await lane.context.newPage();
  };

  try {
    await bukaPelayananSekolah(page0);
    await pastikanLogin(page0);
    if (!/ckg-pelayanan-sekolah/i.test(page0.url())) await bukaPelayananSekolah(page0);
    jalurAktif.push({ nama: 'J1', context, page: page0 });

    // Jalur 2..N: jendela sendiri, sesi login DISALIN dari jalur 1 (tanpa CAPTCHA lagi).
    if (nJalur > 1) {
      console.log(`\nMenyiapkan ${nJalur - 1} jalur tambahan (login yang sama, jendela terpisah)...`);
      const state = await context.storageState();
      for (let k = 2; k <= nJalur; k++) {
        const nama = 'J' + k;
        let ctx2 = null;
        try {
          ctx2 = await browser.newContext({ viewport: null, storageState: state });
          await pasangPenutupNotifGalat(ctx2);
          const pg2 = await ctx2.newPage();
          await tagJalur.run(nama, async () => {
            await bukaPelayananSekolah(pg2);
            await pastikanLogin(pg2);
            if (/\/auth\/login/i.test(pg2.url())) throw new Error('SESI LOGIN TIDAK TERBAWA');
            if (!/ckg-pelayanan-sekolah/i.test(pg2.url())) await bukaPelayananSekolah(pg2);
          });
          jalurAktif.push({ nama, context: ctx2, page: pg2 });
          console.log(`✓ [${nama}] siap.`);
        } catch (e) {
          console.log(`⚠ [${nama}] gagal disiapkan: ${e && e.message ? e.message : e} — jalur dilewati, antrean dikerjakan jalur lain.`);
          if (ctx2) await ctx2.close().catch(() => {});
        }
      }
    }
    console.log(`\nJALUR AKTIF: ${jalurAktif.length} dari ${nJalur} (${jalurAktif.map((j) => j.nama).join(', ')}) | siswa: ${pasien.length}`);

    const bagi = await jalankanBerjalur({
      jalur: jalurAktif,
      antrean: pasien,
      proses: (lane, p, i) => tagJalur.run(lane.nama, () => prosesSiswa(lane, p, i))
    });
    console.log('Siswa per jalur:', Object.entries(bagi).map(([k, v]) => `${k}=${v}`).join(' | '));
  } finally {
    await browser.close().catch(() => {});
  }
  console.log('\n========================================\n RINGKASAN\n========================================');
  console.log('Berhasil:', ring.BERHASIL, '| Sudah selesai:', ring.SUDAH_SELESAI, '| Gagal:', ring.GAGAL, '| Data tidak valid:', data.galat.length);
  console.log('Laporan:', lap);
}

main().catch((err) => { console.error('\nERROR UTAMA SEKOLAH:', err && err.stack ? err.stack : err); process.exitCode = 1; });

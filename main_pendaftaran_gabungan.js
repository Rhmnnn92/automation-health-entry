// main_pendaftaran_gabungan.js
// ============================================================
// LETAKKAN FILE INI DI: ckg_bot_modular_MODULAR\  (folder INDUK,
// sejajar dengan folder CKG_SEKOLAH_PENDAFTARAN_v0_1 dan
// CKG_DEWASA_PENDAFTARAN_PUSAKA_V0_2_1 — BUKAN di dalam salah satu
// folder itu).
//
// Kalau nama folder Sekolah/Dewasa di komputer Anda beda dari 2
// konstanta di bawah (SEKOLAH_DIR / DEWASA_DIR), tinggal ubah 2
// baris itu saja.
//
// v0.3 (2026-09-28): 3 JALUR dalam 1 browser + 1 sesi login:
//   - Dewasa 1 (tab ke-2) -> env PUSAKA_CKG_DEWASA1_IDS
//   - Dewasa 2 (tab ke-3) -> env PUSAKA_CKG_DEWASA2_IDS
//   - Sekolah  (tab ke-1) -> env PUSAKA_CKG_SEKOLAH_IDS (seperti dulu)
// v0.4 (2026-09-28): ditambah JALUR KE-4 (Dewasa 3):
//   - Dewasa 3 (tab tambahan) -> env PUSAKA_CKG_DEWASA3_IDS
// Sebuah jalur HANYA aktif kalau daftar ID-nya tidak kosong. Dewasa 1,
// Dewasa 2, dan Dewasa 3 memakai file queue Dewasa yang SAMA, tetapi
// dengan daftar ID terpisah (tidak boleh tumpang tindih — dicek di sini,
// dicek pasangan demi pasangan). Bagian bot yang membuka tab per jalur
// dan menjalankan loop (lihat main()) SUDAH berbasis array sejak v0.3,
// jadi menambah jalur ke-3 di tentukanJalurDewasa() saja cukup — tidak
// ada perubahan lain yang diperlukan di main().
//
// KOMPATIBILITAS BRIDGE LAMA: kalau SEMUA env baru
// (PUSAKA_CKG_DEWASA1_IDS / PUSAKA_CKG_DEWASA2_IDS / PUSAKA_CKG_DEWASA3_IDS)
// sama sekali tidak di-set, perilaku persis seperti v0.2: 1 jalur Dewasa
// memakai env lama PUSAKA_CKG_DAFTAR_QUEUE_IDS (kosong = semua, seperti dulu).
//
// MODE BARU (OPSIONAL) — tidak menggantikan sistem lama.
//
// Menjalankan Bot Pendaftaran CKG Sekolah dan Bot Pendaftaran CKG
// Dewasa BENAR-BENAR BERSAMAAN (paralel), tetapi dalam SATU browser +
// SATU context (= SATU sesi login SATUSEHAT), memakai beberapa tab/page
// terpisah.
//
// ATURAN YANG DIPEGANG:
// - Queue Sekolah & Dewasa TETAP TERPISAH TOTAL. Tidak digabung.
// - runner_pendaftaran_dewasa.js, core/login.js, core/navigasi.js,
//   core/privasi.js, school_registration.js: TIDAK DIUBAH SAMA SEKALI.
// - main_pendaftaran_sekolah.js: HANYA ditambah module.exports + guard
//   require.main (lihat catatan v0.3 di file itu) — perilaku "node
//   main_pendaftaran_sekolah.js" (jalan sendiri / lewat Bridge) 100%
//   identik seperti sebelumnya.
// - Bridge Sekolah (port 3212) & main_pendaftaran_dewasa.js LAMA masih
//   bisa dipakai apa adanya untuk jalan sendiri-sendiri. File ini
//   murni tambahan/opsi baru, dijalankan manual dari CMD:
//     node main_pendaftaran_gabungan.js --pusaka-queue-dewasa=<path json>
//   dengan env PUSAKA_CKG_SEKOLAH_IDS=<id1,id2,...> di-set dulu untuk
//   pilih siswa Sekolah yang mau diproses (sama seperti yang di-set
//   Bridge lewat spawn env).
//
// CATATAN RISIKO (sudah dikomunikasikan, mode paralel dipilih sadar
// akan ini — lihat riwayat diskusi untuk detail):
// 1. Belum ada kepastian 100% bahwa berbagi 1 context menghilangkan
//    "Akun dipakai orang lain" — bisa saja SATUSEHAT juga mendeteksi
//    banyak-tab di sisi lain (token rotation dsb). Uji dengan jumlah
//    kecil dulu (1-2 siswa/pasien) sebelum batch besar. Dengan hingga
//    4 tab (Dewasa 1+2+3 + Sekolah) risiko ini sedikit lebih besar
//    daripada 2-3 tab, dan komputer perlu cukup kuat menjalankan
//    beberapa Chromium/tab sekaligus.
// 2. cobaLoginUlangDiTengahAntrean() di runner_pendaftaran_dewasa.js
//    bisa memicu prompt CMD kapan saja kalau sesi Dewasa habis di
//    tengah antrean. Karena sekarang 1 proses Node yang sama, kalau
//    ini kebetulan bertabrakan dengan aktivitas jalur lain (apalagi
//    kalau Dewasa 1 dan Dewasa 2 sama-sama kena), tampilan CMD bisa
//    membingungkan (bukan crash, cuma kurang rapi).
//    Tidak di-lock dari sini karena harus menyentuh login.js yang
//    diminta tidak diubah.
// 3. Bot Sekolah (processStudent/school_registration) TIDAK punya
//    mekanisme re-login mid-batch seperti Dewasa — kalau sesi Sekolah
//    mati di tengah antrean, sisa siswa akan gagal diam-diam (lihat
//    log run sebelumnya). Ini pre-existing, bukan disebabkan mode
//    gabungan ini.
// 4. (v0.3) Dewasa 1 & Dewasa 2 menulis ke file queue JSON yang sama
//    dari 1 proses Node. Aman kalau tulisnya sinkron (fs.*Sync) di
//    core/pusaka_queue_pendaftaran.js; kalau ternyata async, perlu
//    dicek. Laporan (laporan_pendaftaran) dipakai bersama oleh kedua
//    jalur supaya tidak saling menimpa.
// ============================================================

const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
const { chromium } = require('playwright');
let periksaNotifOk = async () => false, pasangPenutupNotif = () => {};
try { ({ periksaNotifOk, pasangPenutupNotif } = require('./pb_notif_ok')); } catch (_) {}

// ---- SESUAIKAN 2 BARIS INI kalau nama folder Anda berbeda ----
const SEKOLAH_DIR = path.join(__dirname, 'CKG_SEKOLAH_PENDAFTARAN_v0_1');
const DEWASA_DIR = path.join(__dirname, 'CKG_DEWASA_PENDAFTARAN_PUSAKA_V0_2_1');
// ----------------------------------------------------------------

// --- .env: load dari kedua subfolder, tidak saling menimpa ---
const envCandidates = [
  process.env.PUSAKA_CKG_GABUNGAN_ENV,
  path.join(SEKOLAH_DIR, '.env'),
  path.join(DEWASA_DIR, '.env'),
  path.join(__dirname, '.env')
].filter(Boolean);
for (const envPath of envCandidates) {
  if (fs.existsSync(envPath)) dotenv.config({ path: envPath, override: false });
}

// ---- reuse SEKOLAH (bisa di-require tanpa auto-jalan, lihat v0.3 di file itu) ----
const sekolahMain = require(path.join(SEKOLAH_DIR, 'main_pendaftaran_sekolah'));
const { pastikanLogin, loadQueue, updateStatus, parseIds } = sekolahMain;
const { processStudent } = require(path.join(SEKOLAH_DIR, 'school_registration'));

// ---- reuse DEWASA (sudah modular, tidak diubah sama sekali) ----
const { validasiLoginEnv } = require(path.join(DEWASA_DIR, 'core', 'login'));
const { tanganiPopupPrivasiASIK } = require(path.join(DEWASA_DIR, 'core', 'privasi'));
const { bukaCariIndividu } = require(path.join(DEWASA_DIR, 'core', 'navigasi'));
const { prosesPasienPendaftaranDewasa } = require(path.join(DEWASA_DIR, 'core', 'runner_pendaftaran_dewasa'));
const {
  readPatientsFromPusakaPendaftaran,
  tulisStatusPendaftaran
} = require(path.join(DEWASA_DIR, 'core', 'pusaka_queue_pendaftaran'));
const {
  buatPathLaporan,
  mulaiLaporan,
  tambahLaporan
} = require(path.join(DEWASA_DIR, 'core', 'laporan_pendaftaran'));

const BUILD = '0.4';
const SATUSEHAT_HOME = 'https://sehatindonesiaku.kemkes.go.id/';

// Baca daftar ID antrean Dewasa dari env tertentu. Kosong -> Set kosong.
function bacaIdDewasaDariEnv(namaEnv) {
  const raw = String(process.env[namaEnv] || '').trim();
  if (!raw) return new Set();
  const ids = raw.split(',').map(v => v.trim()).filter(Boolean);
  for (const id of ids) {
    if (!/^[a-f0-9]{16}$/.test(id)) throw new Error(`Daftar ID antrean Dewasa (PUSAKA) tidak valid di env ${namaEnv}.`);
  }
  return new Set(ids);
}

// Tentukan jalur Dewasa yang aktif. Lihat "KOMPATIBILITAS BRIDGE LAMA" di atas.
function tentukanJalurDewasa() {
  const adaEnvBaru = process.env.PUSAKA_CKG_DEWASA1_IDS !== undefined
    || process.env.PUSAKA_CKG_DEWASA2_IDS !== undefined
    || process.env.PUSAKA_CKG_DEWASA3_IDS !== undefined;

  if (!adaEnvBaru) {
    // Mode lama (v0.2): 1 jalur Dewasa, env lama. Kosong = semua (seperti dulu).
    return [{ nama: 'DEWASA', ids: bacaIdDewasaDariEnv('PUSAKA_CKG_DAFTAR_QUEUE_IDS'), legacy: true }];
  }

  const daftar = [
    ['Dewasa 1', bacaIdDewasaDariEnv('PUSAKA_CKG_DEWASA1_IDS')],
    ['Dewasa 2', bacaIdDewasaDariEnv('PUSAKA_CKG_DEWASA2_IDS')],
    ['Dewasa 3', bacaIdDewasaDariEnv('PUSAKA_CKG_DEWASA3_IDS')]
  ];

  // Cegah 1 pasien diproses 2 tab sekaligus — dicek tiap pasangan jalur.
  for (let i = 0; i < daftar.length; i++) {
    for (let j = i + 1; j < daftar.length; j++) {
      for (const id of daftar[i][1]) {
        if (daftar[j][1].has(id)) {
          throw new Error(`ID antrean ${id} ada di ${daftar[i][0]} DAN ${daftar[j][0]} — tidak boleh tumpang tindih.`);
        }
      }
    }
  }

  return daftar
    .filter(([, ids]) => ids.size)
    .map(([nama, ids]) => ({ nama: nama.toUpperCase(), ids, legacy: false }));
}

function resolveQueuePathDewasa() {
  const queueArg = process.argv.slice(2).find(a => a.startsWith('--pusaka-queue-dewasa='));
  return queueArg
    ? path.resolve(queueArg.slice('--pusaka-queue-dewasa='.length))
    : path.resolve(process.env.PUSAKA_CKG_DAFTAR_QUEUE || path.join(DEWASA_DIR, '..', '..', '..', 'data', 'ckg', 'pendaftaran_dewasa_queue.json'));
}

function hasilLogDewasa(patient, result) {
  return {
    rowNumber: patient.sourceRowNumber,
    nik: patient.nik,
    nama: patient.namaLengkap,
    status: result.status,
    tahap: result.tahap || '',
    nomorTiket: result.nomorTiket || patient.nomorTiket || '',
    keterangan: result.keterangan || result.code || ''
  };
}

function patchRuntimeDewasaDariHasil(result) {
  const patch = {
    status: result.status,
    tahap: result.tahap || '',
    keterangan: result.keterangan || result.code || '',
    nomor_tiket: result.nomorTiket || ''
  };
  if (result.riwayat) {
    patch.puskesmas_pemeriksa = result.riwayat.puskesmas || '';
    patch.tanggal_pemeriksaan_sebelumnya = result.riwayat.tanggal || '';
    patch.layanan_sebelumnya = result.riwayat.layanan || '';
  }
  return patch;
}

// ------------------------------------------------------------------
// LOOP SEKOLAH — logika loop disalin persis dari isi
// jalankanBotSekolahMandiri() di main_pendaftaran_sekolah.js, HANYA
// bagian "buat browser sendiri + pastikanLogin sendiri" yang dilepas
// (browser & login sudah ditangani orchestrator ini). Body proses
// per-siswa (processStudent, updateStatus, format status) TIDAK diubah.
// ------------------------------------------------------------------
async function jalankanLoopSekolah(pageSekolah) {
  const ids = parseIds();
  if (!ids.length) {
    console.log('[SEKOLAH] Tidak ada ID antrean dari PUSAKA (env PUSAKA_CKG_SEKOLAH_IDS kosong) — loop Sekolah dilewati.');
    return { sukses: 0, gagal: 0 };
  }
  const queue = await loadQueue(ids);
  if (!queue.length) {
    console.log('[SEKOLAH] Antrean tidak ditemukan / sudah selesai.');
    return { sukses: 0, gagal: 0 };
  }

  console.log('');
  console.log('[SEKOLAH] ============================================');
  console.log('[SEKOLAH]  MULAI LOOP PENDAFTARAN CKG SEKOLAH');
  console.log('[SEKOLAH] ============================================');
  console.log(`[SEKOLAH] Jumlah siswa pada run ini: ${queue.length}`);

  let sukses = 0, gagal = 0;

  for (let i = 0; i < queue.length; i++) {
    const p = queue[i];
    console.log(`\n[SEKOLAH][${i + 1}/${queue.length}] ${p.nama}`);
    await updateStatus(p.id, 'SEDANG_DIPROSES', `Pendaftaran siswa ${i + 1}/${queue.length} sedang diproses`).catch(() => {});
    try {
      const result = await processStudent(pageSekolah, p);
      const statusKirim = result.status || 'SUDAH_HADIR';
      const extra = {};
      if (result.puskesmas_pemeriksa) extra.puskesmas_pemeriksa = result.puskesmas_pemeriksa;
      if (result.tanggal_pemeriksaan_riwayat) extra.tanggal_pemeriksaan_riwayat = result.tanggal_pemeriksaan_riwayat;
      if (result.layanan) extra.layanan = result.layanan;
      if (result.sekolah_riwayat) extra.sekolah_riwayat = result.sekolah_riwayat;
      if (result.kelas_riwayat) extra.kelas_riwayat = result.kelas_riwayat;
      await updateStatus(p.id, statusKirim, result.message || 'Berhasil Hadir', result.ticket || '', extra);
      sukses++;
      const labelStatus = statusKirim === 'SUDAH_DIPERIKSA_PAGERAGEUNG' ? 'SUDAH DIPERIKSA (PAGERAGEUNG)'
        : statusKirim === 'SUDAH_DIPERIKSA_PUSKESMAS_LAIN' ? 'SUDAH DIPERIKSA (PUSKESMAS LAIN)'
        : 'SUDAH HADIR';
      console.log(`[SEKOLAH] ✓ SELESAI: ${p.nama} — ${labelStatus}${result.ticket ? ' — Tiket ' + result.ticket : ''}`);
    } catch (err) {
      const code = err && err.code === 'DATA_TIDAK_VALID' ? 'DATA_TIDAK_VALID' : 'GAGAL';
      const msg = err && err.message ? err.message : String(err);
      await updateStatus(p.id, code, msg).catch(() => {});
      gagal++;
      console.error(`[SEKOLAH] ❌ ${p.nama}: ${msg}`);
      // Jaring pengaman tambahan (belum ada di file asli): kalau
      // ternyata sesi ikut mati di tengah loop Sekolah, minimal ada
      // jejak jelas di log alih-alih diam-diam gagal terus 1 per 1.
      if (/\/auth\/login(?:[/?#]|$)/i.test(pageSekolah.url())) {
        console.error('[SEKOLAH] ⚠ Terdeteksi halaman balik ke /auth/login — sesi Sekolah kemungkinan HABIS di tengah antrean. Sisa siswa akan terus gagal sampai login ulang manual.');
      }
    }
  }

  console.log('');
  console.log(`[SEKOLAH] SELESAI — berhasil: ${sukses}, gagal: ${gagal}`);
  return { sukses, gagal };
}

// ------------------------------------------------------------------
// LOOP DEWASA (per jalur) — logika loop disalin persis dari
// main_pendaftaran_dewasa.js, HANYA bagian "buat browser sendiri +
// mulaiSesiPendaftaranDewasa (yang memaksa login ulang)" yang dilepas.
// prosesPasienPendaftaranDewasa per-pasien TIDAK diubah.
//
// v0.3: dipanggil sekali per jalur (Dewasa 1 / Dewasa 2), masing-masing
// dengan tab, daftar ID (jalur.ids), dan tag log sendiri. Laporan dipakai
// bersama. Data tidak valid dari validasi lokal (sumber.errors) hanya
// ditangani oleh jalur yang diberi tanganiErrorValidasi=true (jalur
// pertama), supaya tidak ditulis dua kali.
// ------------------------------------------------------------------
async function jalankanLoopDewasa(pageDewasa, jalur, queuePath, laporan, tanganiErrorValidasi) {
  const tag = `[${jalur.nama}]`;
  const allowedIds = jalur.ids;
  const sumber = readPatientsFromPusakaPendaftaran(queuePath, {
    allowedIds: allowedIds.size ? allowedIds : null
  });

  console.log('');
  console.log(`${tag} ============================================`);
  console.log(`${tag}  MULAI LOOP PENDAFTARAN CKG DEWASA`);
  console.log(`${tag} ============================================`);
  console.log(`${tag} Antrean        : ${queuePath}`);
  console.log(`${tag} Siap diproses  : ${sumber.patients.length}`);
  console.log(`${tag} Data tidak valid lokal: ${sumber.errors.length}`);
  console.log(`${tag} Laporan        : ${laporan}`);

  if (tanganiErrorValidasi) {
    for (const err of sumber.errors) {
      if (err.queueId) {
        tulisStatusPendaftaran(queuePath, err.queueId, {
          status: 'GAGAL',
          tahap: 'VALIDASI_DATA_PUSAKA',
          keterangan: err.message
        });
      }
      tambahLaporan(laporan, {
        rowNumber: err.rowNumber,
        nik: err.nik,
        nama: '',
        status: 'GAGAL',
        tahap: 'VALIDASI_DATA_PUSAKA',
        nomorTiket: '',
        keterangan: err.message
      });
    }
  }

  if (!sumber.patients.length) {
    console.log(`${tag} Tidak ada pasien yang perlu diproses.`);
    return { sukses: 0, gagal: 0, dataTidakValid: 0 };
  }

  let sukses = 0, gagal = 0, dataTidakValid = 0;

  for (let i = 0; i < sumber.patients.length; i++) {
    const patient = sumber.patients[i];
    console.log('');
    console.log(`${tag} ######## PASIEN ${i + 1}/${sumber.patients.length} — ${patient.namaLengkap || ''} ########`);

    tulisStatusPendaftaran(queuePath, patient.queueId, {
      status: 'DIPROSES',
      tahap: 'MULAI',
      keterangan: 'Bot pendaftaran (mode paralel) sedang memproses peserta.'
    });

    let result;
    // v0.2.67: sama seperti fix di main_pendaftaran_dewasa.js standalone —
    // peserta yang statusnya sudah BERHASIL_DAFTAR (dari run sebelumnya,
    // sudah punya nomor tiket) tetap ikut diproses ulang lewat "Daftar
    // Baru" oleh loop ini (readPatientsFromPusakaPendaftaran menyertakan
    // status ini, cuma didorong ke ekor batch — lihat pusaka_queue_pendaftaran.js).
    // Akibatnya peserta yang sudah terdaftar didaftarkan ULANG dan situs
    // menolaknya (kadang lewat popup "Pendaftaran Gagal" generik), lalu
    // dilaporkan GAGAL padahal sebenarnya sudah beres. Bot ini juga tidak
    // menjalankan Konfirmasi Hadir/Pelayanan/Mandiri/Nakes, jadi tidak ada
    // gunanya menyentuh browser lagi untuk peserta ini — lewati.
    if (patient.statusPendaftaran === 'BERHASIL_DAFTAR' && patient.nomorTiket) {
      console.log(`${tag} ℹ Peserta ini sudah BERHASIL_DAFTAR sebelumnya (No. Tiket: ${patient.nomorTiket}) — dilewati, TIDAK didaftarkan ulang.`);
      result = {
        status: 'BERHASIL_DAFTAR',
        tahap: 'SELESAI',
        nomorTiket: patient.nomorTiket,
        keterangan: 'Sudah terdaftar dari run sebelumnya — dilewati otomatis, tidak didaftarkan ulang.'
      };
    } else try {
      result = await prosesPasienPendaftaranDewasa(pageDewasa, patient);
    } catch (err) {
      // v0.2.1 (gabungan): cetak pesan+stack asli LANGSUNG, simpan
      // screenshot debug, dan sertakan pesannya di keterangan (disamakan
      // dengan penanganan di main_pendaftaran_dewasa.js).
      const pesanAsli = err && err.message ? err.message : String(err);
      console.log(`\n${tag} ❌ EXCEPTION tak terduga saat memproses pasien ini: ${pesanAsli}`);
      if (err && err.stack) console.log(err.stack);
      try {
        const stampErr = new Date().toISOString().replace(/[:.]/g, '-');
        const tagFile = jalur.nama.replace(/\s+/g, '').toLowerCase();
        const shotPath = path.join(DEWASA_DIR, 'debug-dropdown-pencarian-dewasa', `exception-gabungan-${tagFile}-${stampErr}.png`);
        fs.mkdirSync(path.dirname(shotPath), { recursive: true });
        await pageDewasa.screenshot({ path: shotPath }).catch(() => {});
        console.log(`${tag}   Screenshot debug exception: ${shotPath}`);
      } catch (_) {}

      result = {
        status: 'GAGAL',
        tahap: 'EXCEPTION',
        code: pesanAsli,
        keterangan: `Pasien dilewati; antrean dilanjutkan. (${pesanAsli})`
      };
    }

    const patch = patchRuntimeDewasaDariHasil(result);
    if (!patch.nomor_tiket) patch.nomor_tiket = patient.nomorTiket || '';
    tulisStatusPendaftaran(queuePath, patient.queueId, patch);
    tambahLaporan(laporan, hasilLogDewasa(patient, result));

    // v0.2.70: status 'DATA_TIDAK_VALID' (kegagalan data permanen, mis.
    // "data identitas tidak cocok") HARUS dihitung terpisah dari sukses.
    if (result.status === 'DATA_TIDAK_VALID') dataTidakValid++;
    else if (result.status === 'GAGAL' || result.status === 'ERROR') gagal++;
    else sukses++;

    console.log(`${tag} STATUS AKHIR: ${result.status}`);
    if (result.keterangan) console.log(`${tag} Keterangan  : ${result.keterangan}`);
    if (result.code && result.code !== result.keterangan) console.log(`${tag} Kode        : ${result.code}`);
    if (result.nomorTiket) console.log(`${tag} No. Tiket   : ${result.nomorTiket}`);

    await pageDewasa.waitForTimeout(500).catch(() => {});
  }

  console.log('');
  console.log(`${tag} SELESAI — berhasil: ${sukses}, gagal: ${gagal}, data tidak valid: ${dataTidakValid}`);
  return { sukses, gagal, dataTidakValid };
}

// ------------------------------------------------------------------
// Setelah login SEKALI (lewat tab Sekolah), siapkan tab Dewasa TANPA
// login ulang: goto ke domain SATUSEHAT dulu (supaya page.url() punya
// origin valid — bukaCariIndividuLewatRoute di navigasi.js butuh ini),
// lalu tangani popup Privasi (aman dipanggil meski popup tidak
// muncul), lalu buka Cari/Daftarkan Individu.
// ------------------------------------------------------------------
async function siapkanTabDewasaSetelahLoginBersama(pageDewasa, tag) {
  console.log('');
  console.log(`${tag} Menyiapkan tab dari sesi yang sudah login (tanpa login ulang)...`);

  await pageDewasa.goto(SATUSEHAT_HOME, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  await pageDewasa.waitForTimeout(1000);

  const privasiOk = await tanganiPopupPrivasiASIK(pageDewasa);
  if (!privasiOk) throw new Error(`Popup Privasi pada tab ${tag} belum selesai.`);

  const cariOk = await bukaCariIndividu(pageDewasa);
  if (!cariOk) throw new Error(`Gagal membuka Cari/Daftarkan Individu di tab ${tag}.`);

  console.log(`${tag} ✓ Tab siap (memakai sesi login yang sama dengan tab Sekolah).`);
}

async function main() {
  validasiLoginEnv();

  const jalurDewasa = tentukanJalurDewasa();
  const adaSekolah = parseIds().length > 0;

  console.log('');
  console.log('================================================================');
  console.log(' BOT GABUNGAN CKG — DEWASA 1 + DEWASA 2 + SEKOLAH (1 SESI LOGIN)');
  console.log(`  Build v${BUILD}`);
  console.log(`  SEKOLAH_DIR: ${SEKOLAH_DIR}`);
  console.log(`  DEWASA_DIR : ${DEWASA_DIR}`);
  console.log(`  Jalur aktif: ${[
    ...jalurDewasa.map(j => j.legacy ? 'Dewasa' : `${j.nama} (${j.ids.size})`),
    ...(adaSekolah ? ['Sekolah'] : [])
  ].join(' + ') || '(tidak ada)'}`);
  console.log('================================================================');

  if (!adaSekolah && !jalurDewasa.length) {
    console.log('\nTidak ada jalur yang aktif (semua daftar ID kosong) — tidak ada yang dikerjakan.');
    return;
  }

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ viewport: null });
  pasangPenutupNotif(context);
  const pageSekolah = await context.newPage();
  const pagesDewasa = [];
  for (let i = 0; i < jalurDewasa.length; i++) pagesDewasa.push(await context.newPage());

  let adaKegagalanFatal = false;

  try {
    // --- LOGIN SEKALI SAJA, di tab Sekolah. Sengaja SEKUENSIAL (belum
    // paralel) supaya CAPTCHA manual cuma diminta satu kali. Tab ini
    // dipakai untuk login walaupun jalur Sekolah tidak dipilih. ---
    console.log('\n[LOGIN] Login sekali di tab pertama (dipakai bersama oleh semua tab)...');
    await pastikanLogin(pageSekolah);
    console.log('[LOGIN] ✓ Login + Privasi selesai.');

    // --- Siapkan tiap tab Dewasa dari sesi yang sama, tanpa login
    // ulang. Sekuensial supaya popup/navigasi tidak saling tabrak. ---
    for (let i = 0; i < jalurDewasa.length; i++) {
      await siapkanTabDewasaSetelahLoginBersama(pagesDewasa[i], `[${jalurDewasa[i].nama}]`);
    }

    // --- Laporan & queue Dewasa dipakai bersama semua jalur Dewasa. ---
    let queuePathDewasa = null;
    let laporanDewasa = null;
    if (jalurDewasa.length) {
      queuePathDewasa = resolveQueuePathDewasa();
      laporanDewasa = buatPathLaporan(DEWASA_DIR);
      mulaiLaporan(laporanDewasa);
    }

    // --- Baru sekarang semua loop dijalankan BENAR-BENAR paralel. ---
    console.log(`\n[PARALEL] Menjalankan ${jalurDewasa.length + (adaSekolah ? 1 : 0)} jalur bersamaan...`);

    const tugasSekolah = adaSekolah
      ? jalankanLoopSekolah(pageSekolah).catch(err => {
          adaKegagalanFatal = true;
          console.error('[SEKOLAH] ❌ Loop berhenti karena error fatal:', err && err.stack ? err.stack : err);
          return { sukses: 0, gagal: 0 };
        })
      : Promise.resolve(null);

    const tugasDewasa = jalurDewasa.map((jalur, i) =>
      jalankanLoopDewasa(pagesDewasa[i], jalur, queuePathDewasa, laporanDewasa, i === 0).catch(err => {
        adaKegagalanFatal = true;
        console.error(`[${jalur.nama}] ❌ Loop berhenti karena error fatal:`, err && err.stack ? err.stack : err);
        return { sukses: 0, gagal: 0, dataTidakValid: 0 };
      })
    );

    const [hasilSekolah, ...hasilDewasaList] = await Promise.all([tugasSekolah, ...tugasDewasa]);

    console.log('');
    console.log('================================================================');
    console.log(' RINGKASAN AKHIR');
    if (hasilSekolah) console.log(`  Sekolah  — berhasil: ${hasilSekolah.sukses}, gagal: ${hasilSekolah.gagal}`);
    jalurDewasa.forEach((jalur, i) => {
      const h = hasilDewasaList[i];
      console.log(`  ${jalur.nama.padEnd(8)} — berhasil: ${h.sukses}, gagal: ${h.gagal}, data tidak valid: ${h.dataTidakValid || 0}`);
    });
    console.log('================================================================');
  } finally {
    const tahan = adaKegagalanFatal ? 20000 : 5000;
    console.log(`\nBrowser ditahan ${Math.round(tahan / 1000)} detik untuk pengecekan akhir...`);
    await pageSekolah.waitForTimeout(tahan).catch(() => {});
    await browser.close().catch(() => {});
  }
}

main().catch(err => {
  console.error('\n❌ BOT GABUNGAN BERHENTI:', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});

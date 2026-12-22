const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

const envCandidates = [
  process.env.PUSAKA_CKG_DAFTAR_ENV,
  path.join(__dirname, '.env'),
  path.join(__dirname, '..', 'CKG_DEWASA_MULTI_PASIEN_PUSAKA_V1_2', '.env')
].filter(Boolean);
for (const envPath of envCandidates) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}

const { buatBrowser } = require('./core/browser');
const { validasiLoginEnv } = require('./core/login');
const {
  mulaiSesiPendaftaranDewasa,
  prosesPasienPendaftaranDewasa
} = require('./core/runner_pendaftaran_dewasa');
const {
  readPatientsFromPusakaPendaftaran,
  tulisStatusPendaftaran
} = require('./core/pusaka_queue_pendaftaran');
const {
  buatPathLaporan,
  mulaiLaporan,
  tambahLaporan
} = require('./core/laporan_pendaftaran');

const BUILD = '0.2';
// v0.2.71: Lansia yang GAGAL diantrikan lagi di PALING BELAKANG (dalam run yang sama).
const MAKS_ULANG_LANSIA = Math.max(0, Number(process.env.PUSAKA_CKG_LANSIA_ULANG_MAKS ?? 1) || 0);

function bacaIdAntreanTerpilih() {
  const raw = String(process.env.PUSAKA_CKG_DAFTAR_QUEUE_IDS || '').trim();
  if (!raw) return new Set();
  const ids = raw.split(',').map(v => v.trim()).filter(Boolean);
  for (const id of ids) {
    if (!/^[a-f0-9]{16}$/.test(id)) throw new Error('Daftar ID antrean PUSAKA tidak valid.');
  }
  return new Set(ids);
}

function hasilLog(patient, result) {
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

function patchRuntimeDariHasil(result) {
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

async function main() {
  validasiLoginEnv();
  const args = process.argv.slice(2);
  const queueArg = args.find(a => a.startsWith('--pusaka-queue='));
  const queuePath = queueArg
    ? path.resolve(queueArg.slice('--pusaka-queue='.length))
    : path.resolve(process.env.PUSAKA_CKG_DAFTAR_QUEUE || path.join(__dirname, '..', '..', '..', 'data', 'ckg', 'pendaftaran_dewasa_queue.json'));

  const allowedIds = bacaIdAntreanTerpilih();
  const sumber = readPatientsFromPusakaPendaftaran(queuePath, {
    allowedIds: allowedIds.size ? allowedIds : null
  });

  console.log('');
  console.log('========================================');
  console.log(' CKG DEWASA - BOT KHUSUS PENDAFTARAN');
  console.log('========================================');
  console.log(`Build          : v${BUILD}`);
  console.log(`Antrean        : ${queuePath}`);
  console.log(`Siap diproses  : ${sumber.patients.length}`);
  console.log(`Data tidak valid lokal: ${sumber.errors.length}`);
  console.log('Pelayanan/Mandiri/Nakes TIDAK dijalankan oleh bot ini.');

  const laporan = buatPathLaporan(__dirname);
  mulaiLaporan(laporan);
  console.log(`Laporan        : ${laporan}`);

  // Catat data yang gagal validasi lokal tanpa menghentikan antrean lain.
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

  if (!sumber.patients.length) {
    console.log('Tidak ada pasien yang perlu diproses.');
    return;
  }

  const { browser, page } = await buatBrowser();
  let sesiOk = false;

  try {
    const sesi = await mulaiSesiPendaftaranDewasa(page);
    if (!sesi.ok) throw new Error(`Gagal memulai sesi: ${sesi.gagalDi}`);
    sesiOk = true;

    for (let i = 0; i < sumber.patients.length; i++) {
      const patient = sumber.patients[i];
      console.log('');
      console.log('########################################');
      console.log(` PASIEN ${i + 1}/${sumber.patients.length}`);
      console.log('########################################');

      tulisStatusPendaftaran(queuePath, patient.queueId, {
        status: 'DIPROSES',
        tahap: 'MULAI',
        keterangan: 'Bot pendaftaran sedang memproses peserta.'
      });

      let result;
      try {
        result = await prosesPasienPendaftaranDewasa(page, patient);
      } catch (err) {
        result = {
          status: 'GAGAL',
          tahap: 'EXCEPTION',
          code: err && err.message ? err.message : String(err),
          keterangan: 'Pasien dilewati; antrean dilanjutkan.'
        };
      }

      const patch = patchRuntimeDariHasil(result);
      if (!patch.nomor_tiket) patch.nomor_tiket = patient.nomorTiket || '';
      tulisStatusPendaftaran(queuePath, patient.queueId, patch);
      tambahLaporan(laporan, hasilLog(patient, result));

      // v0.2.71: LANSIA gagal -> masuk antrean lagi di paling belakang.
      let diantrikanUlang = false;
      if (String(result.status || '').toUpperCase() === 'GAGAL' && patient.lansia && (patient.__ulangLansia || 0) < MAKS_ULANG_LANSIA) {
        patient.__ulangLansia = (patient.__ulangLansia || 0) + 1;
        delete patient.__lansiaIsiWali;
        patient.__dataDukcapilDipakai = false;
        sumber.patients.push(patient);
        diantrikanUlang = true;
        console.log(`↻ [LANSIA] Gagal — dimasukkan lagi ke antrean paling belakang (percobaan ulang ${patient.__ulangLansia}/${MAKS_ULANG_LANSIA}).`);
      }

      console.log(`STATUS AKHIR: ${result.status}`);
      if (result.keterangan || result.code) console.log(`Keterangan  : ${result.keterangan || result.code}`);
      if (result.nomorTiket) console.log(`No. Tiket   : ${result.nomorTiket}`);

      // Beri waktu singkat agar toast/modal selesai sebelum route pasien berikutnya.
      await page.waitForTimeout(500).catch(() => {});
    }
  } finally {
    if (sesiOk) {
      const tahan = Math.max(0, Number(process.env.PUSAKA_CKG_DAFTAR_TAHAN_BROWSER_MS || 5000));
      if (tahan) {
        console.log(`\nSelesai. Browser ditahan ${Math.round(tahan / 1000)} detik untuk pengecekan akhir.`);
        await page.waitForTimeout(tahan).catch(() => {});
      }
    }
    await browser.close().catch(() => {});
  }

  console.log('');
  console.log('========================================');
  console.log(' BOT PENDAFTARAN CKG DEWASA SELESAI');
  console.log('========================================');
}

main().catch(err => {
  console.error('\n❌ BOT BERHENTI:', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});

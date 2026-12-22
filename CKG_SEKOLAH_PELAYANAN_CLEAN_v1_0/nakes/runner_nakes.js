'use strict';

// Aktivasi Nakes memakai fungsi modular lama apa adanya.
const {
  pastikanPemeriksaanDimulai
} = require('./modular_shared');

const mods = [
  require('./01_gizi'),
  require('./02_tekanan_darah'),
  require('./03_frambusia'),
  require('./04_kusta'),
  require('./05_skabies'),
  require('./06_telinga_mata'),
  require('./07_gigi'),
Object.assign(require('./08_kadar_co'), { __nama: '08_kadar_co' }),
Object.assign(require('./09_gula_darah_remaja'), { __nama: '09_gula_darah_remaja' }),
Object.assign(require('./10_anemia'), { __nama: '10_anemia' }),
Object.assign(require('./11_kebugaran_jasmani'), { __nama: '11_kebugaran_jasmani' }),
Object.assign(require('./12_hepatitis'), { __nama: '12_hepatitis' }),
Object.assign(require('./13_rdt_malaria'), { __nama: '13_rdt_malaria' })
];

// SD Kelas 4-6: halaman Nakes TIDAK memuat Gula Darah, Anemia, Hepatitis (Anak Sekolah) dan RDT Malaria
// (dari halaman detail pemeriksaan Kelas 6 putra/putri). Dilewati supaya tidak membuang waktu mencari baris.
const TIDAK_ADA_SD46 = new Set(['09_gula_darah_remaja', '10_anemia', '12_hepatitis', '13_rdt_malaria']);
// SD Kelas 1-3: Nakes hanya 7 menu (Gizi, Tekanan Darah, Kusta, Skabies, Frambusia, Gigi, Telinga dan Mata).
const TIDAK_ADA_SD13 = new Set(['08_kadar_co', '09_gula_darah_remaja', '10_anemia', '11_kebugaran_jasmani', '12_hepatitis', '13_rdt_malaria']);
function nomorKelas(rowExcel) {
  const m = String((rowExcel && rowExcel['Kelas']) || '').match(/\d+/);
  return m ? Number(m[0]) : null;
}
function modulUntuk(rowExcel) {
  const k = nomorKelas(rowExcel);
  if (k != null && k >= 4 && k <= 6) return mods.filter(m => !TIDAK_ADA_SD46.has(m.__nama));
  if (k != null && k >= 1 && k <= 3) return mods.filter(m => !TIDAK_ADA_SD13.has(m.__nama));
  return mods;
}

async function jalankanNakes(page, rowExcel) {
  console.log('');
  console.log('========================================');
  console.log('MULAI NAKES CKG SEKOLAH');
  console.log('========================================');

  const aktif = await pastikanPemeriksaanDimulai(page);

  if (!aktif) {
    console.log('❌ STOP NAKES: GAGAL MENGAKTIFKAN PEMERIKSAAN');
    return false;
  }

  for (const mod of modulUntuk(rowExcel)) {
    const ok = await mod.run(page, rowExcel);
    if (!ok) return false;
  }

  console.log('');
  console.log('✓ NAKES CKG SEKOLAH SELESAI');
  return true;
}

module.exports = { jalankanNakes };

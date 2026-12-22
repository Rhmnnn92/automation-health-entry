'use strict';
// Daftar menu Mandiri dibagi dua kelompok supaya bot tidak membuang waktu mencari menu yang tidak ada:
//   SD       : menu untuk Kelas 1-6 (modul lama)
//   SMP/SMA  : menu untuk Kelas 7-12 (sesuai halaman detail pemeriksaan siswa Kelas 10)
// Kolom "Kelas" di Excel menentukan kelompok. Kelas kosong/tak terbaca = jalankan semua (perilaku lama; menu yang tak tampil dilewati).
const modSD = [
  require('./01_gula_darah'),
  require('./03_cemas'),
  require('./04_depresi'),
  require('./05_imunisasi'),
  require('./06_hepatitis_sd'),
  require('./07_tb_anak')
];
const modUmum = [
  require('./02_malaria')                // Faktor Risiko Malaria (ada di SD maupun SMP/SMA)
];
const modSMA = [
  require('./17_jiwa_remaja'),           // Cemas + Depresi (baris SATUSEHAT sama-sama "Kesehatan Jiwa")
  require('./08_reproduksi_putri'),      // Putri; bot melewati bila Jenis Kelamin laki-laki
  require('./16_reproduksi_putra'),      // Putra; bot melewati bila Jenis Kelamin perempuan
  require('./11_tb_kelas_4_12'),
  require('./12_aktivitas_fisik'),
  require('./10_hepatitis_smp_sma'),
  require('./09_kelayakan_kebugaran'),
  require('./15_perilaku_merokok')
];

// SMP (Kelas 7-9): sama dengan SMA + Faktor Risiko Gula Darah Anak (halaman Kelas 8)
const modSMP = [require('./01_gula_darah'), ...modSMA];

// SD Kelas 4-6 (dari halaman detail pemeriksaan Kelas 6 putra/putri): 10 menu Mandiri
const modSD46 = [
  require('./01_gula_darah'),
  require('./06_hepatitis_sd'),
  require('./09_kelayakan_kebugaran'),
  require('./11_tb_kelas_4_12'),
  require('./15_perilaku_merokok'),
  require('./17_jiwa_remaja'),
  require('./08_reproduksi_putri'),      // Putri; dilewati bila laki-laki
  require('./16_reproduksi_putra'),      // Putra; dilewati bila perempuan
  require('./02_malaria'),
  require('./12_aktivitas_fisik')
];

// SD Kelas 1-3 (dari halaman detail pemeriksaan Kelas 1 putra/putri): 7 menu Mandiri, urutan sesuai halaman
const modSD13 = [
  require('./05_imunisasi'),
  require('./01_gula_darah'),
  require('./02_malaria'),
  require('./03_cemas'),
  require('./04_depresi'),
  require('./06_hepatitis_sd'),
  require('./07_tb_anak')
];

function nomorKelas(rowExcel) {
  const m = String((rowExcel && rowExcel['Kelas']) || '').match(/\d+/);
  return m ? Number(m[0]) : null;
}

function pilihModul(rowExcel) {
  const k = nomorKelas(rowExcel);
  if (k == null) return [...modSD, ...modUmum, ...modSMA];
  if (k >= 10) return [...modUmum, ...modSMA];
  if (k >= 4 && k <= 6) return modSD46;
  if (k >= 7) return [...modUmum, ...modSMP];
  return modSD13;
}

async function jalankanMandiri(page, rowExcel) {
  console.log('\n========================================');
  console.log('MULAI PEMERIKSAAN MANDIRI CKG SEKOLAH');
  console.log('========================================');
  const k = nomorKelas(rowExcel);
  console.log(`Kelas terbaca: ${k == null ? '(tidak terbaca → semua menu dicoba)' : k + (k >= 7 ? ' → menu SMP/SMA' : (k >= 4 ? ' → menu SD 4-6' : ' → menu SD 1-3'))}`);
  for (const mod of pilihModul(rowExcel)) {
    const ok = await mod.run(page, rowExcel);
    if (!ok) return false;
  }
  if (page.__tidakDitemukan && page.__tidakDitemukan.length) { console.log('⚠ Menu Mandiri tidak ditemukan/tidak terisi: ' + page.__tidakDitemukan.join(' | ')); page.__tidakDitemukan = []; }
  console.log('\n✓ MANDIRI CKG SEKOLAH SELESAI');
  return true;
}
module.exports = { jalankanMandiri };

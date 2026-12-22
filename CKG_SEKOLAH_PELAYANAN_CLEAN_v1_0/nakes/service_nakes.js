'use strict';

// ADAPTER TIPIS SAJA.
// Mesin locator + klik Input Data diambil langsung dari modular lama
// yang sudah terbukti: nakes/core/shared.js -> modular_shared.js
const {
  cariBarisLayananNakes,
  klikAksiNakes,
  bacaStatusBarisNakes
} = require('./modular_shared');

async function jalankanLayanan(page, nama, polaLayanan, runForm) {
  console.log('');
  console.log('========================================');
  console.log(`MULAI ${nama}`);
  console.log('========================================');

  if (globalThis.__pbSesiHabis) { console.log(`⚠ Sesi habis: ${nama} dihentikan (siswa diulang setelah login ulang).`); return false; }
  const row = await cariBarisLayananNakes(page, polaLayanan);

  // Halaman bukan detail pemeriksaan (login/sesi habis/rusak): JANGAN dianggap 'layanan tidak ada' lalu dilewati.
  if (!row && (page.__sesiHabis || globalThis.__pbSesiHabis || !/detail-pemeriksaan/i.test(page.url()))) {
    console.log(`❌ ${nama}: halaman detail tidak tersedia (sesi habis/halaman error). Siswa dicatat GAGAL, bukan dilewati.`);
    return false;
  }
  if (!row && page.__detailKosong) {
    console.log(`❌ ${nama}: halaman detail pasien kosong (data tidak termuat setelah muat ulang). Siswa dicatat GAGAL, bukan dilewati.`);
    return false;
  }
  if (!row) {
    console.log(`↷ ${nama} tidak tampil pada pasien ini -> SKIP.`);
    return true;
  }

  const status = await bacaStatusBarisNakes(row);

  console.log(`Status ${nama}:`);
  console.log(`  Diperiksa: ${status.diperiksa}`);
  console.log(`  Selesai  : ${status.selesai ? 'YA' : 'TIDAK'}`);

  if (status.selesai) {
    console.log(`✓ ${nama} sudah selesai -> SKIP.`);
    return true;
  }

  // Sama pola modular lama: klikAksiNakes menangani pencarian
  // tombol/elemen Input Data dan perubahan state/form.
  const formPage = await klikAksiNakes(page, row, nama);

  if (!formPage) {
    console.log(`❌ ${nama}: Input Data gagal dibuka.`);
    return false;
  }

  return runForm(formPage);
}

module.exports = {
  jalankanLayanan
};

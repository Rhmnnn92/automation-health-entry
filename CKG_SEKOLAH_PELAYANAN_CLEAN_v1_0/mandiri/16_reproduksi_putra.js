'use strict';
// MANDIRI 16 - Kesehatan Reproduksi Putra - Anak Sekolah (siswa laki-laki, 3 pertanyaan Ya/Tidak, tanpa percabangan)
// Kolom Excel OPSIONAL (kosong = Tidak):
//   Reproduksi Putra - Gatal Kemaluan     gatal di kemaluan / kencing kuning kental seperti susu/nanah
//   Reproduksi Putra - Nyeri BAK BAB      nyeri/tidak nyaman saat BAK atau BAB
//   Reproduksi Putra - Luka Anus          luka di anus atau dubur
const { ambil, biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');

const POLA = /Kesehatan\s+Reproduksi(\s+Putra)?(?!\s+Putri)/i;   // SATUSEHAT kini menulis baris ini hanya "Kesehatan Reproduksi"

async function run(page, rowExcel) {
  // Layanan ini khusus siswa laki-laki. Bila Excel jelas menyebut perempuan, lewati.
  if (/^(p|perempuan|wanita)/i.test(ambil(rowExcel, 'Jenis Kelamin'))) {
    console.log('↷ MANDIRI 16 Kesehatan Reproduksi Putra dilewati (Jenis Kelamin perempuan).');
    return true;
  }

  return jalankanLayanan(page, 'MANDIRI 16 Kesehatan Reproduksi Putra', POLA, async form => {
    if (!await pilihRadio(form, /gatal[-\s]*gatal\s+di\s+kemaluan/i, 'Gatal/kencing nanah', biner(rowExcel, 'Reproduksi Putra - Gatal Kemaluan'))) return false;
    if (!await pilihRadio(form, /nyeri.*(saat\s+)?Buang\s+Air\s+Kecil/i, 'Nyeri BAK/BAB', biner(rowExcel, 'Reproduksi Putra - Nyeri BAK BAB'))) return false;
    if (!await pilihRadio(form, /luka\s+di\s+anus\s+atau\s+dubur/i, 'Luka anus/dubur', biner(rowExcel, 'Reproduksi Putra - Luka Anus'))) return false;
    return kirimDanVerifikasi(form, 'Kesehatan Reproduksi Putra');
  });
}
module.exports = { run, POLA };

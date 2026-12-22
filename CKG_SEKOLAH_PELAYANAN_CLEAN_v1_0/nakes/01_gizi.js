'use strict';
const { angka } = require('../shared/excel');
const { isiAngka, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');
// Gizi Anak Sekolah: isi Berat Badan (kg) dan Tinggi Badan (cm) SESUAI data Excel (hasil ukur nyata, tidak ada default).
// Kolom Excel WAJIB: "Nakes Anak - Berat Badan", "Nakes Anak - Tinggi Badan".
const POLA = /Gizi\s+Anak\s+IMT\/U|Gizi\s+Anak\s+Sekolah/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 01 Gizi Anak IMT/U', POLA, async form => {
    if (!await isiAngka(form, /Berat\s+Badan/i, 'Berat Badan', angka(rowExcel, 'Nakes Anak - Berat Badan'))) return false;
    if (!await isiAngka(form, /Tinggi\s+Badan/i, 'Tinggi Badan', angka(rowExcel, 'Nakes Anak - Tinggi Badan'))) return false;
    return kirimDanVerifikasi(form, 'Gizi Anak IMT/U');
  });
}
module.exports = { run, POLA };

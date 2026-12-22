'use strict';
// NAKES 10 - Anemia Anak Sekolah (1 isian: Hasil Pemeriksaan Hemoglobin, g/dL)
// Kolom Excel OPSIONAL: "Nakes Anak - Hemoglobin". Kosong = nilai NORMAL acak (1 desimal), menurut Jenis Kelamin Excel:
//   perempuan 12.0-14.5 | laki-laki 13.0-15.5 | tidak diketahui 13.0-14.5 (normal untuk keduanya)
const { ambil, angka } = require('../shared/excel');
const { isiAngka, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');

const POLA = /Anemia\s+Anak\s+Sekolah/i;

function hbNormalAcak(rowExcel) {
  const jk = ambil(rowExcel, 'Jenis Kelamin').toLowerCase();
  let min = 13.0, max = 14.5;
  if (/^(p|perempuan|wanita)/.test(jk)) { min = 12.0; max = 14.5; }
  else if (/^(l|laki)/.test(jk)) { min = 13.0; max = 15.5; }
  const langkah = Math.round((max - min) * 10);
  return (min + Math.floor(Math.random() * (langkah + 1)) / 10).toFixed(1);
}

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 10 Anemia Anak Sekolah', POLA, async form => {
    const dariExcel = angka(rowExcel, 'Nakes Anak - Hemoglobin', false);
    const hb = dariExcel !== '' ? dariExcel : hbNormalAcak(rowExcel);
    if (!await isiAngka(form, /Hasil\s+Pemeriksaan\s+Hemoglobin/i, 'Hemoglobin (g/dL)', hb)) return false;
    return kirimDanVerifikasi(form, 'Anemia Anak Sekolah');
  });
}
module.exports = { run, POLA };

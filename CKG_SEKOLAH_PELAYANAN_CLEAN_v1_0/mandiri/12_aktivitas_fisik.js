'use strict';
// MANDIRI 12 - Kuesioner Tingkat Aktivitas Fisik (2 isian angka hari, 0-7)
// Kolom Excel OPSIONAL. Kosong = acak 5 sampai 7 hari (tiap pertanyaan):
//   Aktivitas Fisik - 7 Hari Terakhir
//   Aktivitas Fisik - Biasanya Seminggu
const { ambil } = require('../shared/excel');
const { isiAngka, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');

const POLA = /(Kuesioner\s+)?Tingkat\s+Aktivitas\s+Fisik/i;

function hari(rowExcel, header) {
  const v = ambil(rowExcel, header);
  if (!v) return String(5 + Math.floor(Math.random() * 3));   // 5, 6, atau 7
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isInteger(n) || n < 0 || n > 7) throw new Error(`Excel "${header}" harus bilangan bulat 0-7. Terbaca: ${v}`);
  return String(n);
}

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 12 Kuesioner Tingkat Aktivitas Fisik', POLA, async form => {
    if (!await isiAngka(form, /7\s+hari\s+terakhir.*aktif\s+secara\s+fisik/i, '7 hari terakhir', hari(rowExcel, 'Aktivitas Fisik - 7 Hari Terakhir'))) return false;
    if (!await isiAngka(form, /Biasanya\s+dalam\s+satu\s+minggu.*aktif\s+secara\s+fisik/i, 'Biasanya seminggu', hari(rowExcel, 'Aktivitas Fisik - Biasanya Seminggu'))) return false;
    return kirimDanVerifikasi(form, 'Kuesioner Tingkat Aktivitas Fisik');
  });
}
module.exports = { run, POLA };

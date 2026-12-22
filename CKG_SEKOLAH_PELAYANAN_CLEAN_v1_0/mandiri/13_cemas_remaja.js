'use strict';
// MANDIRI 13 - Gejala Cemas Remaja (3 pertanyaan Ya/Tidak, tanpa cabang)
// Kolom Excel OPSIONAL; kosong = Tidak:
//   Cemas Remaja - Khawatir Gelisah | Cemas Remaja - Berpikir Berlebihan | Cemas Remaja - Sulit Tidur Konsentrasi
const { biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');

const POLA = /Gejala\s+Cemas\s+Remaja/i;

async function isi(form, rowExcel) {
  {
    const qs = [
      [/khawatir\s+atau\s+tidak\s+tenang.*gelisah/i, 'Khawatir/gelisah', 'Cemas Remaja - Khawatir Gelisah'],
      [/berpikir\s+berlebihan.*tidak\s+bisa\s+mengendalikan/i, 'Berpikir berlebihan', 'Cemas Remaja - Berpikir Berlebihan'],
      [/sulit\s+tidur\s+dan\s+berkonsentrasi/i, 'Sulit tidur/konsentrasi', 'Cemas Remaja - Sulit Tidur Konsentrasi']
    ];
    for (const [rx, label, header] of qs) if (!await pilihRadio(form, rx, label, biner(rowExcel, header))) return false;
    return kirimDanVerifikasi(form, 'Gejala Cemas Remaja');
  }
}
async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 13 Gejala Cemas Remaja', POLA, form => isi(form, rowExcel));
}
module.exports = { run, isi, POLA };

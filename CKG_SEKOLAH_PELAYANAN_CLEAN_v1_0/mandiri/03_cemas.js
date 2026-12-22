'use strict';
const { biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');
const POLA = /Gejala\s+Cemas\s+Anak/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 03 Gejala Cemas Anak', POLA, async form => {
    const qs = [
      [/2\s+minggu\s+terakhir.*khawatir.*tidak\s+tenang.*tegang.*gelisah/i, 'Cemas/gelisah', 'Cemas Anak - Khawatir Gelisah'],
      [/2\s+minggu\s+terakhir.*berpikir\s+berlebihan.*tidak\s+bisa\s+mengendalikan/i, 'Berpikir berlebihan', 'Cemas Anak - Berpikir Berlebihan'],
      [/2\s+minggu\s+terakhir.*sulit\s+tidur.*berkonsentrasi/i, 'Sulit tidur/konsentrasi', 'Cemas Anak - Sulit Tidur Konsentrasi']
    ];
    for (const [rx, label, header] of qs) if (!await pilihRadio(form, rx, label, biner(rowExcel, header))) return false;
    return kirimDanVerifikasi(form, 'Gejala Cemas Anak');
  });
}
module.exports = { run, POLA };

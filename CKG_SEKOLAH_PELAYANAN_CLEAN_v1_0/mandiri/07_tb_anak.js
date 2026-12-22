'use strict';
const { ambil, biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');
const POLA = /Faktor\s+Risiko\s+TB\s*-\s*Anak\s+Kelas\s+1\s*-\s*3/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 07 Faktor Risiko TB Anak', POLA, async form => {
    const batuk = ambil(rowExcel, 'TB Anak - Batuk');
    const allowed = ['Ya, lebih dari 2 minggu', 'Ya, kurang dari 2 minggu', 'Tidak batuk'];
    if (!allowed.some(x => x.toLowerCase() === batuk.toLowerCase())) throw new Error(`TB Anak - Batuk wajib salah satu: ${allowed.join(' / ')}`);
    const canon = allowed.find(x => x.toLowerCase() === batuk.toLowerCase());
    if (!await pilihRadio(form, /batuk\s+yang\s+tidak\s+sembuh[-\s]*sembuh/i, 'Status batuk TB anak', canon)) return false;
    if (!await pilihRadio(form, /berat\s+badan.*turun.*BB\s+tidak\s+naik.*nafsu\s+makan/i, 'BB/nafsu makan', biner(rowExcel, 'TB Anak - BB Nafsu Makan'))) return false;
    if (!await pilihRadio(form, /demam\s+hilang\s+timbul.*lebih\s+dari\s+2\s+minggu/i, 'Demam >2 minggu', biner(rowExcel, 'TB Anak - Demam'))) return false;
    if (!await pilihRadio(form, /lesu.*malaise.*kurang\s+aktif\s+bermain/i, 'Lesu/malaise', biner(rowExcel, 'TB Anak - Lesu'))) return false;
    return kirimDanVerifikasi(form, 'Faktor Risiko TB Anak');
  });
}
module.exports = { run, POLA };

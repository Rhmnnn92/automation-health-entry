'use strict';
// NAKES 13 - Pemeriksaan RDT Malaria (untuk daerah endemis atau berisiko malaria)
// Kolom Excel: "Nakes Anak - RDT Malaria" = Reaktif / Non-Reaktif.
// KOSONG = TIDAK DIISI: menu dilewati sepenuhnya (bot tidak membuka form dan tidak mengirim apa pun).
const { ambil } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');

const POLA = /Pemeriksaan\s+RDT\s+Malaria/i;
const rapat = (t) => String(t || '').toLowerCase().replace(/[\s-]+/g, '');

async function run(page, rowExcel) {
  const raw = ambil(rowExcel, 'Nakes Anak - RDT Malaria');
  if (!raw) {
    console.log('↷ NAKES 13 Pemeriksaan RDT Malaria dilewati (kolom "Nakes Anak - RDT Malaria" kosong).');
    return true;
  }
  const v = rapat(raw);
  let value;
  if (v === 'reaktif' || v === 'positif') value = 'Reaktif';
  else if (v === 'nonreaktif' || v === 'negatif') value = 'Non-Reaktif';
  else throw new Error(`Nakes Anak - RDT Malaria wajib: Reaktif / Non-Reaktif. Terbaca: ${raw}`);

  return jalankanLayanan(page, 'NAKES 13 Pemeriksaan RDT Malaria', POLA, async form => {
    if (!await pilihRadio(form, /Hasil\s+Pemeriksaan\s+RDT\s+Malaria/i, 'Hasil RDT Malaria', value)) return false;
    return kirimDanVerifikasi(form, 'Pemeriksaan RDT Malaria');
  });
}
module.exports = { run, POLA };

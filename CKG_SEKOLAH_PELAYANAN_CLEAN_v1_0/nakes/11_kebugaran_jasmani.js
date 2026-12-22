'use strict';
// NAKES 11 - Hasil Pemeriksaan Kebugaran Jasmani Anak (1 pilihan radio, tanpa cabang)
// Pilihan: Baik sekali / Baik / Cukup / Kurang / Kurang sekali
// Kolom Excel OPSIONAL: "Nakes Anak - Kebugaran Jasmani". Kosong = acak antara "Baik sekali" dan "Baik".
const { ambil } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');

const POLA = /Hasil\s+Pemeriksaan\s+Kebugaran\s+Jasmani/i;
const allowed = ['Baik sekali', 'Baik', 'Cukup', 'Kurang', 'Kurang sekali'];
const rapat = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 11 Hasil Pemeriksaan Kebugaran Jasmani Anak', POLA, async form => {
    const raw = ambil(rowExcel, 'Nakes Anak - Kebugaran Jasmani');
    let value;
    if (!raw) value = Math.random() < 0.5 ? 'Baik sekali' : 'Baik';
    else {
      value = allowed.find(x => rapat(x) === rapat(raw));
      if (!value) throw new Error(`Nakes Anak - Kebugaran Jasmani wajib: ${allowed.join(' / ')}`);
    }
    if (!await pilihRadio(form, /Hasil\s+pemeriksaan\s+kebugaran\s+jasmani\s+anak/i, 'Kebugaran jasmani', value)) return false;
    return kirimDanVerifikasi(form, 'Hasil Pemeriksaan Kebugaran Jasmani Anak');
  });
}
module.exports = { run, POLA };

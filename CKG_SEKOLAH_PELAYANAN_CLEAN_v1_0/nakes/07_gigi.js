'use strict';
// NAKES 07 - Pemeriksaan Gigi - Anak (1 pilihan radio: jumlah gigi karies)
// Pilihan: Tidak ada / 1 / 2 / 3 / >3
// Kolom Excel OPSIONAL: "Nakes Anak - Jumlah Gigi Karies". Kosong = acak antara "Tidak ada", "1", dan "2".
const { ambil } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');
const POLA = /Pemeriksaan\s+Gigi\s*-\s*Anak/i;
const allowed = ['Tidak ada', '1', '2', '3', '>3'];
const DEFAULT_ACAK = ['Tidak ada', '1', '2'];
const rapat = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 07 Pemeriksaan Gigi - Anak', POLA, async form => {
    const raw = ambil(rowExcel, 'Nakes Anak - Jumlah Gigi Karies');
    let value;
    if (!raw) value = DEFAULT_ACAK[Math.floor(Math.random() * DEFAULT_ACAK.length)];
    else {
      value = allowed.find(x => rapat(x) === rapat(raw));
      if (!value) throw new Error(`Nakes Anak - Jumlah Gigi Karies wajib: ${allowed.join(' / ')}`);
    }
    if (!await pilihRadio(form, /Berapa\s+jumlah\s+gigi\s+karies/i, 'Jumlah gigi karies', value)) return false;
    return kirimDanVerifikasi(form, 'Pemeriksaan Gigi - Anak');
  });
}
module.exports = { run, POLA };

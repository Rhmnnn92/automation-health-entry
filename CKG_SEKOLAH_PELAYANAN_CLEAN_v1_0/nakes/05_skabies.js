'use strict';
const { ambil } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');
const POLA = /Pemeriksaan\s+Penyakit\s+Skabies/i;
const allowed = ['Skabies', 'Meragukan', 'Bukan Skabies', 'Tidak Ada'];

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 05 Skabies', POLA, async form => {
    // Form berupa pilihan radio. Kolom Excel opsional; kosong = "Tidak Ada".
    const raw = ambil(rowExcel, 'Nakes Anak - Skabies', 'Tidak Ada');
    const value = allowed.find(x => x.toLowerCase() === raw.toLowerCase());
    if (!value) throw new Error(`Nakes Anak - Skabies wajib: ${allowed.join(' / ')}`);
    if (!await pilihRadio(form, /koreng\/ruam\/bentol\/kudis\s+bergerombol.*gatal/i, 'Skabies', value)) return false;
    return kirimDanVerifikasi(form, 'Skabies');
  });
}
module.exports = { run, POLA };

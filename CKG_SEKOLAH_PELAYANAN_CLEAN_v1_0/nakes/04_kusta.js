'use strict';
const { ambil } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');
const POLA = /Pemeriksaan\s+Penyakit\s+Kusta\s+Anak\s+Sekolah|Pemeriksaan\s+Penyakit\s+Kusta/i;
const allowed = ['Kusta', 'Bukan kusta', 'Meragukan', 'Tidak Ada'];

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 04 Kusta Anak Sekolah', POLA, async form => {
    // Form berupa pilihan radio. Kolom Excel opsional; kosong = "Tidak Ada".
    const raw = ambil(rowExcel, 'Nakes Anak - Kusta', 'Tidak Ada');
    const value = allowed.find(x => x.toLowerCase() === raw.toLowerCase());
    if (!value) throw new Error(`Nakes Anak - Kusta wajib: ${allowed.join(' / ')}`);
    if (!await pilihRadio(form, /bercak\s+kulit\s+putih\s+atau\s+merah.*tidak\/kurang\s+rasa/i, 'Kusta', value)) return false;
    return kirimDanVerifikasi(form, 'Kusta Anak Sekolah');
  });
}
module.exports = { run, POLA };

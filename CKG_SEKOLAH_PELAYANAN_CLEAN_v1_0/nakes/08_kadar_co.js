'use strict';
// NAKES 08 - Pemeriksaan Kadar CO (hanya muncul/diisi bila siswa merokok atau terpapar asap rokok)
// Menu ini otomatis DILEWATI bila tidak tampil pada pasien (mis. Mandiri Perilaku Merokok = Tidak semua).
// Kolom Excel OPSIONAL: "Nakes Anak - Kadar CO" (ppm). Kosong = nilai normal acak 1-5 ppm
// (kadar CO napas normal bukan perokok sekitar <= 6 ppm).
const { angka } = require('../shared/excel');
const { isiAngka, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');

const POLA = /Pemeriksaan\s+Kadar\s+CO/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 08 Pemeriksaan Kadar CO', POLA, async form => {
    const dariExcel = angka(rowExcel, 'Nakes Anak - Kadar CO', false);
    const nilai = dariExcel !== '' ? dariExcel : String(1 + Math.floor(Math.random() * 5));
    if (!await isiAngka(form, /Kadar\s+CO\s+Pernapasan/i, 'Kadar CO Pernapasan (ppm)', nilai)) return false;
    return kirimDanVerifikasi(form, 'Pemeriksaan Kadar CO');
  });
}
module.exports = { run, POLA };

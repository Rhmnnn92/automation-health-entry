'use strict';
// NAKES 09 - Pemeriksaan Gula Darah Remaja
// Alur:
//   Q1 Pernah dinyatakan diabetes oleh dokter?  (default Tidak)
//     Ya    -> muncul "Sudah berapa bulan didiagnosis" (angka) -> lalu GDS
//     Tidak -> langsung GDS
//   GDS = Gula Darah Sewaktu (mg/dl). Kosong = NORMAL, acak 85-130 (bervariasi antar siswa).
//   Bila GDS >= 144 dan Q1 = Tidak, form memunculkan GDS 2 -> wajib isi kolom Excel GDS 2.
// Kolom Excel OPSIONAL:
//   Gula Darah Remaja - Pernah Diabetes | Lama Diagnosis (Bulan) | GDS | GDS 2   (semua diawali "Gula Darah Remaja - ")
//   Lama Diagnosis kosong = 12 bulan (hanya dipakai bila Q1 = Ya)
const { biner, angka } = require('../shared/excel');
const { pilihRadio, isiAngka, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');

// SMA: "Pemeriksaan Gula Darah Remaja"; SMP (Kelas 7-9): "Pemeriksaan Gula Darah Anak" (diasumsikan form sama)
const POLA = /Pemeriksaan\s+Gula\s+Darah\s+(Remaja|Anak)/i;
const H = 'Gula Darah Remaja - ';

function gdsNormalAcak() { return String(85 + Math.floor(Math.random() * 46)); }   // 85..130

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 09 Pemeriksaan Gula Darah Remaja', POLA, async form => {
    const q1 = biner(rowExcel, H + 'Pernah Diabetes');
    if (!await pilihRadio(form, /pernah\s+dinyatakan\s+diabetes|kencing\s+manis\s+oleh\s+Dokter/i, 'Pernah diabetes', q1)) return false;
    await form.waitForTimeout(350);

    if (q1 === 'Ya') {
      // Pertanyaan cabang: baru muncul setelah Q1 = Ya
      const bulan = angka(rowExcel, H + 'Lama Diagnosis (Bulan)', false) || '12';
      if (!await isiAngka(form, /Sudah\s+Berapa\s+Bulan.*Didiagnosis/i, 'Lama diagnosis diabetes (bulan)', bulan)) return false;
    }

    const gdsExcel = angka(rowExcel, H + 'GDS', false);
    const gds = gdsExcel !== '' ? gdsExcel : gdsNormalAcak();
    if (!await isiAngka(form, /Gula\s+Darah\s+Sewaktu\s*\(GDS\)/i, 'Gula Darah Sewaktu (GDS)', gds)) return false;

    if (q1 === 'Tidak' && Number(gds) >= 144) {
      await form.waitForTimeout(350);
      const gds2 = angka(rowExcel, H + 'GDS 2', true);   // wajib: GDS 1 tinggi -> form meminta GDS 2
      if (!await isiAngka(form, /Gula\s+Darah\s+Sewaktu\s+Kedua|GDS\s*2/i, 'Gula Darah Sewaktu Kedua (GDS 2)', gds2)) return false;
    }
    return kirimDanVerifikasi(form, 'Pemeriksaan Gula Darah Remaja');
  });
}
module.exports = { run, POLA };

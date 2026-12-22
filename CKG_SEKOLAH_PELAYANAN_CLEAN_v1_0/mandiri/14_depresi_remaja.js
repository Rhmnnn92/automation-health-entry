'use strict';
// MANDIRI 14 - Gejala Depresi Remaja (3 pertanyaan Ya/Tidak, tanpa cabang)
// Kolom Excel OPSIONAL; kosong = Tidak:
//   Depresi Remaja - Sedih Tertekan | Depresi Remaja - Tidak Tertarik Kegiatan | Depresi Remaja - Capek Sulit Tidur Fokus
const { biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');

const POLA = /Gejala\s+Depresi\s+Remaja/i;

async function isi(form, rowExcel) {
  {
    const qs = [
      [/sering\s+merasa\s+sedih\s+atau\s+tertekan/i, 'Sedih/tertekan', 'Depresi Remaja - Sedih Tertekan'],
      [/tidak\s+tertarik\s+lagi\s+dengan\s+kegiatan/i, 'Tidak tertarik kegiatan', 'Depresi Remaja - Tidak Tertarik Kegiatan'],
      [/sering\s+capek.*sulit\s+tidur.*sulit\s+fokus/i, 'Capek/sulit tidur/fokus', 'Depresi Remaja - Capek Sulit Tidur Fokus']
    ];
    for (const [rx, label, header] of qs) if (!await pilihRadio(form, rx, label, biner(rowExcel, header))) return false;
    return kirimDanVerifikasi(form, 'Gejala Depresi Remaja');
  }
}
async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 14 Gejala Depresi Remaja', POLA, form => isi(form, rowExcel));
}
module.exports = { run, isi, POLA };

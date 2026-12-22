'use strict';
// MANDIRI 09 - Kelayakan Tes Kebugaran (4 pertanyaan Ya/Tidak, tanpa cabang)
// Kolom Excel OPSIONAL; kosong = Tidak:
//   Kebugaran - Arthritis | Kebugaran - Jantung | Kebugaran - Asma | Kebugaran - Pingsan
const { biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');

const POLA = /Kelayakan\s+Tes\s+Kebugaran/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 09 Kelayakan Tes Kebugaran', POLA, async form => {
    const qs = [
      [/masalah\s+pada\s+tulang\s+dan\s+sendi.*arthritis/i, 'Arthritis', 'Kebugaran - Arthritis'],
      [/masalah\s+pada\s+jantung.*aktivitas\s+fisik/i, 'Jantung', 'Kebugaran - Jantung'],
      [/menderita\s+asma.*terserang\s+asma/i, 'Asma', 'Kebugaran - Asma'],
      [/kehilangan\s+kesadaran.*sakit\s+kepala\s+parah.*pingsan/i, 'Pingsan', 'Kebugaran - Pingsan']
    ];
    for (const [rx, label, header] of qs) if (!await pilihRadio(form, rx, label, biner(rowExcel, header))) return false;
    return kirimDanVerifikasi(form, 'Kelayakan Tes Kebugaran');
  });
}
module.exports = { run, POLA };

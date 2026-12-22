'use strict';
const { biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');
const POLA = /Faktor\s+Risiko\s+Malaria/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 02 Faktor Risiko Malaria', POLA, async form => {
    const qs = [
      [/gejala.*demam.*sakit\s+kepala.*menggigil/i, 'Gejala malaria', 'Malaria - Gejala'],
      [/pernah\s+sakit\s+malaria.*obat\s+tidak\s+habis/i, 'Riwayat malaria obat tidak habis', 'Malaria - Riwayat Obat Tidak Habis'],
      [/orang\s+sakit\s+malaria.*wilayah\s+tempat\s+tinggal/i, 'Malaria sekitar tempat tinggal', 'Malaria - Sekitar Tempat Tinggal'],
      [/tinggal.*riwayat\s+kedatangan.*daerah\s+berisiko.*1\s+bulan/i, 'Riwayat daerah berisiko malaria', 'Malaria - Daerah Berisiko']
    ];
    for (const [rx, label, header] of qs) if (!await pilihRadio(form, rx, label, biner(rowExcel, header))) return false;
    return kirimDanVerifikasi(form, 'Faktor Risiko Malaria');
  });
}
module.exports = { run, POLA };

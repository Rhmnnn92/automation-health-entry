'use strict';
// MANDIRI 10 - Faktor Risiko Hepatitis SMP dan SMA (8 pertanyaan Ya/Tidak, tanpa cabang)
// Kolom Excel OPSIONAL; kosong = Tidak:
//   Hepatitis SMA - Tes B Positif | Keluarga Hepatitis B | Seksual Berisiko | Transfusi Darah |
//   Hemodialisis | Narkoba Suntik | ODHIV | Pengobatan Hepatitis C
const { biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');

const POLA = /Faktor\s+Risiko\s+Hepatitis\s+(SMP\s+dan\s+SMA|Remaja)/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 10 Faktor Risiko Hepatitis SMP dan SMA', POLA, async form => {
    const qs = [
      [/tes\s+untuk\s+Hepatitis\s+B.*hasil\s+positif/i, 'Tes Hepatitis B positif', 'Hepatitis SMA - Tes B Positif'],
      [/ibu\s+kandung.*saudara\s+sekandung.*Hepatitis\s+B/i, 'Keluarga Hepatitis B', 'Hepatitis SMA - Keluarga Hepatitis B'],
      [/berhubungan\s+seksual\s+berisiko.*tanpa\s+pengaman/i, 'Seksual berisiko', 'Hepatitis SMA - Seksual Berisiko'],
      [/menerima\s+transfusi\s+darah/i, 'Transfusi darah', 'Hepatitis SMA - Transfusi Darah'],
      [/cuci\s+darah\s+atau\s+hemodialisis/i, 'Hemodialisis', 'Hepatitis SMA - Hemodialisis'],
      [/narkoba.*obat\s+terlarang.*disuntik/i, 'Narkoba suntik', 'Hepatitis SMA - Narkoba Suntik'],
      [/orang\s+dengan\s+HIV|ODHIV/i, 'ODHIV', 'Hepatitis SMA - ODHIV'],
      [/pengobatan\s+Hepatitis\s+C.*tidak\s+sembuh/i, 'Pengobatan Hepatitis C', 'Hepatitis SMA - Pengobatan Hepatitis C']
    ];
    for (const [rx, label, header] of qs) if (!await pilihRadio(form, rx, label, biner(rowExcel, header))) return false;
    return kirimDanVerifikasi(form, 'Faktor Risiko Hepatitis SMP dan SMA');
  });
}
module.exports = { run, POLA };

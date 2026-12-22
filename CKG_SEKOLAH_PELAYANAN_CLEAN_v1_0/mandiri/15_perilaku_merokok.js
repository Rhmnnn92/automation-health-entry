'use strict';
// MANDIRI 15 - Perilaku Merokok - Anak Sekolah (2 pertanyaan Ya/Tidak, tanpa cabang)
// Kolom Excel OPSIONAL; kosong = Tidak:
//   Merokok - Merokok Setahun Terakhir | Merokok - Terpapar Asap Rokok
const { biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');

const POLA = /Perilaku\s+Merokok/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 15 Perilaku Merokok Anak Sekolah', POLA, async form => {
    const qs = [
      [/merokok\s+dalam\s+setahun\s+terakhir/i, 'Merokok setahun terakhir', 'Merokok - Merokok Setahun Terakhir'],
      [/terpapar\s+asap\s+rokok.*sebulan\s+terakhir/i, 'Terpapar asap rokok', 'Merokok - Terpapar Asap Rokok']
    ];
    for (const [rx, label, header] of qs) if (!await pilihRadio(form, rx, label, biner(rowExcel, header))) return false;
    return kirimDanVerifikasi(form, 'Perilaku Merokok');
  });
}
module.exports = { run, POLA };

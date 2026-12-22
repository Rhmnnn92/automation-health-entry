'use strict';
const { biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');
// SATUSEHAT kini menamai baris ini "Faktor Risiko Hepatitis" (tanpa "SD"); judul form tetap "Faktor Risiko Hepatitis SD" (4 pertanyaan).
// Varian SMP/SMA/Remaja sengaja TIDAK ikut cocok (itu modul 10).
const POLA = /Faktor\s+Risiko\s+Hepatitis(\s+SD)?(?!\s+(SMP|SMA|dan|Remaja))/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 06 Faktor Risiko Hepatitis SD', POLA, async form => {
    const qs = [
      [/tes\s+untuk\s+Hepatitis\s+B.*hasil\s+positif/i, 'Tes Hepatitis B positif', 'Hepatitis SD - Tes B Positif'],
      [/ibu\s+kandung.*saudara\s+sekandung.*Hepatitis\s+B/i, 'Keluarga Hepatitis B', 'Hepatitis SD - Keluarga Hepatitis B'],
      [/pernah\s+menerima\s+transfusi\s+darah/i, 'Transfusi darah', 'Hepatitis SD - Transfusi Darah'],
      [/pernah\s+menjalani\s+cuci\s+darah|hemodialisis/i, 'Hemodialisis', 'Hepatitis SD - Hemodialisis']
    ];
    for (const [rx, label, header] of qs) if (!await pilihRadio(form, rx, label, biner(rowExcel, header))) return false;
    return kirimDanVerifikasi(form, 'Faktor Risiko Hepatitis SD');
  });
}
module.exports = { run, POLA };

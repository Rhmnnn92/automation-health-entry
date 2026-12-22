'use strict';
const { biner, ambil, angka } = require('../shared/excel');
const { pilihRadio, isiAngka, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');

const POLA = /Faktor\s+Risiko\s+Gula\s+Darah\s+Anak/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 01 Faktor Risiko Gula Darah Anak', POLA, async form => {
    const q1 = biner(rowExcel, 'Gula Darah Anak - Pernah Diabetes');
    if (!await pilihRadio(form, /pernah\s+dinyatakan\s+diabetes|kencing\s+manis\s+oleh\s+Dokter/i, 'Pernah diabetes', q1)) return false;
    await form.waitForTimeout(350);

    if (q1 === 'Ya') {
      const bulan = angka(rowExcel, 'Gula Darah Anak - Lama Diagnosis (Bulan)', true);
      if (!await isiAngka(form, /Sudah\s+Berapa\s+Bulan.*Didiagnosis\s+Diabetes/i, 'Lama diagnosis diabetes (bulan)', bulan)) return false;
    } else {
      const daftar = [
        [/sering\s+merasa\s+sangat\s+lapar.*makan\s+lebih\s+banyak/i, 'Sering sangat lapar', 'Gula Darah Anak - Sering Lapar'],
        [/sering\s+merasa\s+haus.*banyak\s+minum/i, 'Sering haus', 'Gula Darah Anak - Sering Haus'],
        [/penurunan\s+berat\s+badan.*nafsu\s+makan\s+meningkat/i, 'Penurunan berat badan', 'Gula Darah Anak - Berat Badan Turun'],
        [/anggota\s+keluarga\s+lainnya.*saudara\s+kandung.*kencing\s+manis/i, 'Keluarga kencing manis', 'Gula Darah Anak - Keluarga Diabetes']
      ];
      for (const [rx, label, header] of daftar) {
        if (!await pilihRadio(form, rx, label, biner(rowExcel, header))) return false;
      }
    }
    return kirimDanVerifikasi(form, 'Faktor Risiko Gula Darah Anak');
  });
}
module.exports = { run, POLA };

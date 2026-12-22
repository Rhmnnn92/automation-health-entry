'use strict';
// MANDIRI 11 - Faktor Risiko TB - Anak Kelas 4-12 (tanpa cabang)
// Kolom Excel OPSIONAL; kosong = default:
//   TB Kelas 4-12 - Batuk            (Ya, lebih dari 2 minggu / Ya, kurang dari 2 minggu / Tidak batuk) -> default Tidak batuk
//   TB Kelas 4-12 - BB Nafsu Makan   Ya/Tidak -> default Tidak
//   TB Kelas 4-12 - Demam            Ya/Tidak -> default Tidak
//   TB Kelas 4-12 - Keringat Malam   Ya/Tidak -> default Tidak
const { ambil, biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');

const POLA = /Faktor\s+Risiko\s+TB\s*-\s*(Anak\s+Kelas\s+4\s*-\s*12|Mandiri)/i;
const BATUK = ['Ya, lebih dari 2 minggu', 'Ya, kurang dari 2 minggu', 'Tidak batuk'];

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 11 Faktor Risiko TB Anak Kelas 4-12', POLA, async form => {
    const raw = ambil(rowExcel, 'TB Kelas 4-12 - Batuk', 'Tidak batuk');
    const batuk = BATUK.find(x => x.toLowerCase() === raw.toLowerCase());
    if (!batuk) throw new Error(`TB Kelas 4-12 - Batuk wajib salah satu: ${BATUK.join(' / ')}`);

    if (!await pilihRadio(form, /batuk\s+yang\s+tidak\s+sembuh[-\s]*sembuh/i, 'Status batuk', batuk)) return false;
    if (!await pilihRadio(form, /berat\s+badan.*turun.*BB\s+tidak\s+naik.*nafsu\s+makan/i, 'BB/nafsu makan', biner(rowExcel, 'TB Kelas 4-12 - BB Nafsu Makan'))) return false;
    if (!await pilihRadio(form, /demam\s+hilang\s+timbul.*tanpa\s+sebab/i, 'Demam hilang timbul', biner(rowExcel, 'TB Kelas 4-12 - Demam'))) return false;
    if (!await pilihRadio(form, /berkeringat\s+di\s+malam\s+hari/i, 'Berkeringat malam', biner(rowExcel, 'TB Kelas 4-12 - Keringat Malam'))) return false;
    return kirimDanVerifikasi(form, 'Faktor Risiko TB Anak Kelas 4-12');
  });
}
module.exports = { run, POLA };

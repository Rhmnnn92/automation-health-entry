'use strict';
// NAKES 12 - Pemeriksaan Hepatitis (Anak Sekolah): rapid test Hepatitis B dan C (2 pilihan radio, tanpa cabang)
// Kolom Excel OPSIONAL (isi "Reaktif" atau "Non Reaktif"); kosong = Non Reaktif:
//   Nakes Anak - Hepatitis B   -> HBsAg Non Reaktif / HBsAg Reaktif
//   Nakes Anak - Hepatitis C   -> Anti HCV Non Reaktif / Anti HCV Reaktif
const { ambil } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');

const POLA = /Pemeriksaan\s+Hepatitis/i;
const rapat = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');

function reaktif(rowExcel, header) {
  const v = rapat(ambil(rowExcel, header, 'Non Reaktif')).replace(/^(hbsag|antihcv)/, '');
  if (v === 'nonreaktif' || v === 'negatif' || v === 'tidak') return false;
  if (v === 'reaktif' || v === 'positif' || v === 'ya') return true;
  throw new Error(`${header} wajib: Reaktif / Non Reaktif. Terbaca: ${ambil(rowExcel, header)}`);
}

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 12 Pemeriksaan Hepatitis (Anak Sekolah)', POLA, async form => {
    const hbv = reaktif(rowExcel, 'Nakes Anak - Hepatitis B') ? 'HBsAg Reaktif' : 'HBsAg Non Reaktif';
    const hcv = reaktif(rowExcel, 'Nakes Anak - Hepatitis C') ? 'Anti HCV Reaktif' : 'Anti HCV Non Reaktif';
    if (!await pilihRadio(form, /Hasil\s+Rapid\s+Test\s+Hepatitis\s+B/i, 'Rapid test Hepatitis B', hbv)) return false;
    if (!await pilihRadio(form, /Hasil\s+Rapid\s+Test\s+Hepatitis\s+C/i, 'Rapid test Hepatitis C', hcv)) return false;
    return kirimDanVerifikasi(form, 'Pemeriksaan Hepatitis (Anak Sekolah)');
  });
}
module.exports = { run, POLA };

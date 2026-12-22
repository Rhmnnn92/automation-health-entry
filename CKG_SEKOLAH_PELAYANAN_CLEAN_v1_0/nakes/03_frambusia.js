'use strict';
// NAKES 03 - Pemeriksaan Penyakit Frambusia (untuk daerah endemis atau berisiko frambusia)
// Q1 Apakah ada papul/nodul/ulkus/krusta papiloma?  Suspek frambusia / Bukan frambusia / Tidak Ada   (default Tidak Ada)
//   Hanya bila Q1 = Suspek frambusia -> muncul Q2 "Hasil pemeriksaan RDT Treponema Frambusia": Reaktif / Non Reaktif (default Non Reaktif)
// Kolom Excel OPSIONAL: "Nakes Anak - Frambusia", "Nakes Anak - Frambusia RDT"
const { ambil } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');
const POLA = /Pemeriksaan\s+Penyakit\s+Frambusia/i;
const allowed = ['Suspek frambusia', 'Bukan frambusia', 'Tidak Ada'];
const allowedRdt = ['Reaktif', 'Non Reaktif'];

const rapat = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
function pilih(raw, daftar, header) {
  const v = daftar.find(x => rapat(x) === rapat(raw));
  if (!v) throw new Error(`${header} wajib: ${daftar.join(' / ')}`);
  return v;
}

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 03 Frambusia Anak Sekolah', POLA, async form => {
    const value = pilih(ambil(rowExcel, 'Nakes Anak - Frambusia', 'Tidak Ada'), allowed, 'Nakes Anak - Frambusia');
    if (!await pilihRadio(form, /papul\/nodul\/ulkus\/krusta\s+papiloma/i, 'Frambusia', value)) return false;

    if (value === 'Suspek frambusia') {
      // Pertanyaan cabang: baru muncul setelah Q1 = Suspek frambusia
      await form.waitForTimeout(350);
      const rdt = pilih(ambil(rowExcel, 'Nakes Anak - Frambusia RDT', 'Non Reaktif'), allowedRdt, 'Nakes Anak - Frambusia RDT');
      if (!await pilihRadio(form, /hasil\s+pemeriksaan\s+RDT\s+Treponema/i, 'RDT Treponema Frambusia', rdt)) return false;
    }
    return kirimDanVerifikasi(form, 'Frambusia Anak Sekolah');
  });
}
module.exports = { run, POLA };

'use strict';
const { ambil } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');
// Skrining Telinga dan Mata (11 pertanyaan, tanpa cabang). Kolom Excel opsional; kosong = semua normal, tidak berkacamata.
const POLA = /Skrining\s+Telinga\s+dan\s+Mata\s*-\s*Anak\s+Sekolah/i;

// Default bila kolom Excel kosong = pilihan pertama (normal / tidak ada kelainan / tidak berkacamata).
const rapat = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
function val(row, header, allowed) {
  const raw = ambil(row, header);
  if (!raw) return allowed[0];
  const v = allowed.find(x => rapat(x) === rapat(raw));
  if (!v) throw new Error(`${header} wajib: ${allowed.join(' / ')}`);
  return v;
}

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 06 Skrining Telinga dan Mata - Anak Sekolah', POLA, async form => {
    const pend = ['Normal', 'Ada indikasi gangguan pendengaran'];
    const serumen = ['Tidak ada serumen impaksi', 'Ada serumen impaksi'];
    const infeksi = ['Tidak ada infeksi telinga', 'Ada infeksi telinga'];
    const mata = ['Normal', 'Curiga kelainan mata'];
    const visus = ['Normal (visus 6/6 - 6/9)', 'Ada indikasi gangguan penglihatan (visus <6/9)'];
    const yn = ['Tidak', 'Ya'];

    const qs = [
      [/gangguan\s+pendengaran\s+di\s+telinga\s+kanan/i, 'Pendengaran kanan', val(rowExcel, 'Nakes Anak - Pendengaran Kanan', pend)],
      [/gangguan\s+pendengaran\s+di\s+telinga\s+kiri/i, 'Pendengaran kiri', val(rowExcel, 'Nakes Anak - Pendengaran Kiri', pend)],
      [/serumen\s+impaksi\s+di\s+telinga\s+kanan/i, 'Serumen kanan', val(rowExcel, 'Nakes Anak - Serumen Kanan', serumen)],
      [/serumen\s+impaksi\s+di\s+telinga\s+kiri/i, 'Serumen kiri', val(rowExcel, 'Nakes Anak - Serumen Kiri', serumen)],
      [/infeksi\s+di\s+telinga\s+kanan/i, 'Infeksi kanan', val(rowExcel, 'Nakes Anak - Infeksi Telinga Kanan', infeksi)],
      [/infeksi\s+di\s+telinga\s+kiri/i, 'Infeksi kiri', val(rowExcel, 'Nakes Anak - Infeksi Telinga Kiri', infeksi)],
      [/selaput\s+mata\s+merah.*pupil\s+putih.*mata\s+kanan/i, 'Kelainan mata kanan', val(rowExcel, 'Nakes Anak - Kelainan Mata Kanan', mata)],
      [/selaput\s+mata\s+merah.*pupil\s+putih.*mata\s+kiri/i, 'Kelainan mata kiri', val(rowExcel, 'Nakes Anak - Kelainan Mata Kiri', mata)],
      [/tajam\s+penglihatan\s+mata\s+kanan/i, 'Tajam penglihatan kanan', val(rowExcel, 'Nakes Anak - Tajam Penglihatan Kanan', visus)],
      [/tajam\s+penglihatan\s+mata\s+kiri/i, 'Tajam penglihatan kiri', val(rowExcel, 'Nakes Anak - Tajam Penglihatan Kiri', visus)],
      [/menggunakan\s+kacamata\s+atau\s+tidak/i, 'Menggunakan kacamata', val(rowExcel, 'Nakes Anak - Kacamata', yn)]
    ];
    for (const [rx, label, answer] of qs) if (!await pilihRadio(form, rx, label, answer)) return false;
    return kirimDanVerifikasi(form, 'Skrining Telinga dan Mata - Anak Sekolah');
  });
}
module.exports = { run, POLA };

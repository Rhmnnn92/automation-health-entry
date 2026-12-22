'use strict';
// MANDIRI 05 - Riwayat Imunisasi Rutin Anak Sekolah (SD Kelas 1-3). Form BERCABANG (dari 4 screenshot SATUSEHAT):
//   Q1 pernah polio tetes dan/atau campak rubela usia 0-24 bulan? (Ya/Tidak)
//     Tidak -> selesai (hanya Q1).
//     Ya    -> Q2 punya catatan imunisasi (buku KIA dll) / ingat riwayat? (Ya/Tidak)
//                Tidak -> selesai.
//                Ya    -> Q3-Q8 (Sudah/Belum): Polio tetes OPV dosis 1, 2, 3, 4; Campak-Rubela dosis 1; lanjutan Campak-Rubela dosis 2.
const { biner, ambil } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');
const POLA = /Riwayat\s+Imunisasi\s+Rutin\s+Anak\s+Sekolah/i;

function sudahBelum(rowExcel, header) {
  const v = ambil(rowExcel, header, 'Belum').toLowerCase();
  if (['sudah', 'ya', 'y'].includes(v)) return 'Sudah';
  if (['belum', 'tidak', 't', ''].includes(v)) return 'Belum';
  throw new Error(`Nilai ${header} harus Sudah/Belum. Terbaca: ${ambil(rowExcel, header)}`);
}

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 05 Riwayat Imunisasi Rutin Anak Sekolah', POLA, async form => {
    const q1 = biner(rowExcel, 'Imunisasi Anak - Polio Campak Rubela 0-24 Bulan');
    if (!await pilihRadio(form, /pernah\s+memperoleh\s+imunisasi\s+polio\s+tetes.*campak\s+rubela.*0\s+sd\s+24\s+bulan/i, 'Imunisasi polio/campak rubela 0-24 bln', q1)) return false;

    if (q1 === 'Ya') {
      await form.waitForTimeout(350);
      const q2 = biner(rowExcel, 'Imunisasi Anak - Punya Catatan');
      if (!await pilihRadio(form, /memiliki\s+catatan\s+imunisasi.*mengingat\s+riwayat/i, 'Punya catatan imunisasi', q2)) return false;

      if (q2 === 'Ya') {
        await form.waitForTimeout(350);
        const daftar = [
          [/polio\s+tetes\s*\(OPV\)\s+dosis\s+ke-?\s*1\b/i, 'Polio OPV dosis 1', 'Imunisasi Anak - Polio 1'],
          [/polio\s+tetes\s*\(OPV\)\s+dosis\s+ke-?\s*2\b/i, 'Polio OPV dosis 2', 'Imunisasi Anak - Polio 2'],
          [/polio\s+tetes\s*\(OPV\)\s+dosis\s+ke-?\s*3\b/i, 'Polio OPV dosis 3', 'Imunisasi Anak - Polio 3'],
          [/polio\s+tetes\s*\(OPV\)\s+dosis\s+ke-?\s*4\b/i, 'Polio OPV dosis 4', 'Imunisasi Anak - Polio 4'],
          [/imunisasi\s+Campak-?\s*Rubela\s+dosis\s+ke-?\s*1\b/i, 'Campak-Rubela dosis 1', 'Imunisasi Anak - Campak Rubela 1'],
          [/imunisasi\s+lanjutan\s+Campak-?\s*Rubela\s+dosis\s+ke-?\s*2/i, 'Campak-Rubela lanjutan dosis 2', 'Imunisasi Anak - Campak Rubela 2']
        ];
        for (const [rx, label, header] of daftar) {
          if (!await pilihRadio(form, rx, label, sudahBelum(rowExcel, header))) return false;
        }
      }
    }
    return kirimDanVerifikasi(form, 'Riwayat Imunisasi Rutin Anak Sekolah');
  });
}
module.exports = { run, POLA };

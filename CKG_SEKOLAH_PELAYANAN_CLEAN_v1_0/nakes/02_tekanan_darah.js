'use strict';
// NAKES 02 - Tekanan Darah Anak dan Remaja (2 isian angka mmHg, tanpa cabang)
// Kolom Excel OPSIONAL: "Nakes Anak - Sistolik", "Nakes Anak - Diastolik".
// Kosong = nilai NORMAL acak menurut umur (dari "Tanggal Lahir"; bila kosong/tak terbaca, perkiraan dari "Kelas": umur = kelas + 6):
//   <= 5 th : 90-100 / 55-65     6-9 th : 95-108 / 58-68
//   10-12 th: 100-112 / 62-72    >= 13 th: 105-119 / 65-78   (di bawah 120/80)
const { ambil, angka } = require('../shared/excel');
const { isiAngka, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('./service_nakes');
const POLA = /Tekanan\s+Darah\s+Anak\s+dan\s+Remaja/i;

function acak(min, max) { return min + Math.floor(Math.random() * (max - min + 1)); }

function parseTanggal(v) {
  const t = String(v == null ? '' : v).trim();
  if (!t) return null;
  if (/^\d{5}$/.test(t)) return new Date(Math.round((Number(t) - 25569) * 86400000));   // serial Excel
  let m = t.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = t.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  return null;
}

function umurTahun(rowExcel) {
  const d = parseTanggal(ambil(rowExcel, 'Tanggal Lahir'));
  if (d && !isNaN(d)) {
    const u = (Date.now() - d.getTime()) / (365.25 * 86400000);
    if (u >= 1 && u <= 25) return u;
  }
  const k = ambil(rowExcel, 'Kelas').match(/\d+/);
  if (k) return Number(k[0]) + 6;
  return 15;   // tanpa info: remaja
}

function tdNormal(umur) {
  if (umur < 6) return { sis: [90, 100], dia: [55, 65] };
  if (umur < 10) return { sis: [95, 108], dia: [58, 68] };
  if (umur < 13) return { sis: [100, 112], dia: [62, 72] };
  return { sis: [105, 119], dia: [65, 78] };
}

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'NAKES 02 Tekanan Darah Anak dan Remaja', POLA, async form => {
    const r = tdNormal(umurTahun(rowExcel));
    const sisExcel = angka(rowExcel, 'Nakes Anak - Sistolik', false);
    const diaExcel = angka(rowExcel, 'Nakes Anak - Diastolik', false);
    const sis = sisExcel !== '' ? sisExcel : String(acak(r.sis[0], r.sis[1]));
    const dia = diaExcel !== '' ? diaExcel : String(acak(r.dia[0], r.dia[1]));
    if (Number(sis) <= Number(dia)) {
      console.log(`❌ Tekanan darah tidak wajar: Sistolik ${sis} <= Diastolik ${dia}. Form TIDAK dikirim; periksa kolom "Nakes Anak - Sistolik/Diastolik" pada data siswa ini lalu jalankan ulang.`);
      return false;
    }
    if (!await isiAngka(form, /Tekanan\s+Darah\s+Sistol/i, 'Tekanan Darah Sistol', sis)) return false;
    if (!await isiAngka(form, /Tekanan\s+Darah\s+Diastol/i, 'Tekanan Darah Diastol', dia)) return false;
    return kirimDanVerifikasi(form, 'Tekanan Darah Anak dan Remaja');
  });
}
module.exports = { run, POLA };

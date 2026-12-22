'use strict';
// MANDIRI 08 - Kesehatan Reproduksi Putri - Anak Sekolah (Kelas 10-12, siswi)
//
// Alur form (pertanyaan bercabang hanya satu):
//   Q1 Sudah menstruasi?  Tidak -> Q2 keputihan, Q3 gatal-gatal  -> Kirim
//   Q1 Sudah menstruasi?  Ya    -> muncul "Pada usia berapa menstruasi pertama?"
//                                  lalu keputihan, gatal-gatal   -> Kirim
//
// Kolom Excel (SEMUA OPSIONAL; kosong = Tidak / usia normal):
//   Reproduksi Putri - Sudah Menstruasi   Ya / Tidak
//   Reproduksi Putri - Usia Menarche      kosong/Normal = "8 tahun - 16 tahun"; "<8" / ">16" / "Di luar" = "<8 tahun atau >16 tahun"
//   Reproduksi Putri - Keputihan          Ya / Tidak
//   Reproduksi Putri - Gatal Kemaluan     Ya / Tidak
const { ambil, biner } = require('../shared/excel');
const { cariBlokPertanyaan, pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');

const POLA = /Kesehatan\s+Reproduksi(\s+Putri)?(?!\s+Putra)/i;   // SATUSEHAT kini menulis baris ini hanya "Kesehatan Reproduksi"

const OPSI_USIA_NORMAL = /^8\s*tahun\s*-\s*16\s*tahun$/i;
const OPSI_USIA_LUAR = /^<\s*8\s*tahun\s*atau\s*>\s*16\s*tahun$/i;

function usiaDiLuarRentang(rowExcel) {
  const v = ambil(rowExcel, 'Reproduksi Putri - Usia Menarche').toLowerCase().replace(/\s+/g, '');
  if (!v) return false;
  return /^(<8|>16|diluar|luar|tidaknormal|abnormal)/.test(v);
}

// Pilih opsi radio berdasarkan regex teks (tahan terhadap beda spasi "8 tahun -16 tahun").
async function pilihRadioRegex(formPage, polaPertanyaan, label, polaOpsi, namaOpsi) {
  const found = await cariBlokPertanyaan(formPage, polaPertanyaan, label, 'input[type="radio"],[role="radio"]');
  if (!found) return false;
  const opsi = found.blok.getByText(polaOpsi);
  const n = await opsi.count().catch(() => 0);
  let target = null;
  for (let i = 0; i < n; i++) {
    if (await opsi.nth(i).isVisible({ timeout: 200 }).catch(() => false)) { target = opsi.nth(i); break; }
  }
  if (!target) {
    console.log(`❌ Opsi "${namaOpsi}" tidak ditemukan pada ${label}.`);
    return false;
  }
  await target.click({ force: true });
  await formPage.waitForTimeout(250);
  const terpilih = await found.blok.locator('input[type="radio"]:checked').count().catch(() => 0);
  if (!terpilih) {
    console.log(`❌ ${label}: "${namaOpsi}" belum terverifikasi.`);
    return false;
  }
  console.log(`✓ ${label}: ${namaOpsi}`);
  return true;
}

async function run(page, rowExcel) {
  // Layanan ini khusus siswi. Bila Excel jelas menyebut laki-laki, lewati (hemat waktu mencari baris).
  if (/^(l|laki)/i.test(ambil(rowExcel, 'Jenis Kelamin'))) {
    console.log('↷ MANDIRI 08 Kesehatan Reproduksi Putri dilewati (Jenis Kelamin laki-laki).');
    return true;
  }

  return jalankanLayanan(page, 'MANDIRI 08 Kesehatan Reproduksi Putri', POLA, async form => {
    const sudahHaid = biner(rowExcel, 'Reproduksi Putri - Sudah Menstruasi');

    if (!await pilihRadio(form, /sudah\s+mengalami\s+menstruasi/i, 'Sudah menstruasi', sudahHaid)) return false;

    if (sudahHaid === 'Ya') {
      // Pertanyaan cabang: baru muncul setelah Q1 = Ya
      const luar = usiaDiLuarRentang(rowExcel);
      const ok = await pilihRadioRegex(
        form,
        /usia\s+berapa.*menstruasi\s+pertama/i,
        'Usia menstruasi pertama',
        luar ? OPSI_USIA_LUAR : OPSI_USIA_NORMAL,
        luar ? '<8 tahun atau >16 tahun' : '8 tahun - 16 tahun'
      );
      if (!ok) return false;
    }

    if (!await pilihRadio(form, /pernah\s+mengalami\s+keputihan/i, 'Keputihan', biner(rowExcel, 'Reproduksi Putri - Keputihan'))) return false;
    if (!await pilihRadio(form, /gatal[-\s]*gatal\s+di\s+kemaluan/i, 'Gatal-gatal di kemaluan', biner(rowExcel, 'Reproduksi Putri - Gatal Kemaluan'))) return false;

    return kirimDanVerifikasi(form, 'Kesehatan Reproduksi Putri');
  });
}

module.exports = { run, POLA };

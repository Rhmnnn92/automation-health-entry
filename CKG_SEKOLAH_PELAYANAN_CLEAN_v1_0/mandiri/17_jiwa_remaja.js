'use strict';
// MANDIRI 13+14 - "Kesehatan Jiwa" (SATUSEHAT kini menulis KEDUA formulir, Cemas dan Depresi, dengan nama baris yang sama).
// Cara kerja: tiap baris "Kesehatan Jiwa" dibuka satu per satu; jenis formulirnya dikenali dari isi pertanyaannya
// (Cemas = "khawatir/gelisah", Depresi = "sedih/tertekan"), lalu diisi sesuai jenisnya.
const { bukaFormDariRow } = require('../shared/form');
const { tungguOverlayHilang, bacaStatusRow } = require('../shared/service');
const cemas = require('./13_cemas_remaja');
const depresi = require('./14_depresi_remaja');

const POLA = /Kesehatan\s+Jiwa/i;

async function daftarBaris(page) {
  const rows = page.locator('tbody tr');
  const n = await rows.count().catch(() => 0);
  const out = [];
  for (let i = 0; i < n; i++) {
    const txt = String(await rows.nth(i).innerText({ timeout: 1500 }).catch(() => '')).replace(/\s+/g, ' ').trim();
    if (POLA.test(txt) && /Input Data/i.test(txt)) out.push(rows.nth(i));
  }
  return out;
}

async function run(page, rowExcel) {
  console.log('');
  console.log('========================================');
  console.log('MULAI MANDIRI 13/14 Kesehatan Jiwa (Cemas + Depresi)');
  console.log('========================================');
  await tungguOverlayHilang(page);
  let total = 0;
  for (let t = 0; t < 4 && total === 0; t++) {
    total = (await daftarBaris(page)).length;
    if (total === 0) await page.waitForTimeout(700).catch(() => {});
  }
  if (total === 0) { console.log('↷ Kesehatan Jiwa tidak tampil pada pasien ini → SKIP.'); return true; }
  const selesaiJenis = new Set();
  for (let k = 0; k < total; k++) {
    await tungguOverlayHilang(page);
    const baris = await daftarBaris(page);
    const row = baris[k];
    if (!row) break;
    const st = await bacaStatusRow(row);
    if (st.selesai) { console.log(`✓ Kesehatan Jiwa baris ${k + 1} sudah selesai → SKIP.`); continue; }
    const form = await bukaFormDariRow(page, row, `MANDIRI Kesehatan Jiwa (baris ${k + 1})`);
    if (!form) return false;
    const teks = String(await form.locator('body').innerText({ timeout: 4000 }).catch(() => ''));
    let ok;
    if (/khawatir|tidak\s+tenang|gelisah/i.test(teks) && !/sedih\s+atau\s+tertekan/i.test(teks)) {
      console.log('→ Formulir ini: Gejala Cemas Remaja.'); selesaiJenis.add('cemas');
      ok = await cemas.isi(form, rowExcel);
    } else if (/sedih\s+atau\s+tertekan|tidak\s+tertarik\s+lagi/i.test(teks)) {
      console.log('→ Formulir ini: Gejala Depresi Remaja.'); selesaiJenis.add('depresi');
      ok = await depresi.isi(form, rowExcel);
    } else {
      console.log('❌ Formulir Kesehatan Jiwa tidak dikenali (bukan Cemas/Depresi).');
      return false;
    }
    if (!ok) return false;
  }
  if (selesaiJenis.size < 2) console.log(`⚠ Kesehatan Jiwa: hanya ${[...selesaiJenis].join(', ') || 'tidak ada'} yang terisi pada pasien ini.`);
  return true;
}
module.exports = { run, POLA };

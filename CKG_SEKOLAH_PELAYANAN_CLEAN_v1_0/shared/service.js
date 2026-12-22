'use strict';

const { cariRowDenganPola, wait } = require('./dom');
const { bukaFormDariRow } = require('./form');

async function bacaStatusRow(row) {
  const teks = String(await row.innerText({ timeout: 1500 }).catch(() => '')).replace(/\s+/g, ' ').trim();
  const selesai = /selesai diperiksa|lengkap|selesai/i.test(teks);
  return { teks, selesai };
}

// Layar "Memuat data.." menutup halaman: tunggu hilang sebelum mencari baris layanan.
async function tungguOverlayHilang(page, maxMs = 20000) {
  const mulai = Date.now();
  while (Date.now() - mulai < maxMs) {
    const ada = await page.getByText(/Memuat data/i).first().isVisible({ timeout: 150 }).catch(() => false);
    if (!ada) return true;
    await page.waitForTimeout(250).catch(() => {});
  }
  return false;
}

async function scrollKeAtas(page) {
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await wait(100);
}

async function jalankanLayanan(page, nama, polaLayanan, runForm) {
  console.log('');
  console.log('========================================');
  console.log(`MULAI ${nama}`);
  console.log('========================================');

  // PENTING #1: setelah kembali dari form layanan SEBELUMNYA, tabel
  // daftar layanan kadang belum sempat selesai dirender ulang oleh SPA
  // saat baris berikutnya langsung dicari — race-condition yang sudah
  // ditangani dengan retry (lihat riwayat patch v10).
  //
  // PENTING #2: grup layanan NAKES (Gizi Anak IMT/U, Tekanan Darah,
  // Frambusia/Kusta/Skabies, Skrining Telinga-Mata, Gigi, dst) ternyata
  // dimuat LAZY berdasarkan posisi scroll — baris-barisnya baru masuk
  // ke DOM setelah halaman discroll sampai ke posisinya. Grup MANDIRI
  // ada di paling atas jadi selalu ketemu tanpa scroll, tapi grup NAKES
  // ada di bawahnya dan tidak akan pernah ketemu kalau posisi scroll
  // tidak pernah digerakkan. Makanya sebelum mencari baris, mulai dari
  // scroll ke PALING ATAS dulu, baru sapu ke bawah bertahap sambil
  // mencari (opts.scroll di cariRowDenganPola).
  // Layar tidak digerakkan lebih dulu: baris yang sudah ada di DOM (termasuk yang
  // sudah termuat pada layanan sebelumnya) langsung dipakai. Sapuan scroll dari
  // atas hanya dilakukan bila baris belum ketemu, supaya layar tidak melompat
  // ke atas setiap kali pindah layanan.
  if (globalThis.__pbSesiHabis || /\/auth\/login/i.test(page.url())) { console.log(`⚠ Sesi habis: ${nama} dihentikan (siswa diulang setelah login ulang).`); return false; }
  await tungguOverlayHilang(page);
  let row = await cariRowDenganPola(page, polaLayanan, 'Input Data', { percobaan: 3, jedaMs: 300, scroll: false });

  if (!row) {
    await scrollKeAtas(page);
    row = await cariRowDenganPola(page, polaLayanan, 'Input Data', { percobaan: 14, jedaMs: 250, scroll: true });
  }

  if (!row) {
    // Tabel Mandiri berada di atas (tidak lazy). Bila tabel sudah terisi dan angkanya stabil, baris ini memang
    // tidak ada pada pasien ini: jangan buang ~20 dtk untuk reload/menunggu. Reload hanya bila tabel tampak belum termuat.
    const hitungInput = async () => {
      const rs = page.locator('tbody tr');
      const n = await rs.count().catch(() => 0);
      let c = 0;
      for (let i = 0; i < Math.min(n, 40); i++) {
        const t = String(await rs.nth(i).innerText({ timeout: 800 }).catch(() => ''));
        if (/Input Data/i.test(t)) c++;
      }
      return c;
    };
    let a = await hitungInput();
    await wait(700);
    let b = await hitungInput();
    if (a >= 3 && a === b) {
      row = await cariRowDenganPola(page, polaLayanan, 'Input Data', { percobaan: 2, jedaMs: 300, scroll: false });
    } else {
      console.log(`↷ ${nama}: tabel belum selesai dimuat, mencoba reload halaman...`);
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
      await wait(1200);
      await tungguOverlayHilang(page);
      await scrollKeAtas(page);
      row = await cariRowDenganPola(page, polaLayanan, 'Input Data', { percobaan: 14, jedaMs: 500, scroll: true });
    }
  }

  if (!row) {
    // Diagnostik: kalau memang bukan soal timing/scroll, ini bantu
    // ketahuan apakah tabelnya benar-benar kosong dari layanan ini,
    // atau pola regex-nya yang salah tebak — cukup lihat isi baris di
    // terminal lalu laporkan.
    if (globalThis.__pbSesiHabis || /\/auth\/login/i.test(page.url())) { console.log(`⚠ Sesi habis: ${nama} dihentikan, BUKAN dilewati.`); return false; }
    const rows = page.locator('tbody tr');
    const jumlahBaris = await rows.count().catch(() => 0);
    console.log(`↷ ${nama} tidak tampil pada pasien ini → SKIP. (URL=${page.url()}, jumlah baris tabel saat ini=${jumlahBaris})`);
    for (let i = 0; i < Math.min(jumlahBaris, 30); i++) {
      const txt = String(await rows.nth(i).innerText({ timeout: 1500 }).catch(() => '')).replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      const preview = txt.length > 140 ? txt.slice(0, 140) + '…' : txt;
      console.log(`    baris ${i + 1}: ${preview}`);
    }
    (page.__tidakDitemukan = page.__tidakDitemukan || []).push(nama);
    return true;
  }

  const status = await bacaStatusRow(row);
  if (status.selesai) {
    console.log(`✓ ${nama} sudah selesai → SKIP.`);
    return true;
  }

  const formPage = await bukaFormDariRow(page, row, nama);
  if (!formPage) return false;

  return runForm(formPage);
}

module.exports = { jalankanLayanan, bacaStatusRow, tungguOverlayHilang, scrollKeAtas };

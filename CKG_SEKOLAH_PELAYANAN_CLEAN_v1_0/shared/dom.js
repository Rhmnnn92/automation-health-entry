'use strict';

function norm(v) {
  return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function maskNik(nik) {
  const s = String(nik || '').replace(/\D/g, '');
  if (s.length <= 8) return s;
  return `${s.slice(0, 4)}********${s.slice(-4)}`;
}

async function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function textVisible(locator, timeout = 1200) {
  return locator.isVisible({ timeout }).catch(() => false);
}

async function pilihCustomDropdown(page, labelRegex, nilai, namaDebug) {
  const label = page.getByText(labelRegex, { exact: false }).first();
  const adaLabel = await textVisible(label, 2500);

  let kontrol = null;
  if (adaLabel) {
    const blok = label.locator(
      'xpath=ancestor::*[.//*[@role="combobox"] or .//select or .//input][1]'
    ).first();
    if (await blok.count().catch(() => 0)) {
      kontrol = blok.locator('select, [role="combobox"], input').first();
    }
  }

  if (!kontrol || !(await kontrol.count().catch(() => 0))) {
    // Fallback berdasarkan urutan kontrol di halaman.
    const candidates = page.locator('select, [role="combobox"]');
    if ((await candidates.count().catch(() => 0)) > 0) kontrol = candidates.first();
  }

  if (!kontrol || !(await kontrol.count().catch(() => 0))) {
    console.log(`❌ Dropdown ${namaDebug} tidak ditemukan.`);
    return false;
  }

  const tag = await kontrol.evaluate(el => el.tagName.toLowerCase()).catch(() => '');
  if (tag === 'select') {
    const ok = await kontrol.selectOption({ label: nilai }).then(() => true).catch(() => false);
    if (!ok) {
      console.log(`❌ Opsi "${nilai}" tidak ditemukan pada ${namaDebug}.`);
      return false;
    }
    console.log(`✓ ${namaDebug}: ${nilai}`);
    return true;
  }

  await kontrol.click({ force: true }).catch(() => {});
  await page.waitForTimeout(250);

  // Cari opsi exact yang TERLIHAT, dari belakang karena popup sering dirender di portal.
  const exact = page.getByText(nilai, { exact: true });
  const count = await exact.count().catch(() => 0);
  for (let i = count - 1; i >= 0; i--) {
    const opt = exact.nth(i);
    if (await opt.isVisible({ timeout: 250 }).catch(() => false)) {
      await opt.click({ force: true });
      await page.waitForTimeout(250);
      console.log(`✓ ${namaDebug}: ${nilai}`);
      return true;
    }
  }

  console.log(`❌ Opsi "${nilai}" tidak ditemukan pada ${namaDebug}.`);
  return false;
}

async function pilihDropdownKe(page, indeks, nilai, namaDebug) {
  const controls = page.locator('select, [role="combobox"]');
  const count = await controls.count().catch(() => 0);
  if (count <= indeks) {
    console.log(`❌ Dropdown ${namaDebug} indeks ${indeks} tidak ditemukan.`);
    return false;
  }
  const kontrol = controls.nth(indeks);
  const tag = await kontrol.evaluate(el => el.tagName.toLowerCase()).catch(() => '');
  if (tag === 'select') {
    const ok = await kontrol.selectOption({ label: nilai }).then(() => true).catch(() => false);
    if (!ok) return false;
    console.log(`✓ ${namaDebug}: ${nilai}`);
    return true;
  }
  await kontrol.click({ force: true }).catch(() => {});
  await page.waitForTimeout(200);
  const exact = page.getByText(nilai, { exact: true });
  const n = await exact.count().catch(() => 0);
  for (let i = n - 1; i >= 0; i--) {
    const item = exact.nth(i);
    if (await item.isVisible({ timeout: 250 }).catch(() => false)) {
      await item.click({ force: true });
      await page.waitForTimeout(250);
      console.log(`✓ ${namaDebug}: ${nilai}`);
      return true;
    }
  }
  return false;
}

async function cariRowDenganPola(page, pola, harusAdaAksi = null, opts = {}) {
  // Sama seperti cariBlokPertanyaan() di shared/form.js: SPA-nya kadang
  // butuh waktu untuk merender ulang tabel daftar layanan (terutama
  // tepat setelah kembali dari form layanan sebelumnya), jadi jangan
  // menyerah di satu kali percobaan saja. Default percobaan=1 supaya
  // pemanggil lama yang belum di-update tetap jalan seperti sebelumnya.
  //
  // opts.scroll: halaman daftar layanan CKG Sekolah ternyata memuat
  // grup NAKES (Gizi, Tekanan Darah, Penyakit Tropis, dst) secara LAZY
  // — baris-baris itu baru benar-benar masuk ke DOM setelah halaman
  // discroll sampai ke posisinya, bukan langsung ada semua sejak awal
  // (beda dari grup MANDIRI yang ada di paling atas). Kalau scroll:true,
  // di antara tiap percobaan kita scroll halaman bertahap ke bawah
  // supaya grup-grup itu sempat termuat.
  const { percobaan = 1, jedaMs = 500, scroll = false } = opts;

  for (let p = 1; p <= percobaan; p++) {
    const rows = page.locator('tbody tr');
    const count = await rows.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const row = rows.nth(i);
      const txt = String(await row.innerText({ timeout: 1500 }).catch(() => '')).replace(/\s+/g, ' ').trim();
      if (!pola.test(txt)) continue;
      if (harusAdaAksi && !new RegExp(harusAdaAksi, 'i').test(txt)) continue;
      return row;
    }

    if (scroll) {
      await page.evaluate(() => {
        window.scrollBy(0, Math.max(400, window.innerHeight * 0.85));
      }).catch(() => {});
    }

    if (p < percobaan) await wait(jedaMs);
  }
  return null;
}

async function klikAksiDiRow(page, row, teksAksi) {
  let target = row.getByText(new RegExp(`^${teksAksi.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), { exact: true }).first();
  if (!(await target.isVisible({ timeout: 1200 }).catch(() => false))) {
    target = row.getByRole('button', { name: new RegExp(teksAksi, 'i') }).first();
  }
  if (!(await target.isVisible({ timeout: 1200 }).catch(() => false))) {
    console.log(`❌ Aksi "${teksAksi}" tidak ditemukan pada baris.`);
    return false;
  }
  await target.click({ force: true });
  return true;
}

async function klikTerlihat(locator, namaDebug) {
  const klikNormal = await locator
    .click({ timeout: 4000 })
    .then(() => true)
    .catch(() => false);

  if (klikNormal) return true;

  return locator
    .click({ force: true, timeout: 2000 })
    .then(() => true)
    .catch(() => {
      console.log(`❌ Gagal mengklik ${namaDebug}.`);
      return false;
    });
}

async function pilihOpsiExactTerlihat(page, nilai, namaDebug) {
  // Opsi dropdown custom biasanya dirender via portal di akhir <body>,
  // jadi dicari dari belakang (indeks tertinggi = kemungkinan besar
  // yang paling baru muncul / paling atas z-index-nya).
  const exact = page.getByText(nilai, { exact: true });
  const count = await exact.count().catch(() => 0);

  for (let i = count - 1; i >= 0; i--) {
    const opt = exact.nth(i);
    if (await opt.isVisible({ timeout: 300 }).catch(() => false)) {
      const ok = await klikTerlihat(opt, `opsi "${nilai}" pada ${namaDebug}`);
      if (ok) return true;
    }
  }

  return false;
}

/**
 * Untuk dropdown CUSTOM COMPONENT (bukan <select> / role="combobox") yang
 * menampilkan teks placeholder-nya sendiri sebagai kontrol yang bisa
 * diklik langsung, contoh: kotak bertuliskan "Pilih sekolah" yang begitu
 * diklik memunculkan daftar opsi (sering lewat portal di akhir <body>).
 *
 * Strategi:
 * 1. Cari elemen dengan teks placeholder itu sendiri (mis. "Pilih sekolah")
 *    — di komponen semacam ini teks placeholder BIASANYA ada di dalam
 *    kontrol yang bisa diklik langsung (tidak perlu label terpisah).
 * 2. Klik elemen itu (klik normal dulu, fallback force).
 * 3. Cari & klik opsi EXACT sesuai nilai dari Excel.
 * 4. Verifikasi: pastikan teks nilai yang dipilih benar-benar terlihat
 *    di halaman setelah opsi diklik (indikasi kuat pilihan berhasil
 *    ter-apply, bukan cuma klik yang "sukses" secara teknis).
 */
async function pilihDropdownByPlaceholder(page, placeholderRegex, nilai, namaDebug) {
  const trigger = page.getByText(placeholderRegex, { exact: false }).first();

  if (!(await textVisible(trigger, 3000))) {
    console.log(`❌ Kontrol ${namaDebug} (placeholder) tidak ditemukan.`);
    return false;
  }

  if (!(await klikTerlihat(trigger, `kontrol ${namaDebug}`))) {
    return false;
  }

  // Beri jeda untuk daftar opsi (sering dirender via portal/animasi) muncul.
  await page.waitForTimeout(300);

  if (!(await pilihOpsiExactTerlihat(page, nilai, namaDebug))) {
    console.log(`❌ Opsi "${nilai}" tidak ditemukan pada ${namaDebug}.`);
    return false;
  }

  await page.waitForTimeout(250);

  const nilaiTerlihat = await page
    .getByText(nilai, { exact: true })
    .first()
    .isVisible({ timeout: 2500 })
    .catch(() => false);

  if (!nilaiTerlihat) {
    console.log(
      `⚠ ${namaDebug}: opsi "${nilai}" sudah diklik tapi belum terverifikasi tampil di kontrol.`
    );
    return false;
  }

  console.log(`✓ ${namaDebug} dipilih: ${nilai}`);
  return true;
}

module.exports = {
  norm,
  maskNik,
  wait,
  textVisible,
  pilihCustomDropdown,
  pilihDropdownKe,
  cariRowDenganPola,
  klikAksiDiRow,
  klikTerlihat,
  pilihOpsiExactTerlihat,
  pilihDropdownByPlaceholder
};

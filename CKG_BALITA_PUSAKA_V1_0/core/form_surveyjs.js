// Mengisi form SurveyJS di form.kemkes.go.id (struktur terbukti pada uji manual 17 Okt 2026).
const { norm, pilihOpsi } = require('./cocok_opsi');

const SEL_Q = '.sd-question';

// Menunggu kondisi terpenuhi (polling rapat) alih-alih jeda tetap.
async function tungguSampai(page, fn, maxMs = 800, stepMs = 30) {
  const t0 = Date.now();
  for (;;) {
    if (await fn()) return true;
    if (Date.now() - t0 >= maxMs) return false;
    await page.waitForTimeout(stepMs);
  }
}

async function tungguPertanyaan(page, index, timeoutMs = 10000) {
  const semua = page.locator(`${SEL_Q}:visible`);
  const mulai = Date.now();
  while (Date.now() - mulai < timeoutMs) {
    if ((await semua.count()) > index) return semua.nth(index);
    await page.waitForTimeout(40);
  }
  throw new Error(`Pertanyaan ke-${index + 1} tidak muncul`);
}

// Isian yang pertanyaannya hanya tampil pada usia tertentu: dicocokkan lewat judul pertanyaan.
const KUNCI = {
  'Nakes - Berat Badan': /berat\s*badan/i,
  'Nakes - Tinggi Badan': /tinggi\s*badan|panjang\s*badan/i,
  'Nakes - Posisi Pengukuran': /posisi/i,
  'Nakes - Lingkar Kepala': /lingkar/i,
  // Skrining Telinga dan Mata: pertanyaan yang tampil berbeda menurut umur -> cocokkan lewat judul, lewati bila tidak tampil.
  'Nakes - Daya Dengar': /daya\s*dengar/i,
  'Nakes - Daya Lihat': /daya\s*lihat/i,
  'Nakes - Serumen Impaksi': /serumen|serumen impaksi/i,
  'Nakes - Infeksi Telinga': /infeksi\s*telinga/i,
  'Nakes - Kelainan Mata': /selaput mata|kornea|kelainan mata|bola mata/i,
  // Penapisan KMPE dan GPPH: anak < 3 th hanya punya satu pertanyaan -> cocokkan lewat judul, lewati yang tidak tampil.
  'Nakes - Penapisan KMPE GPPH 1': /tantrum/i,
  'Nakes - Penapisan KMPE GPPH 2': /duduk tenang|meledak/i
};

async function cariPertanyaanJudul(page, re, timeoutMs) {
  const mulai = Date.now();
  while (Date.now() - mulai < timeoutMs) {
    const semua = page.locator(`${SEL_Q}:visible`);
    const n = await semua.count();
    for (let i = 0; i < n; i++) {
      const j = await judulPertanyaan(semua.nth(i));
      if (re.test(j)) return semua.nth(i);
    }
    await page.waitForTimeout(60);
  }
  return null;
}

async function jenisPertanyaan(q) {
  return q.evaluate((el) => {
    if (el.querySelector('[role="combobox"], .sd-dropdown')) return 'dropdown';
    if (el.querySelector('input[type="radio"]')) return 'radio';
    if (el.querySelector('input:not([type="hidden"]), textarea')) return 'input';
    return 'unknown';
  });
}

async function judulPertanyaan(q) {
  return (await q.locator('.sd-question__title, h5, h4').first().innerText().catch(() => '')).trim().replace(/\s+/g, ' ');
}

async function jawabRadio(page, q, f, nilai) {
  let items = q.locator('.sd-selectbase__item');
  if ((await items.count()) === 0) items = q.locator('label:has(input[type="radio"])');
  const teks = (await items.allInnerTexts()).map((t) => t.trim());
  const idx = pilihOpsi(f.key, nilai, teks);
  if (idx < 0) throw new Error(`Opsi "${nilai}" tidak ada. Pilihan: ${teks.join(' | ')}`);
  const item = items.nth(idx);
  await item.scrollIntoViewIfNeeded().catch(() => {});
  const target = item.locator('label, .sd-item__control-label').first();
  try {
    await ((await target.count()) ? target : item).click({ timeout: 3000 });
  } catch (_) {
    await item.locator('input[type="radio"]').first().evaluate((el) => el.click());
  }
  const cekRadio = () => item.locator('input[type="radio"]').first().isChecked().catch(() => false);
  let ok = await tungguSampai(page, cekRadio, 600, 25);
  if (!ok) {
    await item.locator('input[type="radio"]').first().evaluate((el) => el.click()).catch(() => {});
    ok = await tungguSampai(page, cekRadio, 600, 25);
    if (!ok) {
      throw new Error(`Radio "${teks[idx]}" tidak terpilih`);
    }
  }
  return teks[idx];
}

async function dropdownTerisi(q, teksPilihan) {
  return q.evaluate((el, teks) => {
    const rapi = (t) => String(t || '').toLowerCase().replace(/[\u2018\u2019\u201C\u201D'"]/g, '').replace(/\s+/g, ' ').trim();
    const kosong = el.querySelector('.sd-dropdown--empty');
    const target = rapi(teks);
    let tampil = rapi(el.innerText);
    el.querySelectorAll('input').forEach((i) => { tampil += ' ' + rapi(i.value); });
    const adaClear = !!el.querySelector('.sd-dropdown_clean-button:not(.sd-hidden), [class*="clean-button"]:not(.sd-hidden)');
    return { kosong: !!kosong, cocokTeks: tampil.includes(target), adaClear };
  }, teksPilihan);
}

async function jawabDropdown(page, q, f, nilai, log = () => {}) {
  const pemicu = q.locator('[role="combobox"], .sd-dropdown').first();
  await pemicu.scrollIntoViewIfNeeded().catch(() => {});
  let terakhir = '';
  for (let percobaan = 1; percobaan <= 3; percobaan++) {
    // Daftar pilihan sisa dari pertanyaan sebelumnya masih terbuka? Tutup dulu agar tidak terbaca sebagai pilihan pertanyaan ini.
    if (percobaan === 1 && (await page.locator('[role="option"]:visible, .sd-list__item:visible').count()) > 0) {
      await page.keyboard.press('Escape').catch(() => {});
      await tungguSampai(page, async () => (await page.locator('[role="option"]:visible, .sd-list__item:visible').count()) === 0, 800, 40);
    }
    const sudahBuka = (await page.locator('[role="option"]:visible, .sd-list__item:visible').count()) > 0;
    if (!sudahBuka) {
      await pemicu.click({ timeout: 3000 }).catch(() => pemicu.evaluate((el) => el.click()));
      await tungguSampai(page, async () => (await page.locator('[role="option"]:visible, .sd-list__item:visible').count()) > 0, 1500, 30);
    }
    const opsi = page.locator('[role="option"]:visible, .sd-list__item:visible');
    if ((await opsi.count()) === 0) { terakhir = 'daftar pilihan tidak muncul'; continue; }
    const teks = (await opsi.allInnerTexts()).map((t) => t.trim());
    const idx = pilihOpsi(f.key, nilai, teks);
    if (idx < 0) {
      await page.keyboard.press('Escape').catch(() => {});
      if (percobaan < 3) {   // mungkin daftar pertanyaan lain yang terbaca: tutup lalu coba buka ulang
        terakhir = `Opsi "${nilai}" tidak ada di: ${teks.join(' | ')}`;
        await page.waitForTimeout(250).catch(() => {});
        continue;
      }
      throw new Error(`Opsi "${nilai}" tidak ada. Pilihan: ${teks.join(' | ')}`);
    }
    await opsi.nth(idx).scrollIntoViewIfNeeded().catch(() => {});
    await opsi.nth(idx).click({ timeout: 3000 }).catch(() => opsi.nth(idx).evaluate((el) => el.click()));
    await tungguSampai(page, async () => {
      const s = await dropdownTerisi(q, teks[idx]);
      return !s.kosong && (s.cocokTeks || s.adaClear);
    }, 1000, 40);
    const st = await dropdownTerisi(q, teks[idx]);
    const popupMasihBuka = (await page.locator('[role="option"]:visible, .sd-list__item:visible').count()) > 0;
    terakhir = `pilihan "${teks[idx]}" | kosong=${st.kosong} cocokTeks=${st.cocokTeks} clear=${st.adaClear} popupBuka=${popupMasihBuka} | semua pilihan: ${teks.join(' | ')}`;
    if (!st.kosong && (st.cocokTeks || st.adaClear || !popupMasihBuka)) return teks[idx];
    if (popupMasihBuka) await page.keyboard.press('Escape').catch(() => {});
  }
  throw new Error(`Dropdown tidak terisi untuk "${nilai}" (${terakhir})`);
}

async function jawabAngka(page, q, f, nilai) {
  const input = q.locator('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), textarea').first();
  await input.scrollIntoViewIfNeeded().catch(() => {});
  const terbaca = await input.evaluate((el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(v));
    ['input', 'change', 'blur'].forEach((n) => el.dispatchEvent(new Event(n, { bubbles: true })));
    return el.value;
  }, nilai);
  if (Number(String(terbaca).replace(',', '.')) !== Number(String(nilai).replace(',', '.'))) {
    throw new Error(`Angka tidak menetap (diisi ${nilai}, terbaca ${terbaca})`);
  }
  return String(terbaca);
}

async function jawab(page, q, f, nilai) {
  const jenis = await jenisPertanyaan(q);
  if (jenis === 'dropdown') return jawabDropdown(page, q, f, nilai);
  if (jenis === 'radio') return jawabRadio(page, q, f, nilai);
  if (jenis === 'input') return jawabAngka(page, q, f, nilai);
  throw new Error('Jenis pertanyaan tidak dikenali');
}

async function kirimForm(page) {
  const tombol = page.locator('input.sd-navigation__complete-btn, input[type="button"][value="Kirim"], button:has-text("Kirim")').first();
  if (!(await tombol.isVisible({ timeout: 3000 }).catch(() => false))) {
    throw new Error('Tombol Kirim tidak ditemukan');
  }
  await tombol.scrollIntoViewIfNeeded().catch(() => {});
  await tombol.click({ timeout: 4000 }).catch(() => tombol.evaluate((el) => el.click()));

  const mulai = Date.now();
  while (Date.now() - mulai < 30000) {
    await page.waitForTimeout(80);
    let url = '';
    try { url = page.url(); } catch (_) { return true; }   // tab form menutup sendiri
    if (page.isClosed()) return true;
    if (/sehatindonesiaku\.kemkes\.go\.id/i.test(url)) return true;
    const selesaiUtama = await page.getByText(/Kembali ke Halaman Utama/i).first().isVisible({ timeout: 100 }).catch(() => false);
    if (selesaiUtama) {   // halaman "terkirim" form.kemkes (tanpa redirect otomatis)
      await page.getByText(/Kembali ke Halaman Utama/i).first().click({ timeout: 3000 }).catch(() => {});
      return true;
    }
    const err = await page.locator('.sd-question__erbox:visible').allInnerTexts().catch(() => []);
    if (err.length && err.join('').trim()) {
      throw new Error('Validasi form: ' + err.join(' / ').replace(/\s+/g, ' ').trim());
    }
  }
  throw new Error('Setelah Kirim, halaman tidak kembali ke detail pemeriksaan');
}

/**
 * @param group  {id,title,fields:[{key,type,...}]} dari skema_balita.json
 * @param row    data pasien (nilai sudah dinormalisasi/default oleh PUSAKA)
 */
async function isiFormSurveyInti(page, group, row, log = console.log) {
  // Form kadang crash/429/503: tunggu pertanyaan, bila halaman jelas error -> langsung muat ulang (sampai 3 kali).
  let muncul = false;
  const MAKS = 4;
  for (let coba = 0; coba < MAKS && !muncul; coba++) {
    const batasMs = coba === 0 ? 12000 : 15000;
    const t0 = Date.now();
    while (Date.now() - t0 < batasMs) {
      muncul = await page.locator(SEL_Q).first().isVisible({ timeout: 300 }).catch(() => false);
      if (muncul) break;
      if (page.isClosed()) break;
      if (Date.now() - t0 > 500 && (await halamanBermasalah(page))) break;
      await page.waitForTimeout(400).catch(() => {});
    }
    if (muncul || page.isClosed()) break;
    if (coba < MAKS - 1) await pulihkanHalaman(page, log, 'form', coba);
  }
  if (!muncul) throw new Error('Pertanyaan form tidak muncul (form SATUSEHAT error; coba lagi nanti)');
  await page.waitForTimeout(60);

  const urut = group.fields.filter((f) => String(row[f.key] ?? '').trim() !== '');
  if (urut.length === 0) throw new Error('Tidak ada nilai untuk form ini');

  let diisi = 0;
  for (let i = 0; i < urut.length; i++) {
    const f = urut[i];
    const nilai = String(row[f.key]).trim();
    let q;
    if (KUNCI[f.key]) {
      // isian yang pertanyaannya bisa tidak tampil (tergantung usia): cari menurut judul, lewati bila tidak ada
      q = await cariPertanyaanJudul(page, KUNCI[f.key], 3500);
      if (!q) {
        log(`   (lewati "${f.label}": pertanyaan tidak tampil di form ini)`);
        continue;
      }
    } else {
      q = await tungguPertanyaan(page, diisi);
    }
    const judul = await judulPertanyaan(q);
    const dipilih = await jawab(page, q, f, nilai);
    diisi++;
    log(`   Q${diisi} ${judul ? '(' + judul.slice(0, 50) + ') ' : ''}= ${dipilih}`);
    await page.waitForTimeout(40);
  }

  const total = await page.locator(`${SEL_Q}:visible`).count();
  if (total > diisi) {
    log(`   ⚠ Ada ${total - diisi} pertanyaan tampil yang tidak ada datanya; Kirim tetap dicoba.`);
  }
  await kirimForm(page);
}

// ---- Pemulihan halaman SATUSEHAT yang macet/error (dipakai juga oleh runner)
async function halamanBermasalah(page) {
  try {
    const t = await page.evaluate(() => (document.body && document.body.innerText || '').slice(0, 400));
    if (/\b429\b|too many requests/i.test(t)) return '429';
    if (/application error|client-side exception/i.test(t)) return 'error';
    if (/service unavailable|bad gateway|gateway time-?out|\b50[234]\b/i.test(t)) return 'server';
  } catch (_) {}
  return null;
}

/** Muat ulang halaman. 429/server error: tunggu dulu (bertahap) supaya tidak memperparah. */
async function pulihkanHalaman(page, log, label, percobaan) {
  const jenis = await halamanBermasalah(page);
  const jeda = jenis === '429' ? 2000 * (percobaan + 1) : jenis === 'server' ? 3000 * (percobaan + 1) : 500;
  const nama = jenis === '429' ? '429 Too Many Requests' : jenis === 'server' ? 'Service Unavailable' : 'halaman macet/error';
  (log || console.log)('   ⚠ ' + (label ? label + ': ' : '') + nama + ' di sisi SATUSEHAT, tunggu ' + Math.round(jeda / 1000) + ' dtk lalu muat ulang (' + (percobaan + 1) + ')...');
  await page.waitForTimeout(jeda).catch(() => {});
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
}

/** Isi form; bila halaman crash di tengah jalan (Application error / 429 / Service Unavailable): muat ulang lalu isi dari awal. */
async function isiFormSurvey(page, group, row, log = console.log) {
  const MAKS_ULANG = 3;
  for (let u = 0; ; u++) {
    try {
      return await isiFormSurveyInti(page, group, row, log);
    } catch (e) {
      if (page.isClosed() || u >= MAKS_ULANG) throw e;
      const jenis = await halamanBermasalah(page);
      if (!jenis) throw e;
      await pulihkanHalaman(page, log, 'di tengah pengisian', u);
    }
  }
}


module.exports = { isiFormSurvey, kirimForm, tungguPertanyaan , halamanBermasalah, pulihkanHalaman };

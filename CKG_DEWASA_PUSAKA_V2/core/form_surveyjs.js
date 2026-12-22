// Mengisi form SurveyJS di form.kemkes.go.id (paket Dewasa; pertanyaan dicocokkan lewat TEKS JUDUL).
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

const SEL_OPSI = '[role="option"]:visible, .sd-list__item:visible';

async function tutupDaftarTerbuka(page) {
  for (let i = 0; i < 3; i++) {
    if ((await page.locator(SEL_OPSI).count()) === 0) return;
    await page.keyboard.press('Escape').catch(() => {});
    await tungguSampai(page, async () => (await page.locator(SEL_OPSI).count()) === 0, 600, 30);
  }
}

async function jawabDropdown(page, q, f, nilai, log = () => {}) {
  const pemicu = q.locator('[role="combobox"], .sd-dropdown').first();
  await pemicu.scrollIntoViewIfNeeded().catch(() => {});
  let terakhir = '';
  for (let percobaan = 1; percobaan <= 3; percobaan++) {
    // Daftar milik pertanyaan SEBELUMNYA bisa masih terlihat sebentar: tutup dulu, lalu buka daftar pertanyaan ini.
    await tutupDaftarTerbuka(page);
    await pemicu.click({ timeout: 3000 }).catch(() => pemicu.evaluate((el) => el.click(), null, { timeout: 2000 }).catch(() => {}));
    await tungguSampai(page, async () => (await page.locator(SEL_OPSI).count()) > 0, 1500, 30);
    const opsi = page.locator(SEL_OPSI);
    if ((await opsi.count()) === 0) { terakhir = 'daftar pilihan tidak muncul'; continue; }
    const teks = (await opsi.allInnerTexts()).map((t) => t.trim());
    const idx = pilihOpsi(f.key, nilai, teks);
    if (idx < 0) {
      await page.keyboard.press('Escape').catch(() => {});
      throw new Error(`Opsi "${nilai}" tidak ada. Pilihan: ${teks.join(' | ')}`);
    }
    try {
      await opsi.nth(idx).scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
      await opsi.nth(idx).click({ timeout: 3000 }).catch(() => opsi.nth(idx).evaluate((el) => el.click(), null, { timeout: 2000 }));
    } catch (e) {
      terakhir = 'klik pilihan gagal: ' + String(e && e.message).split('\n')[0];
      continue;   // daftar berubah/tertutup: ulangi dari awal
    }
    await tungguSampai(page, async () => {
      const s = await dropdownTerisi(q, teks[idx]);
      return !s.kosong && (s.cocokTeks || s.adaClear);
    }, 1000, 40);
    const st = await dropdownTerisi(q, teks[idx]);
    const popupMasihBuka = (await page.locator(SEL_OPSI).count()) > 0;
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

/**
 * Kolom angka di SATUSEHAT hanya menerima angka. Data lama (mis. "Merokok - Bungkus Tahun" = "20-30 bungkus tahun",
 * sisa form versi pilihan) membuat form gagal dan diulang berkali-kali (±45 dtk). Ubah ke angka; kalau tidak
 * bisa diubah, kembalikan '' (pertanyaan dilewati; kolom angka merokok memang tidak wajib).
 */
function normalisasiAngka(f, nilai, row) {
  const v = String(nilai).trim();
  if (/^-?\d+([.,]\d+)?$/.test(v)) return v;
  const angka = (v.match(/\d+([.,]\d+)?/g) || []).map((x) => Number(x.replace(',', '.')));
  if (!angka.length) return '';
  if (/bungkus\s*tahun/i.test(String(f.key) + ' ' + v)) {
    // "Sudah berapa tahun merokok?" <- bungkus-tahun (batang/hari ÷ 20 × tahun): tahun = BT × 20 ÷ batang per hari.
    const bt = angka.length >= 2 ? (angka[0] + angka[1]) / 2 : (/^\s*>/.test(v) ? angka[0] + 1 : angka[0]);
    const batang = Number(String((row && row['Merokok - Batang Per Hari']) ?? '').replace(',', '.'));
    if (!(batang > 0)) return '';
    return String(Math.min(70, Math.max(1, Math.round((bt * 20) / batang))));
  }
  return String(angka[0]);
}

async function jawab(page, q, f, nilai, row) {
  const jenis = await jenisPertanyaan(q);
  if (jenis === 'dropdown') return jawabDropdown(page, q, f, nilai);
  if (jenis === 'radio') return jawabRadio(page, q, f, nilai);
  if (jenis === 'input') {
    const angka = normalisasiAngka(f, nilai, row);
    if (angka === '') return '(dilewati: nilai "' + nilai + '" bukan angka)';
    return jawabAngka(page, q, f, angka);
  }
  throw new Error('Jenis pertanyaan tidak dikenali');
}

async function kirimForm(page) {
  const tombol = page.locator('input.sd-navigation__complete-btn, input[type="button"][value="Kirim"], button:has-text("Kirim")').first();
  if (!(await tombol.isVisible({ timeout: 3000 }).catch(() => false))) {
    throw new Error('Tombol Kirim tidak ditemukan');
  }
  await tombol.scrollIntoViewIfNeeded().catch(() => {});
  try {
    await tombol.click({ timeout: 4000 }).catch(() => tombol.evaluate((el) => el.click()));
  } catch (e) {
    if (page.isClosed()) return true;   // tab menutup sendiri saat Kirim
    throw e;
  }

  const mulai = Date.now();
  while (Date.now() - mulai < 30000) {
    try { await page.waitForTimeout(80); } catch (_) { return true; }   // tab form menutup sendiri setelah Kirim
    let url = '';
    try { url = page.url(); } catch (_) { return true; }   // tab form menutup sendiri
    if (page.isClosed()) return true;
    let host = '';
    try { host = new URL(url).hostname; } catch (_) {}
    if (host && !/form\.kemkes\.go\.id$/i.test(host)) return true;   // kembali ke situs utama = berhasil
    const selesaiUtama = await page.getByText(/Kembali ke Halaman Utama/i).first().isVisible({ timeout: 100 }).catch(() => false);
    if (selesaiUtama) {   // halaman "terkirim" dari form.kemkes (tanpa redirect otomatis)
      await page.getByText(/Kembali ke Halaman Utama/i).first().click({ timeout: 3000 }).catch(() => {});
      return true;
    }
    const err = await page.locator('.sd-question__erbox:visible, .sd-element__erbox:visible, [class*="erbox"]:visible').allInnerTexts().catch(() => []);
    if (err.length && err.join('').trim()) {
      throw new Error('Validasi form: ' + err.join(' / ').replace(/\s+/g, ' ').trim());
    }
    const wajib = await page.getByText(/Response required|wajib diisi/i).first().isVisible({ timeout: 100 }).catch(() => false);
    if (wajib) throw new Error('Validasi form: Response required (ada pertanyaan wajib yang belum terisi)');
  }
  throw new Error('Setelah Kirim, halaman tidak kembali ke detail pemeriksaan');
}


const STOP = new Set(['yang', 'dan', 'atau', 'apakah', 'anda', 'dalam', 'pada', 'untuk', 'dengan', 'dari', 'ini', 'itu', 'kah', 'sudah', 'berapa', 'adalah', 'oleh', 'ke', 'di']);
function token(teks, buangKurung) {
  return String(teks || '')
    .toLowerCase()
    .replace(buangKurung ? /\([^)]*\)/g : /[()]/g, ' ')   // label PUSAKA: keterangan dalam kurung diabaikan; judul situs: isi kurung dipakai
    .replace(/^\s*\d+[.)]\s*/, '')          // nomor soal di depan judul
    .replace(/[^a-z0-9À-ɏ\-<>=]+/g, ' ')
    .split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t));
}
function skor1(tokLabel, tokJudul) {
  const a = new Set(tokLabel);
  const b = new Set(tokJudul);
  if (!a.size || !b.size) return 0;
  let k = 0;
  for (const t of a) if (b.has(t)) k++;
  return 0.75 * (k / a.size) + 0.25 * (k / b.size);   // sebagian besar: kata label ada di judul situs
}
function skor(label, judul) {
  const tj = token(judul, false);
  return Math.max(skor1(token(label, true), tj), skor1(token(label, false), tj));
}

// Daftar pertanyaan tampil: [{loc, judul, id}] ; id = judul#kemunculan ke-n
async function pertanyaanTampil(page) {
  const semua = page.locator(`${SEL_Q}:visible`);
  const n = await semua.count();
  const hit = {};
  const out = [];
  for (let i = 0; i < n; i++) {
    const loc = semua.nth(i);
    const judul = await judulPertanyaan(loc);
    hit[judul] = (hit[judul] || 0) + 1;
    out.push({ loc, judul, id: judul + '#' + hit[judul] });
  }
  return out;
}

// Pilihan radio yang tampil pada sebuah pertanyaan ([] bila bukan radio / dropdown)
async function pilihanRadio(q) {
  try {
    let items = q.locator('.sd-selectbase__item');
    if ((await items.count()) === 0) items = q.locator('label:has(input[type="radio"])');
    return (await items.allInnerTexts()).map((t) => t.trim());
  } catch (_) { return []; }
}

async function cariPertanyaan(page, f, nilai, sudah, sisaNilai, timeoutMs, log) {
  const mulai = Date.now();
  let terakhir = [];
  do {
    const daftar = (await pertanyaanTampil(page)).filter((q) => !sudah.has(q.id));
    terakhir = daftar;
    const kand = [];
    for (const q of daftar) {
      let sk = skor(f.label, q.judul);
      let pasUsul = false;
      if (f.type === 'select') {
        const opsi = await pilihanRadio(q.loc);
        if (opsi.length) {
          if (pilihOpsi(f.key, nilai, opsi) < 0) continue;   // pilihan tidak memuat nilai: bukan pasangannya
          // Seluruh pilihan skema ada di pertanyaan ini dan jumlahnya sama: tanda kuat (mis. Benar semua / Salah satu / Tidak Tahu)
          const semuaAda = (f.options || []).length > 0 && f.options.every((o) => pilihOpsi(f.key, o, opsi) >= 0);
          if (semuaAda && opsi.length === f.options.length) { sk += 0.6; pasUsul = true; }
        }
      }
      if (sk >= 0.45 || (pasUsul && sk >= 0.8)) kand.push({ q, sk });
    }
    if (kand.length > 1 && log) {   // selalu dicatat bila ada lebih dari satu kandidat (untuk diagnosa)
      log('   kandidat "' + f.label.slice(0, 30) + '": ' + kand.map((k) => k.q.judul.slice(0, 22) + '=' + k.sk.toFixed(2)).join(' | '));
    }
    let terbaik = null;
    for (const k of kand) {
      // Urutan halaman = urutan isian: hanya ganti pilihan bila yang berikutnya JELAS lebih mirip.
      if (!terbaik || k.sk > terbaik.sk + 0.1) terbaik = k;
    }
    if (terbaik) return { q: terbaik.q, cara: 'judul ' + terbaik.sk.toFixed(2) };
    // Cadangan: jumlah pertanyaan tersisa == jumlah isian tersisa -> pasangkan menurut urutan
    // (hanya bila pertanyaan itu bisa menerima nilainya)
    if (daftar.length && daftar.length === sisaNilai && Date.now() - mulai > 1200) {
      const d0 = daftar[0];
      const opsi0 = f.type === 'select' ? await pilihanRadio(d0.loc) : [];
      if (!opsi0.length || pilihOpsi(f.key, nilai, opsi0) >= 0) return { q: d0, cara: 'urutan' };
    }
    await page.waitForTimeout(80);
  } while (Date.now() - mulai < timeoutMs);
  return { q: null, daftar: terakhir.map((q) => q.judul) };
}

/**
 * @param group  {id,title,kirim_kosong,fields:[{key,label,type,options}]} dari skema_dewasa.json
 * @param row    data pasien (nilai sudah dinormalisasi/default oleh PUSAKA)
 */
async function isiFormSurveyInti(page, group, row, log = console.log) {
  // Situs form.kemkes.go.id kadang crash ("Application error: a client-side exception"): muat ulang, bukan menunggu 30 dtk.
  let muncul = false;
  const MAKS = 4;
  for (let coba = 0; coba < MAKS && !muncul; coba++) {
    // Tunggu pertanyaan, tetapi langsung berhenti menunggu bila halaman jelas error/429/503 (tidak perlu menunggu penuh).
    {
      const batasMs = coba === 0 ? 12000 : 15000;
      const t0 = Date.now();
      while (Date.now() - t0 < batasMs) {
        muncul = await page.locator(SEL_Q).first().isVisible({ timeout: 300 }).catch(() => false);
        if (muncul) break;
        if (page.isClosed()) break;
        if (Date.now() - t0 > 500 && (await halamanBermasalah(page))) break;
        await page.waitForTimeout(400).catch(() => {});
      }
    }
    if (muncul) break;
    // 429 Too Many Requests = dibatasi server: reload langsung malah memperparah, tunggu dulu.
    const batas = await page.evaluate(() => /\b429\b|too many requests/i.test((document.body && document.body.innerText || '').slice(0, 200))).catch(() => false);
    if (coba < MAKS - 1) {
      const jeda = batas ? 2000 * (coba + 1) : 500;
      log('   ⚠ ' + (batas ? '429 Too Many Requests (dibatasi server), tunggu ' + Math.round(jeda / 1000) + ' dtk lalu' : 'Form macet/error di sisi SATUSEHAT,') + ' muat ulang form (' + (coba + 1) + '/' + (MAKS - 1) + ')...');
      await page.waitForTimeout(jeda);
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    }
  }
  if (!muncul && !group.kirim_kosong) throw new Error('Pertanyaan form tidak muncul (form SATUSEHAT error; coba lagi nanti)');
  await page.waitForTimeout(60);

  const urut = group.fields.filter((f) => String(row[f.key] ?? '').trim() !== '');
  if (urut.length === 0) {
    if (!group.kirim_kosong) throw new Error('Tidak ada nilai untuk form ini');
    log('   (form tanpa isian; langsung Kirim)');
    await kirimForm(page);
    return;
  }

  const sudah = new Set();
  const lewati = [];
  let diisi = 0;
  for (let i = 0; i < urut.length; i++) {
    const f = urut[i];
    const nilai = String(row[f.key]).trim();
    const sisa = urut.length - i;
    // Bila semua pertanyaan yang tampil sudah terjawab, pertanyaan berikutnya tak akan muncul: jangan menunggu lama.
    const tampil = await page.locator(`${SEL_Q}:visible`).count().catch(() => 0);
    const opsional = /boleh kosong/i.test(f.label || '');   // pertanyaan bersyarat (mis. status merokok perempuan): jangan menunggu lama
    const tunggu = tampil > 0 && sudah.size >= tampil ? 500 : (opsional ? 700 : 3500);
    const r = await cariPertanyaan(page, f, nilai, sudah, sisa, tunggu, log);
    if (!r.q) {
      log(`   (lewati "${f.label.slice(0, 50)}": pertanyaan tidak tampil. Tampil: ${(r.daftar || []).map((t) => t.slice(0, 30)).join(' | ')})`);
      lewati.push(f.key);
      continue;
    }
    const q = r.q.loc || r.q;
    const judul = r.q.judul || (await judulPertanyaan(q));
    const dipilih = await jawab(page, q, f, nilai, row);
    sudah.add(r.q.id);
    diisi++;
    log(`   Q${diisi} ${judul ? '(' + judul.slice(0, 50) + ') ' : ''}= ${dipilih}${r.cara === 'urutan' ? '  [cocok menurut urutan]' : ''}`);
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

module.exports = { isiFormSurvey, kirimForm, halamanBermasalah, pulihkanHalaman };

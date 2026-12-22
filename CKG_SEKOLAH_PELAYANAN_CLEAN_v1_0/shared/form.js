'use strict';

const { norm } = require('./dom');

async function roots(formPage) {
  return typeof formPage.frames === 'function' ? formPage.frames() : [formPage];
}

// Diagnosa: rekam isi form saat pertanyaan tidak ditemukan (gambar layar + teks) ke folder debug_sekolah.
async function dumpFormGagal(formPage, label) {
  try {
    const fs = require('fs');
    const path = require('path');
    const dir = path.resolve('debug_sekolah');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const nama = String(label || 'form').replace(/[^a-z0-9]+/gi, '_').slice(0, 40);
    const teks = await formPage.locator('body').innerText({ timeout: 2000 }).catch(() => '');
    await formPage.screenshot({ path: path.join(dir, `${stamp}_${nama}.png`), fullPage: true }).catch(() => {});
    fs.writeFileSync(path.join(dir, `${stamp}_${nama}.txt`), `URL: ${formPage.url()}\n\n${teks}`, 'utf8');
    console.log(`[DIAGNOSA] URL form: ${formPage.url().slice(0, 90)}`);
    console.log('[DIAGNOSA] Isi form (awal): ' + String(teks).replace(/\s+/g, ' ').trim().slice(0, 400));
    console.log(`[DIAGNOSA] Disimpan di debug_sekolah\\${stamp}_${nama} (.png/.txt)`);
  } catch (_) {}
}

async function cariBlokPertanyaan(formPage, polaPertanyaan, label, selectorKontrol = 'input,select,[role="combobox"],[role="radio"]') {
  const maxPercobaan = 6;

  for (let percobaan = 1; percobaan <= maxPercobaan; percobaan++) {
    const daftarRoot = await roots(formPage);

    for (const root of daftarRoot) {
      const marker = `ckg-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      const hasil = await root.evaluate(({ source, flags, marker, selectorKontrol }) => {
        const rx = new RegExp(source, flags);
        const normText = el => String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        const all = Array.from(document.querySelectorAll('body *'));
        let q = null;
        let len = Infinity;
        for (const el of all) {
          const t = normText(el);
          if (!t || t.length > 1000) continue;
          if (rx.test(t) && t.length < len) {
            q = el;
            len = t.length;
          }
        }
        if (!q) return { ok: false, reason: 'question-not-found' };
        let node = q;
        for (let depth = 0; node && depth <= 12; depth++, node = node.parentElement) {
          if (node.querySelector(selectorKontrol)) {
            node.setAttribute('data-ckg-school-marker', marker);
            return { ok: true, depth, text: normText(q) };
          }
        }
        return { ok: false, reason: 'control-not-found', text: normText(q) };
      }, { source: polaPertanyaan.source, flags: polaPertanyaan.flags, marker, selectorKontrol }).catch(() => ({ ok: false }));

      if (hasil && hasil.ok) {
        return { root, blok: root.locator(`[data-ckg-school-marker="${marker}"]`).first(), info: hasil };
      }
    }

    if (percobaan < maxPercobaan) {
      await formPage.waitForTimeout(400);
    }
  }

  console.log(`❌ Pertanyaan "${label}" tidak ditemukan setelah ${maxPercobaan} percobaan.`);
  await dumpFormGagal(formPage, label);
  return null;
}

async function pilihanTercentang(blok, jawaban) {
  const checked = await blok.locator('input[type="radio"]:checked').count().catch(() => 0);
  if (checked > 0) {
    const labelChecked = await blok.locator('input[type="radio"]:checked').first().evaluate(el => {
      const id = el.id;
      const lab = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
      return (lab && (lab.innerText || lab.textContent)) || el.value || '';
    }).catch(() => '');
    if (!labelChecked || norm(labelChecked) === norm(jawaban)) return true;
  }
  return await blok.getByText(jawaban, { exact: true }).first().evaluate(el => {
    let n = el;
    for (let i = 0; i < 5 && n; i++, n = n.parentElement) {
      if (n.getAttribute && (n.getAttribute('aria-checked') === 'true' || n.getAttribute('aria-selected') === 'true')) return true;
      const radio = n.querySelector && n.querySelector('input[type="radio"]');
      if (radio && radio.checked) return true;
    }
    return false;
  }).catch(() => false);
}

async function pilihRadio(formPage, polaPertanyaan, label, jawaban) {
  const found = await cariBlokPertanyaan(formPage, polaPertanyaan, label, 'input[type="radio"],[role="radio"]');
  if (!found) return false;
  // Beberapa form SATUSEHAT menulis pilihan "Iya" (bukan "Ya"), mis. Faktor Risiko Gula Darah Anak. Coba keduanya.
  const kandidat = jawaban === 'Ya' ? ['Ya', 'Iya'] : [jawaban];
  let target = null;
  for (const k of kandidat) {
    const opsi = found.blok.getByText(k, { exact: true });
    const count = await opsi.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      if (await opsi.nth(i).isVisible({ timeout: 200 }).catch(() => false)) { target = opsi.nth(i); jawaban = k; break; }
    }
    if (target) break;
  }
  if (!target) {
    console.log(`❌ Opsi "${jawaban}" tidak ditemukan pada ${label}.`);
    return false;
  }
  await target.click({ force: true });
  await formPage.waitForTimeout(220);
  const ok = await pilihanTercentang(found.blok, jawaban);
  if (!ok) {
    console.log(`❌ ${label}: "${jawaban}" belum terverifikasi.`);
    return false;
  }
  console.log(`✓ ${label}: ${jawaban}`);
  return true;
}

async function pilihDropdown(formPage, polaPertanyaan, label, jawaban) {
  const found = await cariBlokPertanyaan(formPage, polaPertanyaan, label, 'select,[role="combobox"],input');
  if (!found) return false;
  const control = found.blok.locator('select,[role="combobox"]').first();
  if (!(await control.count().catch(() => 0))) {
    console.log(`❌ Dropdown ${label} tidak ditemukan.`);
    return false;
  }
  const tag = await control.evaluate(el => el.tagName.toLowerCase()).catch(() => '');
  if (tag === 'select') {
    const ok = await control.selectOption({ label: jawaban }).then(() => true).catch(() => false);
    if (!ok) return false;
  } else {
    await control.click({ force: true });
    await formPage.waitForTimeout(200);
    const exact = formPage.getByText(jawaban, { exact: true });
    const n = await exact.count().catch(() => 0);
    let clicked = false;
    for (let i = n - 1; i >= 0; i--) {
      if (await exact.nth(i).isVisible({ timeout: 200 }).catch(() => false)) {
        await exact.nth(i).click({ force: true });
        clicked = true;
        break;
      }
    }
    if (!clicked) return false;
  }
  await formPage.waitForTimeout(200);
  console.log(`✓ ${label}: ${jawaban}`);
  return true;
}

async function isiAngka(formPage, polaPertanyaan, label, nilai) {
  const found = await cariBlokPertanyaan(formPage, polaPertanyaan, label, 'input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]),[role="spinbutton"],[role="textbox"]');
  if (!found) return false;
  const input = found.blok.locator('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]),textarea,[role="spinbutton"],[role="textbox"]').first();
  if (!(await input.count().catch(() => 0))) return false;
  await input.fill(String(nilai));
  const terbaca = await input.inputValue().catch(() => '');
  if (String(terbaca).trim() !== String(nilai).trim()) {
    console.log(`❌ ${label} gagal diverifikasi. Target=${nilai}, terbaca=${terbaca}`);
    return false;
  }
  console.log(`✓ ${label}: ${nilai}`);
  return true;
}

// Halaman error server SATUSEHAT / form.kemkes ("Service Unavailable", 502/503/504, halaman gagal dimuat).
async function halamanRusak(p) {
  try {
    if (!p || p.isClosed()) return false;
    if (/^chrome-error:/i.test(p.url())) return true;
    return await p.evaluate(() => {
      const t = String((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim();
      return t.length < 300 && /service unavailable|bad gateway|gateway time-?out|temporarily unavailable|too many requests|\b50[234]\b|this site can.t be reached|err_[a-z_]+/i.test(t);
    });
  } catch (_) { return false; }
}

// Bila halaman rusak -> segera muat ulang (maks 'maks' kali, jeda bertambah). true = halaman sudah normal.
async function pulihkanHalamanRusak(p, nama, maks = 4) {
  for (let i = 1; i <= maks; i++) {
    if (!(await halamanRusak(p))) return true;
    console.log(`↻ Halaman ${nama} error (Service Unavailable/gagal muat), muat ulang ${i}/${maks}...`);
    await p.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(800 * i).catch(() => {});
  }
  return !(await halamanRusak(p));
}

// URL form sudah benar belum berarti pertanyaannya sudah tampil (SATUSEHAT kadang lambat merender).
// Tunggu sampai ada kontrol isian/tombol Kirim; kosong >10 dtk -> muat ulang sekali; maks ~25 dtk.
async function tungguIsiForm(formPage, nama) {
  const siap = () => formPage.evaluate(() => {
    const t = String((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim();
    return t.length > 30 && !!document.querySelector('input,select,textarea,[role="radio"],[role="combobox"],button');
  }).catch(() => false);
  const mulai = Date.now();
  let reloadKosong = 0;
  let terakhirReload = mulai;
  while (Date.now() - mulai < 40000) {
    if (formPage.isClosed()) return false;
    if (globalThis.__pbSesiHabis) return false;
    if (await siap()) return true;
    if (await halamanRusak(formPage)) {
      await pulihkanHalamanRusak(formPage, nama);
      terakhirReload = Date.now();
      continue;
    }
    // Halaman kosong/berputar > 6 dtk -> segera muat ulang (maks 3x)
    if (reloadKosong < 3 && Date.now() - terakhirReload > 6000) {
      reloadKosong++;
      terakhirReload = Date.now();
      console.log(`↻ Form ${nama} masih kosong, muat ulang ${reloadKosong}/3...`);
      await formPage.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
    }
    await formPage.waitForTimeout(150).catch(() => {});
  }
  return false;
}

async function bukaFormDariRow(page, row, namaLayanan) {
  if (globalThis.__pbSesiHabis) { console.log(`⚠ Sesi habis (semua jalur berhenti): ${namaLayanan} tidak dibuka.`); return null; }
  const tombol = row.getByText(/^Input Data$/i, { exact: true }).first();
  if (!(await tombol.isVisible({ timeout: 1500 }).catch(() => false))) {
    console.log(`❌ Input Data ${namaLayanan} tidak ditemukan.`);
    return null;
  }

  const context = page.context();
  // Tunggu salah satu: popup baru ATAU halaman yang sama pindah ke form.
  // (Dulu selalu menunggu 1,5 detik penuh walau form sudah terbuka.)
  const popupPromise = context.waitForEvent('page', { timeout: 6000 }).then(p => ({ popup: p })).catch(() => null);
  const navPromise = page.waitForURL(/form\.kemkes\.go\.id\/v2\/skrining-form/i, { timeout: 6000, waitUntil: 'commit' }).then(() => ({ popup: null })).catch(() => null);
  await tombol.click({ force: true });
  const menang = await Promise.race([
    popupPromise.then(r => r || new Promise(() => {})),
    navPromise.then(r => r || new Promise(() => {})),
    new Promise(res => setTimeout(() => res({ popup: null }), 6500))
  ]);
  const formPage = (menang && menang.popup) || page;
  await formPage.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
  await formPage.waitForTimeout(150);
  await pulihkanHalamanRusak(formPage, namaLayanan);

  const ok = /form\.kemkes\.go\.id\/v2\/skrining-form|detail-pemeriksaan/i.test(formPage.url()) ||
    await formPage.getByRole('button', { name: /^Kirim$/i }).first().isVisible({ timeout: 5000 }).catch(() => false);
  if (!ok) {
    console.log(`❌ Form ${namaLayanan} belum siap. URL=${formPage.url()}`);
    return null;
  }
  if (/form\.kemkes\.go\.id/i.test(formPage.url())) await tungguIsiForm(formPage, namaLayanan);
  console.log(`✓ Form ${namaLayanan} siap.`);
  return formPage;
}

// PENTING: URL halaman FORM sendiri memuat "detail-pemeriksaan" di parameter redirectUrl, jadi pengecekan lama
// (/detail-pemeriksaan/) selalu lolos walau Kirim belum berhasil. "Kembali" = sudah bukan di form.kemkes.go.id.
const sudahKembaliKeDetail = (u) => {
  const s = typeof u === 'string' ? u : String((u && u.href) || '');
  return !/form\.kemkes\.go\.id/i.test(s) && /detail-pemeriksaan/i.test(s);
};

async function kirimDanVerifikasi(formPage, namaLayanan) {
  const btn = formPage.getByRole('button', { name: /^Kirim$/i }).first();
  for (let kali = 1; kali <= 3; kali++) {
    if (formPage.isClosed()) return true;
    if (globalThis.__pbSesiHabis) { console.log(`⚠ Sesi habis (semua jalur berhenti): Kirim ${namaLayanan} dibatalkan.`); return false; }
    // Percobaan pertama: SATUSEHAT kadang lambat menampilkan tombol Kirim (terutama saat 4 jalur jalan bersamaan).
    // Tunggu sampai 20 dtk, sambil menggulir ke bawah (tombol bisa belum dirender); percobaan berikutnya cukup 2,5 dtk.
    const batasTunggu = kali === 1 ? 20000 : 2500;
    const mulaiTunggu = Date.now();
    let terlihat = await btn.isVisible({ timeout: 800 }).catch(() => false);
    while (!terlihat && Date.now() - mulaiTunggu < batasTunggu) {
      if (formPage.isClosed()) return true;
      if (/\/auth\/login/i.test(formPage.url()) || globalThis.__pbSesiHabis) break;
      if (await halamanRusak(formPage)) {
        await pulihkanHalamanRusak(formPage, namaLayanan);
        await tungguIsiForm(formPage, namaLayanan);
        terlihat = await btn.isVisible({ timeout: 800 }).catch(() => false);
        continue;
      }
      await formPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
      await formPage.waitForTimeout(500).catch(() => {});
      terlihat = await btn.isVisible({ timeout: 300 }).catch(() => false);
    }
    if (!terlihat) {
      if (kali > 1 && sudahKembaliKeDetail(formPage.url())) return true;
      if (/\/auth\/login/i.test(formPage.url())) console.log(`⚠ Sesi habis saat mengisi ${namaLayanan} (halaman login).`);
      console.log(`❌ Tombol Kirim ${namaLayanan} tidak ditemukan.`);
      return false;
    }
    await btn.click({ force: true }).catch(() => {});
    console.log(kali === 1 ? `✓ Tombol Kirim ${namaLayanan} diklik.` : `↷ Form ${namaLayanan} belum tertutup, menekan Kirim lagi (${kali}/3)...`);

    await formPage.waitForTimeout(250).catch(() => {});
    const validasi = await formPage.getByText(/response required|wajib diisi|harus diisi/i).count().catch(() => 0);
    if (validasi > 0) {
      console.log(`❌ Submit ${namaLayanan} gagal: masih ada pertanyaan wajib.`);
      return false;
    }

    const kembali = await formPage.waitForURL(sudahKembaliKeDetail, { timeout: 7000 }).then(() => true).catch(() => formPage.isClosed());
    if (kembali) {
      await formPage.waitForTimeout(250).catch(() => {});
      // Setelah kembali ke halaman detail, bila yang tampil "Service Unavailable" -> muat ulang.
      if (!formPage.isClosed()) await pulihkanHalamanRusak(formPage, 'detail pemeriksaan');
      return true;
    }
  }
  console.log(`❌ Setelah Kirim ${namaLayanan} belum kembali ke detail pemeriksaan (form masih terbuka).`);
  return false;
}

module.exports = {
  cariBlokPertanyaan,
  pilihRadio,
  pilihDropdown,
  isiAngka,
  bukaFormDariRow,
  tungguIsiForm,
  halamanRusak,
  pulihkanHalamanRusak,
  kirimDanVerifikasi
};

// Halaman detail pemeriksaan: baca penghitung, buka form berdasarkan JUDUL, mulai pemeriksaan (popup tanggal).
// Bot ini TIDAK PERNAH menekan "Selesaikan Layanan".
const fs = require('fs');
const path = require('path');

// Kata kunci judul baris di SATUSEHAT -> grup PUSAKA (urutan baris berubah, jadi cocokkan teks, bukan indeks)
const JUDUL = {
  m_demografi: { inc: 'demografi', exc: '' },
  m_imunisasi: { inc: 'imunisasi', exc: '' },
  m_gula: { inc: 'faktor risiko.*gula darah|gula darah.*faktor risiko', exc: '' },
  m_mchat: { inc: 'm-chat|mchat|m chat', exc: '' },
  n_tumbuh: { inc: 'skrining pertumbuhan|pertumbuhan', exc: '' },
  n_kpsp: { inc: 'kpsp|pra skrining perkembangan', exc: '' },
  n_penapisan: { inc: 'penapisan', exc: '' },
  n_kmpe: { inc: 'kmpe|mental emosional', exc: 'penapisan' },
  n_gpph: { inc: 'gpph|pemusatan perhatian', exc: 'penapisan' },
  n_telinga_mata: { inc: 'telinga', exc: '' },
  n_gula: { inc: 'gula darah', exc: 'faktor risiko' },
  n_gigi: { inc: 'gigi', exc: '' },
  n_tb_risiko: { inc: 'x-ray|faktor risiko.*(tb|tuberkulosis)', exc: '' },
  n_tb_anak: { inc: 'tuberkulosis|tb anak', exc: 'faktor risiko|x-ray' },
  n_kusta: { inc: 'kusta', exc: '' },
  n_frambusia: { inc: 'frambusia', exc: '' },
  n_skabies: { inc: 'skabies', exc: '' }
};

async function simpanDebug(page, nama) {
  try {
    const dir = path.resolve('debug_balita');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await page.screenshot({ path: path.join(dir, `${stamp}_${nama}.png`), fullPage: true }).catch(() => {});
    const teks = await page.locator('body').innerText().catch(() => '');
    fs.writeFileSync(path.join(dir, `${stamp}_${nama}.txt`), `URL: ${page.url()}\n\n${teks}`, 'utf8');
  } catch (_) {}
}

async function bacaHitungan(page) {
  const teks = await page.locator('body').innerText().catch(() => '');
  const hasil = [];
  const re = /(.{0,24})\(\s*(\d+)\s*\/\s*(\d+)\s*\)/g;
  let m;
  while ((m = re.exec(teks))) {
    // "Kirim Rapor (0/3)" bukan penghitung pemeriksaan
    if (/rapor\s*$/i.test(m[1])) continue;
    hasil.push({ selesai: Number(m[2]), total: Number(m[3]) });
  }
  // Tampilan baru: bagian Mandiri bisa tanpa penghitung ("Tidak Ada Pemeriksaan"), jadi pisahkan per bagian.
  const idx = teks.search(/Pelayanan oleh Nakes/i);
  if (idx > 0) {
    const ambil = (t) => {
      const r = /(.{0,24})\(\s*(\d+)\s*\/\s*(\d+)\s*\)/g; let x;
      while ((x = r.exec(t))) { if (/rapor\s*$/i.test(x[1])) continue; return { selesai: Number(x[2]), total: Number(x[3]) }; }
      return null;
    };
    return { mandiri: ambil(teks.slice(0, idx)), nakes: ambil(teks.slice(idx)), semua: hasil };
  }
  // urutan di halaman: Mandiri "Jumlah Pemeriksaan (x/3)" dulu, Nakes "(x/13)" kedua
  return { mandiri: hasil[0] || null, nakes: hasil[1] || null, semua: hasil };
}

// Menunggu baris layanan benar-benar tampil (setelah kembali dari form, daftar baris bisa terlambat dirender)
async function tungguBarisSiap(page, timeoutMs = 30000) {
  const mulai = Date.now();
  while (Date.now() - mulai < timeoutMs) {
    if (!page.isClosed() && /sehatindonesiaku\.kemkes\.go\.id/i.test(page.url())) {
      // satu kali evaluate (bukan count() + innerText() terpisah)
      const siap = await page.evaluate(() => {
        const rapi = (s) => String(s || '').replace(/\s+/g, ' ').trim();
        if (!document.body || !/Jumlah\s+Pemeriksaan|Pelayanan oleh Nakes/i.test(document.body.innerText)) return false;   // tampilan baru SATUSEHAT (v1.1.0)
        return [...document.querySelectorAll('button, a, [role="button"], div, span, p')]
          .some((el) => rapi(el.textContent) === 'Input Data');
      }).catch(() => false);
      if (siap) return true;
    }
    await page.waitForTimeout(100);
  }
  return false;
}

async function adaTombolInputData(page) {
  return (await page.getByText('Input Data', { exact: true }).count().catch(() => 0)) > 0;
}

// Klik "Input Data" pada baris yang judulnya cocok. Mengembalikan {ok, alasan}
async function klikInputData(page, groupId) {
  const aturan = JUDUL[groupId];
  if (!aturan) return { ok: false, alasan: 'Grup tidak dikenal: ' + groupId };
  return page.evaluate(({ inc, exc, lewatiSelesai }) => {
    const rapi = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const reInc = new RegExp(inc);
    const reExc = exc ? new RegExp(exc) : null;
    const kandidat = [...document.querySelectorAll('button, a, [role="button"], div, span, p')]
      .filter((el) => rapi(el.textContent) === 'input data' && [...el.children].every((c) => rapi(c.textContent) !== 'input data'));
    const hitungInput = (el) => (rapi(el.innerText).match(/input data/g) || []).length;
    const baris = [];
    for (const el of kandidat) {
      let row = el;
      while (row.parentElement && hitungInput(row.parentElement) === 1) row = row.parentElement;
      baris.push({ el, row });
    }
    if (!baris.length) return { ok: false, alasan: 'Tidak ada tombol "Input Data" di halaman' };
    const cocok = baris.filter(({ row }) => {
      const t = rapi(row.innerText);
      return reInc.test(t) && !(reExc && reExc.test(t));
    });
    if (cocok.length === 0) return { ok: false, alasan: 'Baris dengan judul itu tidak punya tombol Input Data (mungkin sudah terisi)' };
    if (cocok.length > 1) {
      // pilih baris dengan teks terpendek (paling spesifik)
      cocok.sort((a, b) => a.row.innerText.length - b.row.innerText.length);
    }
    if (lewatiSelesai) {   // kolom Status: "Selesai Pemeriksaan" = sudah terisi (jangan diisi ulang saat mengulang)
      const tb = rapi(cocok[0].row.innerText);
      if (tb.length <= 400 && /selesai/.test(tb) && !/belum/.test(tb)) return { ok: false, alasan: 'Status menu sudah "Selesai Pemeriksaan" (sudah terisi)' };
    }
    const target = cocok[0].el.closest('button, a, [role="button"]') || cocok[0].el;
    const kelas = String(target.className || '') + ' ' + String(cocok[0].el.className || '');
    if (target.disabled || target.getAttribute('aria-disabled') === 'true' || /disabled/i.test(kelas)) {
      return { ok: false, terkunci: true, alasan: 'Tombol Input Data terkunci (form Nakes baru terbuka bila seluruh Pemeriksaan Mandiri lengkap)' };
    }
    target.scrollIntoView({ block: 'center' });
    target.click();
    return { ok: true, baris: rapi(cocok[0].row.innerText).slice(0, 80) };
  }, { ...aturan, lewatiSelesai: process.env.PUSAKA_BALITA_ULANG !== '1' });
}


// Status baris layanan berdasarkan judul: 'tidak-ada' | 'selesai' | 'tombol' | 'menunggu' (baris ada, belum ada tombol Input Data).
async function statusBaris(page, groupId) {
  const aturan = JUDUL[groupId];
  if (!aturan) return 'tidak-ada';
  return page.evaluate(({ inc, exc }) => {
    const rapi = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const reInc = new RegExp(inc);
    const reExc = exc ? new RegExp(exc) : null;
    let terbaik = null;
    for (const el of document.querySelectorAll('tr, li, [role="row"], div')) {
      const t = rapi(el.innerText);
      if (!t || t.length > 300 || !reInc.test(t) || (reExc && reExc.test(t))) continue;
      if (!/input data|selesai|belum/.test(t)) continue;   // harus sudah memuat kolom status/tombol (bukan sekadar judul)
      if (!terbaik || t.length < terbaik.t.length) terbaik = { el, t };
    }
    if (!terbaik) return 'tidak-ada';
    if (/input data/.test(terbaik.t)) return 'tombol';
    if (/selesai/.test(terbaik.t) && !/belum/.test(terbaik.t)) return 'selesai';
    return 'menunggu';
  }, aturan).catch(() => 'tidak-ada');
}

// Setelah "Mulai Pemeriksaan", baris muncul bertahap: tombol Input Data bisa terlambat dirender.
// Tunggu (maks ~5 dtk) hanya bila barisnya ADA tetapi belum bertombol dan belum "Selesai".
async function tungguTombolBaris(page, groupId, maksMs = 5000) {
  const mulai = Date.now();
  while (Date.now() - mulai < maksMs) {
    const st = await statusBaris(page, groupId);
    if (st !== 'menunggu') return st;
    await page.waitForTimeout(250).catch(() => {});
  }
  return 'menunggu';
}

async function bukaForm(page, groupId, log) {
  const context = page.context();
  await tungguTombolBaris(page, groupId);
  const popupP = context.waitForEvent('page', { timeout: 8000 }).catch(() => null);
  const hasil = await klikInputData(page, groupId);
  if (!hasil.ok) return { ok: false, alasan: hasil.alasan, terkunci: !!hasil.terkunci };
  log(`   baris: ${hasil.baris}`);

  const urlForm = /form\.kemkes\.go\.id/i;
  const navP = page.waitForURL(urlForm, { timeout: 8000 }).then(() => page).catch(() => null);
  let formPage = await Promise.race([popupP, navP]);
  if (!formPage) formPage = (await navP) || (await popupP);
  if (!formPage) {
    // cek: mungkin form terbuka di tab lain
    formPage = context.pages().find((p) => p !== page && !p.isClosed() && urlForm.test(p.url())) || null;
  }
  if (!formPage) return { ok: false, alasan: 'Form tidak terbuka setelah klik Input Data' };
  await formPage.waitForLoadState('domcontentloaded').catch(() => {});
  return { ok: true, formPage };
}

async function tungguKembaliKeDetail(page, timeoutMs = 25000) {
  return tungguBarisSiap(page, timeoutMs);
}

// ----- Mulai Pemeriksaan + popup "Konfirmasi Tanggal Pemeriksaan"
async function adaTombolMulai(page) {
  return page.getByRole('button', { name: /^Mulai Pemeriksaan$/i }).first().isVisible({ timeout: 300 }).catch(() => false);
}

async function sudahAktif(page) {
  // Selama tombol "Mulai Pemeriksaan" masih tampil, pemeriksaan BELUM dimulai
  // (tombol Input Data Mandiri sudah tampil lebih dulu, jadi tidak bisa dijadikan tanda).
  if (await adaTombolMulai(page)) return false;
  const teks = await page.locator('body').innerText().catch(() => '');
  return /Jumlah\s+Pemeriksaan|Pelayanan oleh Nakes/i.test(teks) && /Input Data/i.test(teks);
}

async function mulaiPemeriksaanBalita(page, patient, log = console.log) {
  await page.waitForTimeout(150);
  if (await sudahAktif(page)) return { status: 'FORM_SUDAH_AKTIF' };

  const tombol = page.getByRole('button', { name: /^Mulai Pemeriksaan$/i }).first();
  // Halaman bisa belum selesai dirender: tunggu sampai ~20 dtk hingga tombol Mulai ATAU form aktif tampil.
  let tampil = false;
  for (let w = 0; w < 80 && !tampil; w++) {
    if (await tombol.isVisible({ timeout: 100 }).catch(() => false)) { tampil = true; break; }
    if (await sudahAktif(page)) return { status: 'FORM_SUDAH_AKTIF' };
    await page.waitForTimeout(250).catch(() => {});
  }
  if (!tampil) {
    await simpanDebug(page, 'tombol_mulai_tidak_ada');
    return { status: 'ERROR_TOMBOL_MULAI_TIDAK_ADA' };
  }
  await tombol.click({ timeout: 4000 }).catch(() => tombol.evaluate((el) => el.click()));
  log('   Mulai Pemeriksaan diklik, menunggu popup tanggal...');

  const judul = page.getByText(/Konfirmasi Tanggal Pemeriksaan/i).first();
  if (!(await judul.isVisible({ timeout: 8000 }).catch(() => false))) {
    // mungkin langsung aktif tanpa popup
    await page.waitForTimeout(1500);
    if (await sudahAktif(page)) return { status: 'MULAI_PEMERIKSAAN' };
    await simpanDebug(page, 'popup_tanggal_tidak_muncul');
    return { status: 'ERROR_POPUP_TANGGAL' };
  }

  // Pilih tanggal sesuai antrean bila sel hari tersedia (tanggal masa depan nonaktif). Bila gagal, pakai bawaan popup.
  try {
    const m = String(patient.tanggalPemeriksaanDmy || '').match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) {
      const hari = String(Number(m[1]));
      const sel = page
        .locator('[role="dialog"], .modal, [class*="popup" i], [class*="modal" i]')
        .locator('button, td, div, span')
        .filter({ hasText: new RegExp(`^${hari}$`) })
        .filter({ hasNot: page.locator('[disabled]') });
      const n = await sel.count();
      for (let i = 0; i < n; i++) {
        const el = sel.nth(i);
        const nonaktif = await el.evaluate((e) => {
          const c = (e.className || '') + ' ' + (e.parentElement ? e.parentElement.className || '' : '');
          return e.disabled || e.getAttribute('aria-disabled') === 'true' || /disabled|outside|muted/i.test(c);
        }).catch(() => true);
        if (!nonaktif && (await el.isVisible().catch(() => false))) {
          await el.click({ timeout: 2000 }).catch(() => {});
          log(`   Tanggal ${hari} dipilih di kalender.`);
          break;
        }
      }
    }
  } catch (_) {}

  if (process.env.PUSAKA_DEBUG === '1') await simpanDebug(page, 'popup_tanggal');   // tangkapan layar popup (hanya bila PUSAKA_DEBUG=1)
  const simpan = page.getByRole('button', { name: /^Simpan$/i }).first();
  if (!(await simpan.isEnabled({ timeout: 4000 }).catch(() => false))) {
    return { status: 'ERROR_SIMPAN_TANGGAL_NONAKTIF' };
  }
  await simpan.click({ timeout: 4000 }).catch(() => simpan.evaluate((el) => el.click()));

  for (let i = 0; i < 80; i++) {
    await page.waitForTimeout(100);
    if (await sudahAktif(page)) return { status: 'MULAI_PEMERIKSAAN' };
  }
  await simpanDebug(page, 'setelah_simpan_tanggal');
  return { status: 'MULAI_TAPI_BELUM_TERVERIFIKASI' };
}

module.exports = {
  JUDUL,
  bacaHitungan,
  tungguBarisSiap,
  adaTombolInputData,
  bukaForm,
  klikInputData,
  tungguKembaliKeDetail,
  mulaiPemeriksaanBalita,
  adaTombolMulai,
  sudahAktif,
  simpanDebug
};

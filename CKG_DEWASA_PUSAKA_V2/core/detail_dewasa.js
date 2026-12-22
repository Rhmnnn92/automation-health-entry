// Halaman detail pemeriksaan Dewasa: baca penghitung, buka form berdasarkan JUDUL (dan bagian Mandiri/Nakes),
// Mulai Pemeriksaan + popup "Konfirmasi Tanggal Pemeriksaan" (tanggal aktif PERTAMA bulan tampil).
// Bot ini TIDAK PERNAH menekan "Selesaikan Layanan".
const fs = require('fs');
const path = require('path');

// Kata kunci judul baris di SATUSEHAT (regex huruf kecil) -> grup PUSAKA. Urutan baris bisa berubah: cocokkan teks.
const JUDUL = {
  // Mandiri
  m_demografi: { inc: 'demografi', exc: '' },
  m_aktivitas: { inc: 'aktivitas fisik', exc: '' },
  m_merokok: { inc: 'perilaku merokok|merokok', exc: '' },
  m_paru: { inc: 'penapisan.*kanker paru|risiko kanker paru', exc: 'skrining' },
  m_tb: { inc: 'faktor risiko tb|tb - mandiri', exc: 'x-ray|skrining' },
  m_usus: { inc: 'faktor risiko kanker usus', exc: 'lanjutan' },
  m_leher: { inc: 'leher rahim', exc: '' },
  m_jiwa: { inc: 'kesehatan jiwa', exc: '' },
  m_hati: { inc: 'faktor risiko hati', exc: '' },
  // Nakes
  n_gizi: { inc: 'gizi', exc: 'malnutrisi|mna' },
  n_td: { inc: 'tekanan darah', exc: '' },
  n_gula: { inc: 'gula darah', exc: '' },
  n_g1: { inc: 'skilas.*kognitif', exc: 'tindak lanjut' },
  n_g2: { inc: 'skilas.*mobilisasi', exc: '' },
  n_g3: { inc: 'skilas.*malnutrisi', exc: '' },
  n_g4: { inc: 'skilas.*depresi', exc: '' },
  n_g5: { inc: 'barthel|gangguan fungsional', exc: '' },
  n_g6a: { inc: 'mini.?cog|clock', exc: '' },
  n_g6b: { inc: 'ad-?8', exc: '' },
  n_g7: { inc: 'sppb', exc: '' },
  n_g8: { inc: 'mna', exc: '' },
  n_g9: { inc: 'depresi', exc: 'skilas' },
  m_tetanus: { inc: 'tetanus|status t', exc: '' },
  n_catin: { inc: 'calon pengantin', exc: '' },
  n_hiv: { inc: '\\bhiv\\b', exc: '' },
  n_sifilis: { inc: 'sifilis', exc: '' },
  n_tbx: { inc: 'x-ray', exc: '' },
  n_tb: { inc: 'pemeriksaan tuberkulosis', exc: 'x-ray|faktor risiko|gizi' },
  n_kusta: { inc: 'kusta', exc: '' },
  n_frambusia: { inc: 'frambusia', exc: '' },
  n_skabies: { inc: 'skabies', exc: '' },
  n_telinga_mata: { inc: 'telinga', exc: '' },
  n_gigi1: { inc: 'karies|gigi hilang', exc: '' },
  n_gigi2: { inc: 'periodontal', exc: '' },
  n_ppok: { inc: 'ppok|puma', exc: '' },
  n_co: { inc: 'kadar co', exc: '' },
  n_hepatitis: { inc: 'hepatitis', exc: '' },
  n_fibrosis: { inc: 'fibrosis|sirosis', exc: '' },
  n_ginjal_p: { inc: 'fungsi ginjal', exc: '' },
  n_ginjal_k: { inc: 'kerusakan ginjal', exc: '' },
  n_lipid: { inc: 'lipid', exc: '' },
  n_jantung: { inc: 'jantung|ekg', exc: '' },
  n_payudara: { inc: 'payudara', exc: '' },
  n_iva: { inc: '\\biva\\b|inspekulo', exc: '' },
  n_hpv: { inc: 'hpv', exc: '' },
  n_paru: { inc: 'skrining kanker paru', exc: 'penapisan' },
  n_usus: { inc: 'lanjutan kanker usus', exc: 'faktor risiko' }
};

async function simpanDebug(page, nama) {
  try {
    const dir = path.resolve('debug_dewasa');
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
    if (/rapor\s*$/i.test(m[1])) continue;
    hasil.push({ selesai: Number(m[2]), total: Number(m[3]) });
  }
  // urutan di halaman: Mandiri "Jumlah Pemeriksaan (x/9)" dulu, Nakes "(x/34)" kedua (bila sudah tampil)
  return { mandiri: hasil[0] || null, nakes: hasil[1] || null, semua: hasil };
}

async function tungguBarisSiap(page, timeoutMs = 30000) {
  const mulai = Date.now();
  while (Date.now() - mulai < timeoutMs) {
    if (!page.isClosed() && /sehatindonesiaku\.kemkes\.go\.id/i.test(page.url())) {
      const siap = await page.evaluate(() => {
        const rapi = (s) => String(s || '').replace(/\s+/g, ' ').trim();
        if (!document.body || !/Jumlah\s+Pemeriksaan/i.test(document.body.innerText)) return false;
        return [...document.querySelectorAll('button, a, [role="button"], div, span, p')]
          .some((el) => rapi(el.textContent) === 'Input Data');
      }).catch(() => false);
      if (siap) return true;
    }
    await page.waitForTimeout(100);
  }
  return false;
}

// Daftar judul baris menu per bagian (untuk log/diagnosa): [{bagian, judul, aksi}]
async function daftarMenu(page) {
  return page.evaluate(() => {
    const rapi = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const low = (s) => rapi(s).toLowerCase();
    const hdr = [...document.querySelectorAll('body *')].filter((el) => /^jumlah pemeriksaan/i.test(rapi(el.textContent)) && [...el.children].every((c) => !/^jumlah pemeriksaan/i.test(rapi(c.textContent))) && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0);
    const ys = hdr.map((h) => h.getBoundingClientRect().top + window.scrollY).sort((a, b) => a - b);
    const btn = [...document.querySelectorAll('button, a, [role="button"], div, span, p')]
      .filter((el) => low(el.textContent) === 'input data' && [...el.children].every((c) => low(c.textContent) !== 'input data'));
    const hitung = (el) => (low(el.innerText).match(/input data/g) || []).length;
    const out = [];
    for (const el of btn) {
      let row = el;
      while (row.parentElement && hitung(row.parentElement) === 1 && !/jumlah pemeriksaan/.test(low(row.parentElement.innerText)) && rapi(row.parentElement.innerText).length <= 260) row = row.parentElement;
      const y = el.getBoundingClientRect().top + window.scrollY;
      const bagian = ys.length >= 2 && y > ys[1] ? 'Nakes' : 'Mandiri';
      out.push({ bagian, judul: rapi(row.innerText).replace(/input data/i, '').trim().slice(0, 90) });
    }
    return out;
  }).catch(() => []);
}

// Klik "Input Data" pada baris yang judulnya cocok DI BAGIAN yang benar. {ok, alasan, terkunci, tidakAda}
async function klikInputData(page, groupId, kind) {
  const aturan = JUDUL[groupId];
  if (!aturan) return { ok: false, alasan: 'Grup tidak dikenal: ' + groupId };
  return page.evaluate(({ inc, exc, kind, lewatiSelesai }) => {
    const rapi = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const reInc = new RegExp(inc);
    const reExc = exc ? new RegExp(exc) : null;
    const hdr = [...document.querySelectorAll('body *')].filter((el) => /^jumlah pemeriksaan/i.test(rapi(el.textContent)) && [...el.children].every((c) => !/^jumlah pemeriksaan/i.test(rapi(c.textContent))) && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0);
    const ys = hdr.map((h) => h.getBoundingClientRect().top + window.scrollY).sort((a, b) => a - b);
    const kandidat = [...document.querySelectorAll('button, a, [role="button"], div, span, p')]
      .filter((el) => rapi(el.textContent) === 'input data' && [...el.children].every((c) => rapi(c.textContent) !== 'input data'));
    const hitungInput = (el) => (rapi(el.innerText).match(/input data/g) || []).length;
    let baris = [];
    for (const el of kandidat) {
      let row = el;
      while (row.parentElement && hitungInput(row.parentElement) === 1 && !/jumlah pemeriksaan/.test(rapi(row.parentElement.innerText)) && rapi(row.parentElement.innerText).length <= 260) row = row.parentElement;
      const y = el.getBoundingClientRect().top + window.scrollY;
      const bagian = ys.length >= 2 && y > ys[1] ? 'Nakes' : 'Mandiri';
      baris.push({ el, row, bagian });
    }
    if (!baris.length) return { ok: false, tidakAda: true, alasan: 'Tidak ada tombol "Input Data" di halaman' };
    if (ys.length >= 2) baris = baris.filter((b) => b.bagian === kind);
    const cocok = baris.filter(({ row }) => {
      const t = rapi(row.innerText).replace(/input data/g, '');
      return reInc.test(t) && !(reExc && reExc.test(t));
    });
    if (cocok.length === 0) return { ok: false, tidakAda: true, alasan: 'Menu tidak ada / sudah terisi (tidak ada tombol Input Data untuk judul itu)' };
    if (cocok.length > 1) cocok.sort((a, b) => a.row.innerText.length - b.row.innerText.length);
    if (lewatiSelesai) {   // kolom Status: "Selesai Pemeriksaan" = sudah terisi; "Belum Pemeriksaan" = belum
      const tb = rapi(cocok[0].row.innerText);
      if (/selesai/.test(tb) && !/belum/.test(tb)) return { ok: false, sudahSelesai: true, alasan: 'Status menu sudah "Selesai Pemeriksaan"' };
    }
    const target = cocok[0].el.closest('button, a, [role="button"]') || cocok[0].el;
    const kelas = String(target.className || '') + ' ' + String(cocok[0].el.className || '');
    if (target.disabled || target.getAttribute('aria-disabled') === 'true' || /disabled/i.test(kelas)) {
      return { ok: false, terkunci: true, alasan: 'Tombol Input Data nonaktif (syarat/terkunci)' };
    }
    target.scrollIntoView({ block: 'center' });
    target.click();
    return { ok: true, baris: rapi(cocok[0].row.innerText).slice(0, 80) };
  }, { ...aturan, kind, lewatiSelesai: process.env.PUSAKA_DEWASA_ULANG !== '1' });
}

async function bukaForm(page, groupId, kind, log) {
  const context = page.context();
  const sebelum = new Set(context.pages());
  const hasil = await klikInputData(page, groupId, kind);
  if (!hasil.ok) return { ok: false, alasan: hasil.alasan, terkunci: !!hasil.terkunci, tidakAda: !!hasil.tidakAda, sudahSelesai: !!hasil.sudahSelesai };
  log(`   baris: ${hasil.baris}`);

  // Form bisa terbuka di tab baru ATAU di tab yang sama. Server SATUSEHAT kadang lambat (>8 dtk): jangan menyerah
  // lebih awal (itu memicu klik ulang -> tab form dobel -> "halaman macet"). Pantau sampai 30 dtk, lanjut begitu siap.
  const urlForm = /form\.kemkes\.go\.id/i;
  const batas = Date.now() + 30000;
  let formPage = null;
  while (Date.now() < batas && !formPage) {
    if (urlForm.test(page.url())) { formPage = page; break; }
    formPage = context.pages().find((p) => p !== page && !p.isClosed() && !sebelum.has(p) && urlForm.test(p.url()))
      || context.pages().find((p) => p !== page && !p.isClosed() && urlForm.test(p.url()))
      || null;
    if (!formPage) await new Promise((r) => setTimeout(r, 100));
  }
  if (!formPage) return { ok: false, alasan: 'Form tidak terbuka setelah klik Input Data' };
  await formPage.waitForLoadState('domcontentloaded').catch(() => {});
  return { ok: true, formPage };
}

async function tungguKembaliKeDetail(page, timeoutMs = 25000) {
  return tungguBarisSiap(page, timeoutMs);
}

// ----- Mulai Pemeriksaan + popup tanggal
async function adaTombolMulai(page) {
  return page.getByRole('button', { name: /^Mulai Pemeriksaan$/i }).first().isVisible({ timeout: 300 }).catch(() => false);
}

async function tombolMulaiAktif(page) {
  const t = page.getByRole('button', { name: /^Mulai Pemeriksaan$/i }).first();
  return t.isEnabled({ timeout: 500 }).catch(() => false);
}

// Pilih tanggal di kalender popup. mode: awal | pusaka | hariini. Mengembalikan teks log.
async function pilihTanggal(page, mode, tanggalPusakaDmy) {
  if (mode === 'hariini') return 'tanggal bawaan (hari ini)';
  const m = String(tanggalPusakaDmy || '').match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  const hariPusaka = mode === 'pusaka' && m ? Number(m[1]) : null;
  const info = await page.evaluate((hariPusaka) => {
    document.querySelectorAll('[data-bot-hari]').forEach((e) => e.removeAttribute('data-bot-hari'));
    const rapi = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const dlg = [...document.querySelectorAll('[role="dialog"], .modal, [class*="modal" i], [class*="popup" i]')]
      .filter((e) => /Konfirmasi Tanggal Pemeriksaan/i.test(e.innerText || '')).pop()
      || (() => {
        const jd = [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && /Konfirmasi Tanggal Pemeriksaan/i.test(e.textContent || '')).pop();
        let n = jd;
        while (n && n.parentElement && !([...n.querySelectorAll('button')].some((b) => /^Simpan$/i.test((b.textContent || '').trim())))) n = n.parentElement;
        return n && n !== document.body ? n : null;
      })();
    if (!dlg) return { ok: false, alasan: 'dialog tanggal tidak ditemukan' };
    const sel = [...dlg.querySelectorAll('button, td, div, span')]
      .filter((e) => /^\d{1,2}$/.test(rapi(e.textContent)) && e.children.length === 0 && e.getBoundingClientRect().width > 0);
    const abuAbu = (e) => {
      const c = getComputedStyle(e).color.match(/\d+/g) || [];
      const [r, g, b] = c.map(Number);
      return r > 120 && r < 215 && Math.max(r, g, b) - Math.min(r, g, b) < 22;
    };
    const cell = sel.map((e, i) => {
      const tombol = e.closest('button') || e;
      const kelas = String(e.className || '') + ' ' + String(tombol.className || '') + ' ' + String((tombol.parentElement || {}).className || '');
      const nonaktif = tombol.disabled || tombol.getAttribute('aria-disabled') === 'true' || e.getAttribute('aria-disabled') === 'true' || /disabled|outside|muted|other-month/i.test(kelas) || abuAbu(e);
      const hari = Number(rapi(e.textContent));
      const luarBulan = (i < 7 && hari >= 20) || (i >= 28 && hari <= 14);
      return { e, hari, aktif: !nonaktif && !luarBulan };
    });
    const aktif = cell.filter((c) => c.aktif);
    if (!aktif.length) return { ok: false, alasan: 'tidak ada tanggal aktif', total: cell.length };
    let pilih = aktif[0];
    if (hariPusaka) {
      const p = aktif.find((c) => c.hari === hariPusaka);
      if (p) pilih = p;
    }
    (pilih.e.closest('button') || pilih.e).setAttribute('data-bot-hari', '1');
    return { ok: true, hari: pilih.hari, aktifSemua: aktif.map((c) => c.hari).join(',') };
  }, hariPusaka);
  if (!info.ok) return 'pilih tanggal gagal (' + info.alasan + '); pakai bawaan popup';
  await page.locator('[data-bot-hari="1"]').first().click({ timeout: 3000 }).catch(async () => {
    await page.locator('[data-bot-hari="1"]').first().evaluate((el) => el.click()).catch(() => {});
  });
  await page.waitForTimeout(150);
  return `tanggal ${info.hari} dipilih (aktif: ${info.aktifSemua})`;
}

async function nakesTerbuka(page) {
  // Setelah Mulai Pemeriksaan: tombol Mulai hilang
  if (await adaTombolMulai(page)) return false;
  const teks = await page.locator('body').innerText().catch(() => '');
  return /Jumlah\s+Pemeriksaan/i.test(teks) && /Input Data/i.test(teks);
}

async function mulaiPemeriksaanDewasa(page, patient, log = console.log) {
  await page.waitForTimeout(150);
  // Tombol "Mulai Pemeriksaan" bisa baru tampil beberapa detik setelah halaman dimuat ulang. Jangan buru-buru
  // menyimpulkan "sudah dimulai": tunggu sampai 10 detik; hanya bila tombol benar-benar tidak muncul dianggap sudah dimulai.
  let tampil = false;
  for (let i = 0; i < 34 && !tampil; i++) {
    tampil = await adaTombolMulai(page);
    if (!tampil) await page.waitForTimeout(300);
  }
  if (!tampil) return { status: 'SUDAH_DIMULAI' };
  if (!(await tombolMulaiAktif(page))) {
    await simpanDebug(page, 'tombol_mulai_nonaktif');
    return { status: 'TOMBOL_MULAI_NONAKTIF' };
  }
  const tombol = page.getByRole('button', { name: /^Mulai Pemeriksaan$/i }).first();
  await tombol.click({ timeout: 4000 }).catch(() => tombol.evaluate((el) => el.click()));
  log('   Mulai Pemeriksaan diklik, menunggu popup tanggal...');

  const judul = page.getByText(/Konfirmasi Tanggal Pemeriksaan/i).first();
  if (!(await judul.isVisible({ timeout: 8000 }).catch(() => false))) {
    await page.waitForTimeout(1500);
    if (await nakesTerbuka(page)) return { status: 'MULAI_PEMERIKSAAN' };
    await simpanDebug(page, 'popup_tanggal_tidak_muncul');
    return { status: 'ERROR_POPUP_TANGGAL' };
  }

  log('   popup tanggal tampil.');
  const mode = String(process.env.PUSAKA_TANGGAL_DEWASA || 'awal').toLowerCase();
  try {
    log('   ' + (await pilihTanggal(page, mode, patient.tanggalPemeriksaanDmy)));
  } catch (e) { log('   pilih tanggal gagal: ' + e.message); }

  if (process.env.PUSAKA_DEBUG === '1') await simpanDebug(page, 'popup_tanggal');
  const simpan = page.getByRole('button', { name: /^Simpan$/i }).first();
  if (!(await simpan.isEnabled({ timeout: 4000 }).catch(() => false))) {
    await simpanDebug(page, 'simpan_tanggal_nonaktif');
    return { status: 'ERROR_SIMPAN_TANGGAL_NONAKTIF' };
  }
  await simpan.click({ timeout: 4000 }).catch(() => simpan.evaluate((el) => el.click()));
  log('   Simpan tanggal diklik, menunggu daftar Nakes terbuka...');

  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(100);
    if (await nakesTerbuka(page)) { log('   daftar Nakes terbuka.'); return { status: 'MULAI_PEMERIKSAAN' }; }
  }
  await simpanDebug(page, 'setelah_simpan_tanggal');
  return { status: 'MULAI_TAPI_BELUM_TERVERIFIKASI' };
}

// Hook untuk pelayanan.js: tidak menekan Mulai Pemeriksaan (Mandiri diisi dulu); hanya menunggu halaman detail siap.
async function siapkanDetail(page, log = console.log) {
  const siap = await tungguBarisSiap(page, 30000);
  if (!siap) { await simpanDebug(page, 'detail_tidak_siap'); return { status: 'ERROR_DETAIL_TIDAK_SIAP' }; }
  const mulai = await adaTombolMulai(page);
  log(mulai ? '   Detail siap (status Belum Pemeriksaan: Mandiri diisi dulu).' : '   Detail siap (pemeriksaan sudah dimulai).');
  return { status: 'DETAIL_SIAP', mulaiTerlihat: mulai };
}

module.exports = {
  JUDUL, bacaHitungan, tungguBarisSiap, daftarMenu, bukaForm, klikInputData, tungguKembaliKeDetail,
  mulaiPemeriksaanDewasa, adaTombolMulai, tombolMulaiAktif, siapkanDetail, simpanDebug
};

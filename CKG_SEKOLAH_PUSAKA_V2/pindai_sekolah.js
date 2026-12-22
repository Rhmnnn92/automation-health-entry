// PINDAI SEKOLAH (baca-saja): merekam judul pertanyaan + pilihan jawaban SETIAP form menu pelayanan sekolah.
// TIDAK PERNAH menekan Kirim / Selesaikan Layanan. Hasil: folder pindai_sekolah\*.json + ringkasan .txt
// Pakai:  node pindai_sekolah.js --sekolah "NAMA SEKOLAH" --kelas "Kelas 10" --nik 3205xxxxxxxxxxxx [--nama "NAMA"]
const fs = require('fs');
const path = require('path');
require('dotenv').config();
const { buatBrowser } = require('./core/browser');
const { bukaHalamanLoginRobust, isiLoginOtomatis, tungguLoginOtomatis, validasiLoginEnv } = require('./core/login');
const { tanganiPopupPrivasiASIK } = require('./core/privasi');
const { masukKeDetailPelayanan } = require('./core/pelayanan_sekolah');

function opsi(args, nama) { const i = args.indexOf('--' + nama); return i >= 0 ? args[i + 1] : undefined; }
const rapi = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// Semua baris tabel yang punya "Input Data": [{idx, teks, aktif}]
async function daftarBaris(page) {
  return page.evaluate(() => {
    const rapi = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const out = [];
    const btn = [...document.querySelectorAll('button, a, [role="button"], span, div, p')]
      .filter((el) => rapi(el.textContent).toLowerCase() === 'input data' && [...el.children].every((c) => rapi(c.textContent).toLowerCase() !== 'input data'));
    btn.forEach((el, idx) => {
      const tr = el.closest('tr');
      let row = tr || el.parentElement;
      for (let i = 0; !tr && i < 6 && row.parentElement && (row.innerText.match(/input data/gi) || []).length === 1 && rapi(row.parentElement.innerText).length < 260; i++) row = row.parentElement;
      const t = el.closest('button, a, [role="button"]') || el;
      const nonaktif = !!(t.disabled || t.getAttribute('aria-disabled') === 'true' || /disabled/i.test(String(t.className)));
      out.push({ idx, teks: rapi(row.innerText).replace(/input data/gi, '').trim().slice(0, 140), nonaktif });
    });
    return out;
  }).catch(() => []);
}

async function klikBaris(page, idx) {
  return page.evaluate((idx) => {
    const rapi = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const btn = [...document.querySelectorAll('button, a, [role="button"], span, div, p')]
      .filter((el) => rapi(el.textContent).toLowerCase() === 'input data' && [...el.children].every((c) => rapi(c.textContent).toLowerCase() !== 'input data'));
    const el = btn[idx];
    if (!el) return false;
    const t = el.closest('button, a, [role="button"]') || el;
    t.scrollIntoView({ block: 'center' });
    t.click();
    return true;
  }, idx);
}

// Baca semua pertanyaan tampil: judul, tipe, pilihan.
async function bacaPertanyaan(fp) {
  return fp.evaluate(() => {
    const rapi = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    return [...document.querySelectorAll('.sd-question')].filter((q) => q.getBoundingClientRect().height > 0).map((q) => {
      const judul = rapi((q.querySelector('.sd-question__title, h5, h4') || {}).innerText);
      let tipe = 'unknown';
      if (q.querySelector('[role="combobox"], .sd-dropdown')) tipe = 'dropdown';
      else if (q.querySelector('input[type="radio"]')) tipe = 'radio';
      else if (q.querySelector('input[type="checkbox"]')) tipe = 'checkbox';
      else if (q.querySelector('input:not([type="hidden"]), textarea')) tipe = 'input';
      const itm = [...q.querySelectorAll('.sd-selectbase__item, label:has(input[type="radio"]), label:has(input[type="checkbox"])')].map((e) => rapi(e.innerText));
      const inp = q.querySelector('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), textarea');
      return { judul, tipe, pilihan: [...new Set(itm)], inputType: inp ? (inp.getAttribute('type') || 'text') : null };
    });
  }).catch(() => []);
}

// Klik tiap pilihan radio satu per satu agar pertanyaan turunan (dependent) ikut terekam. Tidak mengirim.
async function jelajahiRadio(fp, dump, maks = 60) {
  const lihat = new Set(dump.map((q) => q.judul));
  let n = 0;
  for (let ronde = 0; ronde < 3 && n < maks; ronde++) {
    const qs = fp.locator('.sd-question:visible');
    const jml = await qs.count();
    for (let i = 0; i < jml && n < maks; i++) {
      const q = qs.nth(i);
      const items = q.locator('.sd-selectbase__item');
      const c = await items.count().catch(() => 0);
      if (!c || (await q.locator('input[type="radio"]').count().catch(() => 0)) === 0) continue;
      for (let j = 0; j < c && n < maks; j++) {
        await items.nth(j).click({ timeout: 1500 }).catch(() => {});
        n++;
        await fp.waitForTimeout(180);
        const baru = await bacaPertanyaan(fp);
        for (const b of baru) if (!lihat.has(b.judul)) { lihat.add(b.judul); dump.push({ ...b, muncul_setelah: rapi(await q.locator('.sd-question__title').first().innerText().catch(() => '')) + ' = ' + rapi(await items.nth(j).innerText().catch(() => '')) }); }
      }
    }
  }
}

async function main() {
  validasiLoginEnv();
  const args = process.argv.slice(2);
  const sekolah = opsi(args, 'sekolah') || process.env.PINDAI_SEKOLAH;
  const kelas = opsi(args, 'kelas') || process.env.PINDAI_KELAS;
  const nik = String(opsi(args, 'nik') || process.env.PINDAI_NIK || '').replace(/\D/g, '');
  const nama = opsi(args, 'nama') || process.env.PINDAI_NAMA || '';
  if (!sekolah || !kelas || nik.length !== 16) throw new Error('Wajib: --sekolah "..." --kelas "..." --nik 16-digit');
  const prefix = opsi(args, 'prefix') || process.env.PINDAI_LABEL || 'kelas';
  const outDir = path.resolve('pindai_sekolah');
  fs.mkdirSync(outDir, { recursive: true });

  const { browser, page } = await buatBrowser();
  const hasil = { sekolah, kelas, dibuat: new Date().toISOString(), menu: [] };
  try {
    if (!(await bukaHalamanLoginRobust(page))) throw new Error('Buka login gagal');
    if (!(await isiLoginOtomatis(page))) throw new Error('Isi login gagal');
    await tungguLoginOtomatis(page, '\nIsi CAPTCHA lalu klik Masuk. Bot melanjutkan otomatis setelah login terdeteksi...');
    await tanganiPopupPrivasiASIK(page);

    const r = await masukKeDetailPelayanan(page, { sekolah, kelas, nik, nama });
    console.log('Masuk detail:', JSON.stringify({ ok: r.ok, status: r.status }));
    if (!r.ok) throw new Error('Tidak bisa membuka detail pasien: ' + r.status);
    const dp = r.page || page;
    await dp.waitForTimeout(2500);
    fs.writeFileSync(path.join(outDir, `${prefix}_halaman_detail.txt`), `URL: ${dp.url()}\n\n` + await dp.locator('body').innerText().catch(() => ''), 'utf8');
    await dp.screenshot({ path: path.join(outDir, `${prefix}_halaman_detail.png`), fullPage: true }).catch(() => {});

    // Sapu scroll supaya baris Nakes yang lazy-load ikut termuat
    for (let y = 0; y < 8; y++) { await dp.evaluate((y) => window.scrollTo(0, y * 700), y).catch(() => {}); await dp.waitForTimeout(350); }
    await dp.evaluate(() => window.scrollTo(0, 0)).catch(() => {});

    let baris = await daftarBaris(dp);
    console.log(`Baris "Input Data" terbaca: ${baris.length}`);
    baris.forEach((b) => console.log(`  [${b.idx}] ${b.nonaktif ? '(nonaktif) ' : ''}${b.teks}`));
    hasil.daftar_baris = baris;

    const hanya = String(opsi(args, 'hanya') || '').toLowerCase();
    for (const b of baris) {
      if (b.nonaktif) { hasil.menu.push({ judul_baris: b.teks, nonaktif: true }); continue; }
      if (hanya && !b.teks.toLowerCase().includes(hanya)) continue;
      console.log(`\n>>> Membuka: ${b.teks}`);
      await dp.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
      const popupP = dp.context().waitForEvent('page', { timeout: 9000 }).catch(() => null);
      const urlLama = dp.url();
      // posisi tombol bisa bergeser: cari ulang berdasarkan teks baris
      const barisKini = await daftarBaris(dp);
      const target = barisKini.find((x) => x.teks === b.teks) || b;
      if (!(await klikBaris(dp, target.idx))) { console.log('   tombol tidak ditemukan'); hasil.menu.push({ judul_baris: b.teks, galat: 'tombol tidak ditemukan' }); continue; }
      let fp = await popupP;
      if (!fp) { await dp.waitForTimeout(2500); fp = /form\.kemkes/i.test(dp.url()) ? dp : null; }
      if (!fp) { console.log('   form tidak terbuka'); hasil.menu.push({ judul_baris: b.teks, galat: 'form tidak terbuka' }); continue; }
      await fp.waitForLoadState('domcontentloaded').catch(() => {});
      await fp.locator('.sd-question').first().waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
      await fp.waitForTimeout(600);
      const dump = await bacaPertanyaan(fp);
      await jelajahiRadio(fp, dump).catch(() => {});
      const judulForm = rapi(await fp.title().catch(() => '')) || '';
      const headForm = rapi(await fp.locator('h1, h2, .sd-title').first().innerText().catch(() => ''));
      console.log(`   ${dump.length} pertanyaan (${headForm || judulForm})`);
      dump.forEach((q) => console.log(`     - [${q.tipe}] ${q.judul}${q.pilihan.length ? '  => ' + q.pilihan.join(' | ') : ''}`));
      hasil.menu.push({ judul_baris: b.teks, judul_form: headForm || judulForm, url: fp.url().replace(/[?#].*/, ''), pertanyaan: dump });
      fs.writeFileSync(path.join(outDir, `${prefix}.json`), JSON.stringify(hasil, null, 2), 'utf8');
      if (fp !== dp) await fp.close().catch(() => {});
      else { await dp.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {}); await dp.waitForTimeout(1500); }
      if (fp !== dp) await dp.waitForTimeout(500);
      if (/form\.kemkes/i.test(dp.url())) await dp.goto(urlLama, { waitUntil: 'domcontentloaded' }).catch(() => {});
    }
  } finally {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, `${prefix}.json`), JSON.stringify(hasil, null, 2), 'utf8');
    const t = [`SEKOLAH: ${hasil.sekolah} | ${hasil.kelas}`, ''];
    for (const m of hasil.menu) {
      t.push(`## ${m.judul_baris}${m.nonaktif ? '  (NONAKTIF)' : ''}${m.judul_form ? '  [form: ' + m.judul_form + ']' : ''}${m.galat ? '  GALAT: ' + m.galat : ''}`);
      for (const q of m.pertanyaan || []) t.push(`  - [${q.tipe}] ${q.judul}${q.pilihan.length ? '  => ' + q.pilihan.join(' | ') : ''}${q.muncul_setelah ? '   (muncul setelah: ' + q.muncul_setelah + ')' : ''}`);
      t.push('');
    }
    fs.writeFileSync(path.join(outDir, `${prefix}_ringkasan.txt`), t.join('\n'), 'utf8');
    console.log('\nSelesai. Hasil di folder: ' + outDir);
    await browser.close().catch(() => {});
  }
}
main().catch((e) => { console.error('GALAT:', e.message); process.exit(1); });

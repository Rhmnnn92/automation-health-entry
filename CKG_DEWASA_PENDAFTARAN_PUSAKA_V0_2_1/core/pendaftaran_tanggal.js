const fs = require('fs');
const path = require('path');

const NAMA_BULAN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des'
];

// v0.2.1: pola whitespace/comment-node Vue (mis. "Kelas 9 <!---->" di
// modal Jenjang Pendidikan bot Sekolah, "Sekolah <!----> " di dropdown
// Sekolah) terbukti berulang di banyak modal SATUSEHAT berbeda, dan
// menyebabkan regex exact-match ^...$ MENTAH gagal padahal opsinya
// sebenarnya ada & terlihat. Semua pencocokan tahun/bulan di kalender
// datepicker ini memakai pola exact-match yang sama — helper ini
// menambah toleransi \s* di kedua ujung supaya tidak rentan lagi.
function escRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function rxExactToleran(text) {
  return new RegExp(`^\\s*${escRe(text)}\\s*$`, 'i');
}

function tanggalValid(value) {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

// v0.2.5: dua kasus nyata (TANGGAL_LAHIR_GAGAL) terjadi tepat setelah
// tutupModalTersisaDewasa() melakukan reload halaman penuh untuk pasien
// SEBELUMNYA yang juga gagal persis di popup ini — dugaan: widget
// datepicker (.mx-datepicker-*) belum selesai re-hydrate saat pasien
// berikutnya langsung mencoba membukanya. Simpan bukti visual/HTML setiap
// kali popup gagal terbuka supaya penyebab pastinya bisa diverifikasi,
// sama seperti pola debug dropdown Pekerjaan/List Data Individu.
const DEBUG_DIR_TANGGAL = path.join(process.cwd(), 'debug-dropdown-pencarian-dewasa');
async function simpanDebugTanggal(page, label) {
  try {
    fs.mkdirSync(DEBUG_DIR_TANGGAL, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const base = `${label}-${stamp}`;
    const shotPath = path.join(DEBUG_DIR_TANGGAL, `${base}.png`);
    await page.screenshot({ path: shotPath, fullPage: false }).catch(() => {});
    console.log(`  Screenshot debug tanggal lahir: ${shotPath}`);
    const html = await page.locator('body').evaluate(el => el.outerHTML).catch(() => '');
    fs.writeFileSync(path.join(DEBUG_DIR_TANGGAL, `${base}.html`), html || '(HTML kosong / gagal diambil)');
    console.log(`  Dump HTML debug tanggal lahir: ${path.join(DEBUG_DIR_TANGGAL, `${base}.html`)}`);
  } catch (_) {}
}

function teksTanggal(date) {
  if (!tanggalValid(date)) return '(tanggal tidak valid)';
  return `${date.getDate()} ${NAMA_BULAN[date.getMonth()]} ${date.getFullYear()}`;
}

async function isiTanggalLahir(page, targetDate) {
  if (!tanggalValid(targetDate)) {
    console.log('❌ Tanggal lahir tidak valid.');
    return false;
  }

  const targetDay = String(targetDate.getDate());
  const targetYear = String(targetDate.getFullYear());
  const targetBulan = NAMA_BULAN[targetDate.getMonth()];

  console.log(`Mengisi tanggal lahir: ${teksTanggal(targetDate)}`);

  // v0.2.1: dump HTML nyata membuktikan pembungkus field ini punya
  // id="Tanggal Lahir" YANG STABIL. Kode lama memakai locator yang
  // di-filter({hasText: /Pilih tanggal lahir/i}) untuk KEDUA hal: klik
  // trigger DAN verifikasi setelah tanggal terisi. Begitu tanggal
  // berhasil dipilih, teks placeholder "Pilih tanggal lahir" HILANG
  // (diganti teks tanggal, mis. "24 Des 1988"), jadi locator yang sama
  // (masih terikat filter hasText itu) langsung TIDAK MATCH APA PUN —
  // .innerText() selalu balik kosong walau tanggal sudah benar
  // terisi. Ini bug struktural 100% reproducible (bukan soal timing),
  // makanya semua pasien yang sampai ke tahap ini SELALU gagal di
  // verifikasi. Perbaikan: scope lewat id yang stabil, gunakan wrapper
  // TANPA filter teks untuk verifikasi akhir.
  const wrapperStabil = page.locator('[id="Tanggal Lahir"]').first();
  if (!(await wrapperStabil.isVisible({ timeout: 3000 }).catch(() => false))) {
    console.log('❌ Field Tanggal Lahir tidak ditemukan.');
    return false;
  }
  const pemicu = wrapperStabil.locator('.mx-input-wrapper').first();
  if (!(await pemicu.isVisible({ timeout: 1500 }).catch(() => false))) {
    console.log('❌ Field Tanggal Lahir tidak ditemukan.');
    return false;
  }

  // v0.2.5: dinaikkan dari 3 ke 6 percobaan dengan jeda yang makin panjang.
  // Kasus nyata menunjukkan popup ini bisa gagal terbuka tepat setelah
  // reload halaman penuh (widget datepicker belum selesai re-hydrate);
  // 3 percobaan @450ms (total ~1.8 detik) terbukti tidak selalu cukup.
  let popupTerbuka = false;
  for (let percobaan = 1; percobaan <= 6 && !popupTerbuka; percobaan++) {
    await pemicu.click({ force: true }).catch(() => {});
    await page.waitForTimeout(400 + percobaan * 250);
    popupTerbuka = await page
      .locator('.mx-calendar-header, .mx-datepicker-main, .mx-datepicker-popup')
      .first()
      .isVisible({ timeout: 1200 })
      .catch(() => false);
  }

  if (!popupTerbuka) {
    console.log('❌ Popup Tanggal Lahir gagal terbuka.');
    await simpanDebugTanggal(page, 'popup-tanggal-lahir-gagal-terbuka');
    return false;
  }

  const tombolTahun = page.locator('button.mx-btn-current-year').first();
  if (!(await tombolTahun.isVisible({ timeout: 1500 }).catch(() => false))) {
    console.log('❌ Tombol tahun Tanggal Lahir tidak ditemukan.');
    return false;
  }

  await tombolTahun.click({ force: true });
  await page.waitForTimeout(300);

  // v0.2.5: dump HTML nyata (kasus Wahyu Hudali, target 1970) membuktikan
  // kita SUDAH berada di dekade yang benar (1970~1979) dengan sel
  // <td class="cell" data-year="1970"><div>1970</div></td> ADA & valid
  // — tapi setelah diklik & ditunggu, kalender TETAP di panel tahun
  // (class "mx-calendar-panel-year"), tidak pernah pindah ke panel
  // bulan. Klik lewat getByText(exact) pada teks di dalam <div> anak
  // ternyata tidak selalu memicu transisi. Perbaikan: klik LANGSUNG
  // elemen <td data-year="X"> (atribut asli library, presisi), dan
  // verifikasi panel benar2 berpindah sebelum lanjut — retry kalau
  // belum berpindah.
  let tahunOk = (await page.locator(`td.cell[data-year="${targetYear}"]`).count().catch(() => 0)) > 0
    && await page.locator(`td.cell[data-year="${targetYear}"]`).first().isVisible({ timeout: 700 }).catch(() => false);

  // Tanggal lahir umumnya berada di masa lalu, tetapi tetap sediakan
  // navigasi maju sebagai pengaman bila panel terbuka di dekade yang lebih tua.
  for (let i = 0; i < 24 && !tahunOk; i++) {
    const tombolMundur = page.locator(
      'button.mx-btn-icon-double-left, .mx-calendar-header button:has-text("«")'
    ).first();
    const tombolMaju = page.locator(
      'button.mx-btn-icon-double-right, .mx-calendar-header button:has-text("»")'
    ).first();

    // Baca rentang tahun yang sedang terlihat agar arah navigasi tidak ditebak.
    const tahunTerlihat = await page
      .locator('.mx-calendar-year-panel td, .mx-calendar-year-panel .cell')
      .allTextContents()
      .catch(() => []);
    const angka = tahunTerlihat
      .map(v => Number(String(v).trim()))
      .filter(v => Number.isInteger(v) && v > 1900 && v < 2200);

    let klik = null;
    if (angka.length) {
      const min = Math.min(...angka);
      const max = Math.max(...angka);
      if (Number(targetYear) < min) klik = tombolMundur;
      else if (Number(targetYear) > max) klik = tombolMaju;
    }

    if (!klik) klik = tombolMundur;
    if (!(await klik.isVisible({ timeout: 500 }).catch(() => false))) break;

    await klik.click({ force: true }).catch(() => {});
    await page.waitForTimeout(220);
    tahunOk = (await page.locator(`td.cell[data-year="${targetYear}"]`).first().isVisible({ timeout: 400 }).catch(() => false));
  }

  if (!tahunOk) {
    console.log(`❌ Tahun ${targetYear} tidak ditemukan.`);
    return false;
  }

  // Klik langsung <td data-year="X">, verifikasi transisi ke panel
  // bulan berhasil — retry beberapa kali kalau ternyata masih di
  // panel tahun (persis pola bug yang ditemukan dari dump nyata).
  let panelBerpindah = false;
  for (let percobaan = 1; percobaan <= 3 && !panelBerpindah; percobaan++) {
    const selTahun = page.locator(`td.cell[data-year="${targetYear}"]`).first();
    await selTahun.click({ force: true }).catch(() => {});
    await page.waitForTimeout(350 + percobaan * 150);
    const masihDiTahun = await page.locator('.mx-calendar-panel-year').first().isVisible({ timeout: 300 }).catch(() => false);
    panelBerpindah = !masihDiTahun;
    if (!panelBerpindah) console.log(`  ...klik tahun ${targetYear} belum memindahkan panel ke bulan, coba lagi (percobaan ${percobaan}/3)...`);
  }
  if (!panelBerpindah) {
    console.log(`❌ Panel tidak berpindah ke bulan setelah klik tahun ${targetYear}.`);
    return false;
  }

  // v0.2.2: intermittent — bulan yang SAMA kadang gagal kadang berhasil
  // di pasien berbeda (bukan lagi soal teks/regex, itu sudah diperbaiki
  // di v0.2.1). Ini murni race condition: panel bulan kadang belum
  // selesai render tepat setelah tahun diklik. Tambahkan retry re-klik
  // tahun + tunggu lebih lama sebelum menyerah.
  let opsiBulan = page.locator('.mx-table-month td.cell, .mx-calendar-content td.cell').filter({ hasText: rxExactToleran(targetBulan) }).first();
  let bulanOk = await opsiBulan.isVisible({ timeout: 1500 }).catch(() => false);
  for (let percobaan = 1; percobaan <= 3 && !bulanOk; percobaan++) {
    console.log(`  ...panel bulan belum terlihat, tunggu & cek ulang (percobaan ${percobaan}/3)...`);
    await page.waitForTimeout(400);
    opsiBulan = page.locator('.mx-table-month td.cell, .mx-calendar-content td.cell').filter({ hasText: rxExactToleran(targetBulan) }).first();
    bulanOk = await opsiBulan.isVisible({ timeout: 900 }).catch(() => false);
  }
  if (!bulanOk) {
    console.log(`❌ Bulan ${targetBulan} tidak ditemukan.`);
    const dir = path.join(process.cwd(), 'debug-dropdown-pencarian-dewasa');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const shotPath = path.join(dir, `bulan-tidak-ada-${targetBulan}-${stamp}.png`);
    const htmlPath = path.join(dir, `bulan-tidak-ada-${targetBulan}-${stamp}.html`);
    await page.screenshot({ path: shotPath }).catch(() => {});
    console.log(`  Screenshot debug bulan: ${shotPath}`);
    const htmlDump = await page.locator('body').evaluate(el => el.outerHTML).catch(() => '');
    fs.writeFileSync(htmlPath, htmlDump || '(kosong)');
    console.log(`  Dump HTML debug bulan: ${htmlPath}`);
    return false;
  }

  await opsiBulan.click({ force: true });
  await page.waitForTimeout(300);

  const kandidatHari = page
    .locator('td.cell:not(.not-current-month):not(.disabled), .mx-calendar-content td:not(.not-current-month):not(.disabled)')
    .filter({ hasText: new RegExp(`^\\s*0?${targetDay}\\s*$`) });

  let hariKlik = false;
  const jumlah = await kandidatHari.count().catch(() => 0);
  for (let i = 0; i < jumlah; i++) {
    const el = kandidatHari.nth(i);
    try {
      if (!(await el.isVisible({ timeout: 200 }))) continue;
      const txt = (await el.innerText()).trim();
      if (txt !== targetDay && txt !== targetDay.padStart(2, '0')) continue;
      await el.click({ force: true });
      hariKlik = true;
      break;
    } catch (_) {}
  }

  if (!hariKlik) {
    console.log(`❌ Tanggal ${targetDay} tidak berhasil diklik.`);
    return false;
  }

  await page.waitForTimeout(450);
  const teksSesudah = ((await pemicu.innerText().catch(() => '')) || '').trim();
  const sesuai = !/Pilih tanggal lahir/i.test(teksSesudah) &&
    teksSesudah.includes(targetYear) &&
    new RegExp(`\\b0?${targetDay}\\b`).test(teksSesudah);

  if (!sesuai) {
    console.log(`❌ Verifikasi Tanggal Lahir gagal. Nilai sekarang: ${teksSesudah || '(kosong)'}`);
    return false;
  }

  console.log(`✓ Tanggal lahir terverifikasi: ${teksSesudah}`);
  return true;
}

async function cariRootKalenderPemeriksaan(page) {
  const label = page.getByText(/Tanggal Pemeriksaan/i).last();
  if (!(await label.isVisible({ timeout: 1800 }).catch(() => false))) return null;

  const candidates = [
    'xpath=ancestor::div[.//button][1]',
    'xpath=ancestor::div[.//button][2]',
    'xpath=ancestor::div[.//button][3]',
    'xpath=ancestor::div[.//button][4]'
  ];

  for (const xp of candidates) {
    const root = label.locator(xp).first();
    try {
      if ((await root.count()) < 1) continue;
      if (!(await root.isVisible({ timeout: 250 }))) continue;
      const tombol = await root.locator('button').count();
      if (tombol >= 10) return root;
    } catch (_) {}
  }

  // Fallback: wadah kalender mx-datepicker / komponen kalender yang visible.
  const fallback = page.locator('.mx-calendar, .mx-datepicker-main, [class*="calendar"]').filter({ has: page.locator('button') }).last();
  if (await fallback.isVisible({ timeout: 800 }).catch(() => false)) return fallback;
  return null;
}

async function bacaHeaderKalender(root) {
  const text = ((await root.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
  let bulanIndex = -1;
  for (let i = 0; i < NAMA_BULAN.length; i++) {
    if (new RegExp(`\\b${NAMA_BULAN[i]}\\b`, 'i').test(text)) {
      bulanIndex = i;
      break;
    }
  }
  const yearMatch = text.match(/\b(20\d{2})\b/);
  if (bulanIndex < 0 || !yearMatch) return null;
  return { bulanIndex, tahun: Number(yearMatch[1]) };
}

async function klikArahBulan(root, arah) {
  const pola = arah === 'next'
    ? /next|berikut|selanjut|kanan/i
    : /prev|previous|sebelum|kiri/i;

  const attrs = root.locator('button');
  const count = await attrs.count().catch(() => 0);
  const kandidat = [];
  for (let i = 0; i < count; i++) {
    const b = attrs.nth(i);
    try {
      if (!(await b.isVisible({ timeout: 80 }))) continue;
      const meta = [
        await b.getAttribute('aria-label'),
        await b.getAttribute('title'),
        await b.getAttribute('class'),
        await b.innerText().catch(() => '')
      ].filter(Boolean).join(' ');
      if (pola.test(meta)) kandidat.push(b);
    } catch (_) {}
  }
  if (kandidat.length) {
    await kandidat[0].click({ force: true });
    return true;
  }

  // Fallback untuk kalender yang tombol panahnya tidak punya teks/aria:
  // pilih tombol kosong paling kiri / paling kanan di area header kalender.
  const kosong = [];
  for (let i = 0; i < count; i++) {
    const b = attrs.nth(i);
    try {
      if (!(await b.isVisible({ timeout: 80 }))) continue;
      const txt = ((await b.innerText().catch(() => '')) || '').trim();
      if (txt) continue;
      const box = await b.boundingBox();
      if (box) kosong.push({ b, x: box.x, y: box.y });
    } catch (_) {}
  }
  if (!kosong.length) return false;
  kosong.sort((a, b) => a.x - b.x);
  const target = arah === 'next' ? kosong[kosong.length - 1].b : kosong[0].b;
  await target.click({ force: true }).catch(() => {});
  return true;
}

// v0.2.1 (pendaftaran_tanggal.js): bukti nyata (screenshot pengguna) —
// popup "Kuota Pemeriksaan Habis" ("Kuota pemeriksaan pada hari ini sudah
// habis. Apakah Anda yakin ingin melanjutkan pendaftaran peserta?" +
// tombol "Pilih Tanggal Lain" / "Lanjut") bisa muncul TEPAT SETELAH tombol
// tanggal diklik — walau angka kuota yang TERLIHAT di kalender saat itu
// masih > 0. Penyebabnya: angka kuota yang tampil di kalender adalah
// snapshot yang bisa SUDAH USANG (race condition sungguhan — kuota
// dipakai petugas lain secara real-time), bukan kesalahan pembacaan kita.
// Keputusan pengguna: JANGAN pernah klik "Lanjut" (itu akan mendaftarkan
// peserta melebihi kuota resmi) — selalu klik "Pilih Tanggal Lain", lalu
// cari tanggal LAIN yang kuotanya benar2 masih ada, pakai
// cariTanggalBerikutnyaDenganKuota() yang sudah ada di file ini.
async function tanganiPopupKuotaHabis(page) {
  const judul = page.getByText(/Kuota Pemeriksaan Habis/i).last();
  if (!(await judul.isVisible({ timeout: 1200 }).catch(() => false))) {
    return false; // popup tidak muncul — tidak ada yang perlu ditangani
  }
  console.log('  ⚠ Popup "Kuota Pemeriksaan Habis" muncul (kuota di kalender ternyata sudah usang) — memilih "Pilih Tanggal Lain"...');
  const tombol = [
    page.getByRole('button', { name: /^Pilih Tanggal Lain$/i }).last(),
    page.getByText(/^Pilih Tanggal Lain$/i).last()
  ];
  let diklik = false;
  for (const t of tombol) {
    if (await t.isVisible({ timeout: 800 }).catch(() => false)) {
      await t.click({ force: true }).catch(() => {});
      diklik = true;
      break;
    }
  }
  if (!diklik) {
    console.log('  ❌ Tombol "Pilih Tanggal Lain" tidak ditemukan pada popup Kuota Pemeriksaan Habis.');
  }
  await page.waitForTimeout(400);
  return true;
}

async function pilihTanggalPemeriksaanTepat(page, targetDate) {
  if (!tanggalValid(targetDate)) {
    return { ok: false, code: 'TANGGAL_PEMERIKSAAN_TIDAK_VALID' };
  }

  console.log(`Memilih Tanggal Pemeriksaan: ${teksTanggal(targetDate)}`);
  let root = await cariRootKalenderPemeriksaan(page);
  if (!root) {
    console.log('❌ Kalender Tanggal Pemeriksaan tidak ditemukan.');
    return { ok: false, code: 'KALENDER_PEMERIKSAAN_TIDAK_DITEMUKAN' };
  }

  const targetMonth = targetDate.getMonth();
  const targetYear = targetDate.getFullYear();

  for (let iterasi = 0; iterasi < 18; iterasi++) {
    root = await cariRootKalenderPemeriksaan(page) || root;
    const header = await bacaHeaderKalender(root);
    if (!header) {
      console.log('❌ Bulan/tahun kalender pemeriksaan tidak terbaca.');
      return { ok: false, code: 'HEADER_KALENDER_TIDAK_TERBACA' };
    }

    const current = header.tahun * 12 + header.bulanIndex;
    const target = targetYear * 12 + targetMonth;
    if (current === target) break;

    const arah = target > current ? 'next' : 'prev';
    if (!(await klikArahBulan(root, arah))) {
      console.log('❌ Tidak dapat berpindah bulan pada kalender pemeriksaan.');
      return { ok: false, code: 'NAVIGASI_BULAN_GAGAL' };
    }
    await page.waitForTimeout(350);
  }

  const headerAkhir = await bacaHeaderKalender(root);
  if (!headerAkhir || headerAkhir.tahun !== targetYear || headerAkhir.bulanIndex !== targetMonth) {
    console.log('❌ Kalender tidak berhasil mencapai bulan target.');
    return { ok: false, code: 'BULAN_TARGET_TIDAK_TERCAPAI' };
  }

  const hari = String(targetDate.getDate());
  const semua = root.locator('button, td.cell, td');
  const count = await semua.count().catch(() => 0);
  const kandidat = [];

  for (let i = 0; i < count; i++) {
    const el = semua.nth(i);
    try {
      if (!(await el.isVisible({ timeout: 80 }))) continue;
      const txt = ((await el.innerText().catch(() => '')) || '').trim();
      if (!txt) continue;
      const token = txt.split(/\s+/)[0];
      if (token !== hari && token !== hari.padStart(2, '0')) continue;
      const cls = (await el.getAttribute('class')) || '';
      if (/not-current-month|disabled/i.test(cls)) continue;
      const numbers = txt.match(/\d+/g) || [];
      const kuota = numbers.length >= 2 ? Number(numbers[1]) : null;
      kandidat.push({ el, txt, kuota });
    } catch (_) {}
  }

  if (!kandidat.length) {
    console.log(`❌ Tanggal ${hari} tidak ditemukan pada kalender pemeriksaan.`);
    return { ok: false, code: 'TANGGAL_TARGET_TIDAK_DITEMUKAN' };
  }

  // Prioritaskan kandidat yang menyertakan angka kuota, karena tombol hari
  // pada SATUSEHAT pernah tampil sebagai "31\n26".
  kandidat.sort((a, b) => (b.kuota !== null ? 1 : 0) - (a.kuota !== null ? 1 : 0));
  const target = kandidat[0];

  if (target.kuota !== null && target.kuota <= 0) {
    // v0.2.9: PERBAIKAN LOGIKA (permintaan eksplisit) — dulu kalau kuota
    // tanggal target = 0, bot langsung menyerah. Sekarang: cari tanggal
    // BERIKUTNYA yang kuotanya masih tersedia (>0), maju hari demi hari,
    // dan kalau perlu pindah ke bulan berikutnya juga (maks 3 bulan ke
    // depan) sampai ketemu.
    console.log(`⏸ Kuota tanggal ${teksTanggal(targetDate)} = 0. Mencari tanggal berikutnya yang masih ada kuota...`);
    const pengganti = await cariTanggalBerikutnyaDenganKuota(page, root, targetDate.getDate());
    if (!pengganti) {
      console.log('❌ Tidak ada tanggal dengan kuota tersedia dalam 3 bulan ke depan.');
      return { ok: false, code: 'KUOTA_TANGGAL_TARGET_HABIS', kuota: 0 };
    }
    await pengganti.el.click({ force: true });
    await page.waitForTimeout(500);
    // v0.2.1: bukti nyata — angka kuota yang TERLIHAT di kalender (dipakai
    // untuk memilih `pengganti` di atas) bisa juga SUDAH USANG. Cek popup
    // "Kuota Pemeriksaan Habis" di sini juga, sama seperti jalur normal
    // di bawah — kalau muncul, cari lagi tanggal SETELAHNYA (bukan
    // menyerah), ulangi sampai benar2 dapat tanggal yang kuotanya nyata.
    let penggantiAkhir = pengganti;
    let percobaanPengganti = 0;
    while (await tanganiPopupKuotaHabis(page)) {
      percobaanPengganti += 1;
      if (percobaanPengganti > 5) {
        console.log('❌ Popup Kuota Pemeriksaan Habis terus muncul berulang — dihentikan setelah 5x percobaan cari tanggal lain.');
        return { ok: false, code: 'KUOTA_TANGGAL_TERUS_HABIS_SETELAH_PENGGANTI' };
      }
      root = await cariRootKalenderPemeriksaan(page) || root;
      const penggantiBaru = await cariTanggalBerikutnyaDenganKuota(page, root, penggantiAkhir.hari || targetDate.getDate());
      if (!penggantiBaru) {
        console.log('❌ Tidak ada tanggal dengan kuota tersedia dalam 3 bulan ke depan (setelah popup Kuota Habis berulang).');
        return { ok: false, code: 'KUOTA_TANGGAL_TARGET_HABIS', kuota: 0 };
      }
      await penggantiBaru.el.click({ force: true });
      await page.waitForTimeout(500);
      penggantiAkhir = penggantiBaru;
    }
    console.log(`✓ Tanggal pemeriksaan diganti otomatis ke ${penggantiAkhir.label} (kuota: ${penggantiAkhir.kuota}) karena tanggal semula habis.`);
    return { ok: true, kuota: penggantiAkhir.kuota, tanggalDiganti: true, tanggalLabel: penggantiAkhir.label };
  }

  await target.el.click({ force: true });
  await page.waitForTimeout(500);

  // v0.2.1: bukti nyata (screenshot pengguna) — di titik INI JUGA, angka
  // kuota yang terlihat sebelum diklik bisa SUDAH USANG (race condition
  // real-time, bukan salah baca). Popup "Kuota Pemeriksaan Habis" baru
  // muncul SETELAH klik, bukan sebelumnya, jadi harus dicek di sini —
  // bukan sekadar di cabang "kuota=0 terlihat" di atas. Keputusan
  // pengguna: JANGAN klik "Lanjut" — selalu "Pilih Tanggal Lain", lalu
  // cari tanggal lain berkuota nyata lewat cariTanggalBerikutnyaDenganKuota().
  if (await tanganiPopupKuotaHabis(page)) {
    let pengganti = null;
    let percobaan = 0;
    let dariHari = targetDate.getDate();
    while (!pengganti) {
      percobaan += 1;
      if (percobaan > 5) {
        console.log('❌ Popup Kuota Pemeriksaan Habis terus muncul berulang — dihentikan setelah 5x percobaan cari tanggal lain.');
        return { ok: false, code: 'KUOTA_TANGGAL_TERUS_HABIS_SETELAH_PENGGANTI' };
      }
      root = await cariRootKalenderPemeriksaan(page) || root;
      pengganti = await cariTanggalBerikutnyaDenganKuota(page, root, dariHari);
      if (!pengganti) {
        console.log('❌ Tidak ada tanggal dengan kuota tersedia dalam 3 bulan ke depan (setelah popup Kuota Habis).');
        return { ok: false, code: 'KUOTA_TANGGAL_TARGET_HABIS', kuota: 0 };
      }
      await pengganti.el.click({ force: true });
      await page.waitForTimeout(500);
      if (await tanganiPopupKuotaHabis(page)) {
        dariHari = pengganti.hari || dariHari;
        pengganti = null; // masih usang juga — ulangi cari yang berikutnya lagi
      }
    }
    console.log(`✓ Tanggal pemeriksaan diganti otomatis ke ${pengganti.label} (kuota: ${pengganti.kuota}) karena tanggal semula ternyata sudah habis (popup Kuota Pemeriksaan Habis).`);
    return { ok: true, kuota: pengganti.kuota, tanggalDiganti: true, tanggalLabel: pengganti.label };
  }

  console.log(`✓ Tanggal pemeriksaan dipilih${target.kuota !== null ? ` (kuota: ${target.kuota})` : ''}.`);
  return { ok: true, kuota: target.kuota };
}

async function bacaSemuaHariDiKalender(root) {
  const semua = root.locator('button, td.cell, td');
  const count = await semua.count().catch(() => 0);
  const hasil = [];
  for (let i = 0; i < count; i++) {
    const el = semua.nth(i);
    try {
      if (!(await el.isVisible({ timeout: 80 }))) continue;
      const txt = ((await el.innerText().catch(() => '')) || '').trim();
      if (!txt) continue;
      const cls = (await el.getAttribute('class')) || '';
      if (/not-current-month|disabled/i.test(cls)) continue;
      const numbers = txt.match(/\d+/g) || [];
      if (!numbers.length) continue;
      const hari = Number(numbers[0]);
      if (!hari || hari > 31) continue;
      const kuota = numbers.length >= 2 ? Number(numbers[1]) : null;
      hasil.push({ el, hari, kuota, txt });
    } catch (_) {}
  }
  return hasil;
}

// Cari tanggal berikutnya (setelah `dariHari` pada bulan yang sedang
// tampil) dengan kuota > 0. Kalau habis di bulan ini, pindah ke bulan
// berikutnya dan cari dari awal bulan itu. Maksimal 3 bulan ke depan.
async function cariTanggalBerikutnyaDenganKuota(page, root, dariHari) {
  let batasHari = dariHari;
  for (let bulanKe = 0; bulanKe < 3; bulanKe++) {
    root = await cariRootKalenderPemeriksaan(page) || root;
    const header = await bacaHeaderKalender(root);
    const hariHariBulanIni = await bacaSemuaHariDiKalender(root);
    const kandidat = hariHariBulanIni
      .filter(h => h.hari > batasHari && h.kuota !== null && h.kuota > 0)
      .sort((a, b) => a.hari - b.hari);

    if (kandidat.length) {
      const pilih = kandidat[0];
      const bulanLabel = header ? `${NAMA_BULAN[header.bulanIndex]} ${header.tahun}` : '';
      return { el: pilih.el, hari: pilih.hari, kuota: pilih.kuota, label: `${pilih.hari} ${bulanLabel}`.trim() };
    }

    // Tidak ada di sisa bulan ini — pindah ke bulan berikutnya dan cari
    // dari tanggal 0 (semua hari valid).
    if (!(await klikArahBulan(root, 'next'))) break;
    await page.waitForTimeout(400);
    batasHari = 0;
  }
  return null;
}

module.exports = {
  NAMA_BULAN,
  tanggalValid,
  teksTanggal,
  isiTanggalLahir,
  pilihTanggalPemeriksaanTepat
};

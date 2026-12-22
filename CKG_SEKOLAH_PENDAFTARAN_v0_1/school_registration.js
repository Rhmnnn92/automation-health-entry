const fs = require('fs');
const path = require('path');

const ROUTE = 'https://sehatindonesiaku.kemkes.go.id/ckg-pendaftaran-anak-sekolah';

// v0.52: DEFAULT PERCOBAAN untuk cascading "Alamat Domisili" (Provinsi ->
// Kabupaten -> Kecamatan -> Desa), sesuai instruksi user (2026-09-11).
// Ini SEMENTARA/uji coba — nanti akan digantikan/dikoreksi dari data
// dasar (per-siswa) lewat kolom patient.domisili_provinsi / _kabupaten /
// _kecamatan / _desa (lihat dataText() di isiAlamatDomisiliCascading).
// Kalau kolom tsb kosong di data siswa, nilai default di bawah ini yang
// dipakai.
const DEFAULT_DOMISILI = {
  provinsi: 'Jawa Barat',
  kabupaten: 'Tasikmalaya',
  kecamatan: 'Pagerageung',
  desa: 'Puteran',
};

// ================================================================
// SEKOLAH & KELAS — PERBAIKAN v0.9 (dikonfirmasi lewat dump HTML asli
// hasil run gagal 2026-09-03, folder debug-dropdown-sekolah-kelas/)
// ================================================================
// Dugaan v0.8 SALAH. Dump HTML nyata menunjukkan struktur sebenarnya:
//
// 1. Teks "Pilih sekolah" / "Pilih kelas" adalah <span class="...
//    text-gray-4">Pilih sekolah</span> BIASA di DOM — BUKAN atribut
//    placeholder pada sebuah <input>. Itu sebabnya getByPlaceholder()
//    di v0.8 SELALU gagal ("Trigger tidak ditemukan"): elemen yang
//    dicarinya memang tidak pernah ada.
//
// 2. Trigger yang benar-benar bisa diklik adalah:
//      <div class="mb-2 font-semibold">Sekolah</div>   <-- label tetap
//      <div class="relative ... border-1 border-solid ..."> <-- wadah
//        <div class="... cursor-pointer ..."><span>Pilih sekolah</span></div>
//        <div>...svg chevron...</div>
//      </div>
//    Wadah (div.relative) selalu jadi sibling PERSIS setelah label
//    "Sekolah"/"Kelas" — ini dipakai sebagai jangkar, jadi tetap valid
//    baik saat masih placeholder maupun saat sudah ada nilai terpilih.
//
// 3. Begitu wadah diklik, wadah yang SAMA memunculkan panel:
//      <div class="absolute ... max-h-[250px]">
//        <input id="sekolah" placeholder="" ...>   <-- kotak pencarian
//                                                        SUNGGUHAN,
//                                                        TERPISAH dari
//                                                        span trigger.
//                                                        placeholder
//                                                        atribut-nya
//                                                        KOSONG.
//        <div class="py-2 px-4 cursor-pointer ..."><div><div>NAMA</div></div></div>
//        ...opsi lain...
//      </div>
//
// 4. "Terpilih" diverifikasi dari SPAN trigger: teksnya berubah dari
//    placeholder abu-abu menjadi nilai yang dipilih, dan panel absolute
//    tertutup.
//
// Implementasi di bawah memakai jangkar label (bukan placeholder) untuk
// menemukan wadah, generik untuk Sekolah maupun Kelas (dan field sejenis
// lain bila diperlukan nanti), dengan diagnostik + screenshot/HTML dump
// otomatis kalau tetap gagal di titik manapun.
// ================================================================

const DEBUG_DIR = path.join(process.cwd(), 'debug-dropdown-sekolah-kelas');

function namaFileDebug(label, patient) {
  const nik = patient && patient.nik ? String(patient.nik).replace(/[^\w-]/g, '') : 'unknown';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `${label}-${nik}-${stamp}`;
}

async function simpanDebugDropdown(page, label, patient, container) {
  try {
    fs.mkdirSync(DEBUG_DIR, { recursive: true });
    const base = namaFileDebug(label, patient);

    const shotPath = path.join(DEBUG_DIR, `${base}.png`);
    await page.screenshot({ path: shotPath, fullPage: false }).catch(() => {});
    console.log(`  Screenshot debug: ${shotPath}`);

    let html = '';
    if (container) {
      html = await container.evaluate(el => el.outerHTML).catch(() => '');
    }
    if (!html) {
      html = await page.locator('body').evaluate(el => el.outerHTML).catch(() => '');
    }
    const htmlPath = path.join(DEBUG_DIR, `${base}.html`);
    fs.writeFileSync(htmlPath, html || '(HTML kosong / gagal diambil)');
    console.log(`  Dump HTML debug: ${htmlPath}`);
  } catch (_) {}
}

function cetakDiagnostik(label, diag) {
  console.log(`  Diagnostik dropdown ${label} [v0.9]:`);
  console.log(`   - URL saat gagal                     : ${diag.url || '(tidak terbaca)'}`);
  console.log(`   - label/jangkar "${label}" ditemukan          : ${diag.labelDitemukan ? 'ya' : 'tidak'}`);
  console.log(`   - modal error "Gagal memproses data" terdeteksi : ${diag.modalErrorTerdeteksi ? 'YA — sudah dicoba ditutup' : 'tidak'}`);
  console.log(`   - shimmer/skeleton loading sudah hilang    : ${diag.shimmerHilang === undefined ? '(n/a)' : (diag.shimmerHilang ? 'ya' : 'TIDAK — masih loading')}`);
  console.log(`   - wadah combobox ditemukan                 : ${diag.wadahDitemukan ? 'ya' : 'tidak'}`);
  console.log(`   - trigger (div cursor-pointer) ditemukan   : ${diag.triggerDitemukan ? 'ya' : 'tidak'}`);
  console.log(`   - panel opsi terbuka (div.absolute muncul) : ${diag.panelTerbuka ? 'ya' : 'tidak'}`);
  console.log(`   - kotak pencarian (<input>) di panel       : ${diag.inputPencarian ? 'ya' : 'tidak'}`);
  console.log(`   - opsi "${diag.optionText}" ditemukan di panel      : ${diag.optionDitemukan ? 'ya' : 'tidak'}`);
  console.log(`   - opsi "${diag.optionText}" terverifikasi terpilih  : ${diag.terpilih ? 'ya' : 'tidak'}`);
}

async function kumpulkanDiagnostikHalaman(page, diag) {
  try { diag.url = page.url(); } catch (_) {}
}

function rxExact(text) {
  // v0.21: dump HTML modal Jenjang Pendidikan mengonfirmasi opsi asli
  // punya SPASI TRAILING sebelum comment-node kosong Vue —
  // "Kelas 9 <!---->" (textContent mentah = "Kelas 9 ", ada spasi di
  // akhir) — persis pola yang sama dengan bug lama dropdown Sekolah
  // (BACA_INI v0.13: "Sekolah <!----> "). getByText/filter({hasText})
  // dengan RegExp mencocokkan textContent MENTAH (tidak di-trim),
  // jadi anchor ^...$ tanpa toleransi whitespace GAGAL TOTAL kalau ada
  // whitespace/comment-node ekstra di sekitar teks — ini rupanya
  // berulang di banyak tempat berbeda pada aplikasi SATUSEHAT, jadi
  // diperbaiki SEKALI di akarnya (fungsi ini) supaya SEMUA pemanggil
  // rxExact() ikut terlindungi, bukan cuma titik yang kebetulan sudah
  // ketahuan gagal.
  return new RegExp(`^\\s*${String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');
}

// v0.24: rxExact() di atas HANYA melindungi pemanggil yang mengirim
// STRING biasa. Banyak titik di kode ini (clickText/waitText) dipanggil
// dengan REGEX YANG SUDAH JADI, mis. clickText(page, /^Hadir$/i, ...)
// — regex siap-pakai seperti ini MELEWATI rxExact() sama sekali (lihat
// baris "text instanceof RegExp ? text : rxExact(text)"), jadi tetap
// rentan terhadap pola whitespace/comment-node Vue yang sama persis
// (dikonfirmasi: tombol "Hadir" gagal diklik — kemungkinan besar
// markup aslinya "Hadir <!---->" atau serupa). Helper ini menambahkan
// toleransi \s* ke SEMUA regex beranchor ^...$ yang sudah jadi,
// menutup celah itu di satu tempat untuk seluruh pemanggil clickText
// dan waitText, tanpa perlu mengubah setiap regex literal satu-satu.
function toleransiWhitespace(re) {
  if (!(re instanceof RegExp)) return re;
  const src = re.source;
  if (src.startsWith('^') && src.endsWith('$') && !src.endsWith('\\$')) {
    return new RegExp(`^\\s*${src.slice(1, -1)}\\s*$`, re.flags);
  }
  return re;
}

// PENTING (v0.10): locator.isVisible({timeout}) di Playwright TIDAK betul-betul
// menunggu — ia cuma memeriksa sekali secara instan, parameter timeout-nya
// tidak dipakai untuk menunggu elemen muncul. Akibatnya percobaan "tunggu
// sampai 3 detik" di v0.9 sebenarnya cuma cek sekali, sering kena momen
// halaman masih shimmer/skeleton (data Sekolah belum selesai di-fetch dari
// API) lalu langsung menyerah. Diganti dengan waitFor yang benar-benar polling.
// Menunggu manual dengan log progres berkala — supaya kalau tetap gagal,
// kita tahu PERSIS sudah berapa lama ditunggu (bukan cuma "gagal" di ujung
// tanpa info durasi), dan supaya waktu tunggu bisa jauh lebih panjang tanpa
// membuat log senyap selama itu.
async function tungguElemenHilang(page, locator, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await locator.isVisible({ timeout: 0 }).catch(() => false);
    if (!ok) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

async function tungguElemenMuncul(page, locator, timeoutMs, labelLog) {
  const start = Date.now();
  let nextLog = start + 3000;
  while (Date.now() - start < timeoutMs) {
    const ok = await locator.isVisible({ timeout: 0 }).catch(() => false);
    if (ok) {
      const detik = ((Date.now() - start) / 1000).toFixed(1);
      if (Date.now() - start > 1000) console.log(`  ✓ ${labelLog} muncul setelah ${detik} detik.`);
      return true;
    }
    if (Date.now() >= nextLog) {
      // v0.12: cetak juga count() saat ini di tiap checkpoint log (bukan cuma
      // di akhir kalau gagal total) — supaya kalau gagal lagi, kita bisa lihat
      // apakah elemen memang 0 terus dari awal, atau sempat >0 lalu hilang lagi
      // (indikasi komponen di-mount/unmount ulang oleh Vue), bukan cuma "gagal
      // di ujung tanpa jejak".
      const jumlahSaatIni = await locator.count().catch(() => -1);
      console.log(`  ...masih menunggu ${labelLog} (${Math.round((Date.now() - start) / 1000)} detik)... [count() saat ini = ${jumlahSaatIni}]`);
      nextLog += 3000;
    }
    await page.waitForTimeout(250);
  }
  // Pengecekan silang terakhir sebelum benar-benar menyerah: kalau elemen
  // TERNYATA ada di DOM (count>0) tapi isVisible() bilang tidak, itu artinya
  // masalahnya bukan soal loading — ada sesuatu (mis. isVisible salah baca,
  // atau elemen memang tersembunyi CSS-nya) yang perlu diselidiki beda arah.
  const jumlah = await locator.count().catch(() => -1);
  console.log(`  ✗ ${labelLog} tidak muncul setelah ${Math.round(timeoutMs / 1000)} detik ditunggu. (count() di DOM = ${jumlah})`);
  return false;
}

async function visible(locator, timeout = 1200) {
  try {
    await locator.waitFor({ state: 'visible', timeout });
    return true;
  } catch (_) {
    return false;
  }
}

// Field Sekolah memuat daftar sekolah dari API secara terpisah dari sisa
// halaman, jadi sempat tampil sebagai <div class="shimmer h-12"></div>
// (skeleton loading) sebelum wadah combobox asli (class "relative ...
// border-1 ...") benar-benar terpasang. Tunggu shimmer itu hilang dulu.
// Server SATUSEHAT bisa lambat — beri waktu tunggu panjang, bukan asumsi cepat.
async function tungguShimmerHilang(page, heading, timeoutMs = 60000) {
  const start = Date.now();
  let nextLog = start + 3000;
  while (Date.now() - start < timeoutMs) {
    const shimmer = heading.locator('xpath=following-sibling::div[1]//div[contains(@class,"shimmer")]');
    const adaShimmer = await shimmer.count().catch(() => 0);
    if (!adaShimmer) {
      const detik = ((Date.now() - start) / 1000).toFixed(1);
      if (Date.now() - start > 1000) console.log(`  ✓ shimmer Sekolah/Kelas hilang setelah ${detik} detik.`);
      return true;
    }
    if (Date.now() >= nextLog) {
      console.log(`  ...masih shimmer/loading (${Math.round((Date.now() - start) / 1000)} detik)...`);
      nextLog += 3000;
    }
    await page.waitForTimeout(300);
  }
  console.log(`  ✗ shimmer belum hilang setelah ${Math.round(timeoutMs / 1000)} detik ditunggu.`);
  return false;
}

// Jangkar: cari <div class="mb-2 font-semibold">Sekolah</div> (atau Kelas),
// lalu ambil sibling PERSIS setelahnya sebagai wadah combobox. Ini valid
// baik saat field masih placeholder ("Pilih sekolah") maupun saat sudah
// terisi nilai (span trigger sudah berganti teks), karena label section
// tidak pernah berubah.
//
// v0.13 — AKAR MASALAH SUDAH KETEMU & DIKONFIRMASI dari log run nyata:
// getByText berhasil INSTAN untuk Sekolah & Kelas, sedangkan selector
// class (div.mb-2.font-semibold + hasText regex) gagal 100% (count()=0
// penuh 90 detik, dua kali berturut-turut). Penyebabnya: markup asli
// persis "Sekolah <!---->" — ADA SPASI setelah kata "Sekolah" sebelum
// comment-node kosong bawaan Vue (<!---->, placeholder v-if/slot
// kosong). locator.filter({hasText: regex}) mencocokkan regex terhadap
// textContent MENTAH (tidak di-trim), jadi "Sekolah " (dengan spasi)
// tidak pernah cocok dengan anchor persis /^Sekolah$/i — gagal terus,
// bukan soal loading/timing. getByText(label, {exact:true}) menangani
// normalisasi whitespace ini dengan benar, jadi dijadikan JALUR UTAMA
// sekarang (bukan cadangan) supaya tidak buang 90 detik sia-sia per
// field sebelum baru mencoba jalur yang benar-benar berhasil.
// Selector class lama tetap disimpan sebagai fallback singkat (10 detik)
// untuk jaga-jaga kalau suatu saat getByText gagal karena alasan lain
// (mis. ada 2 teks "Sekolah" identik di halaman).
async function cariWadahCombobox(page, headingLabel, diag) {
  console.log(`Mencari label "${headingLabel}"...`);

  // v0.61: DIURUTKAN ULANG atas keluhan nyata (2026-09-12) — untuk
  // "Alamat Domisili", jalur ke-3 (prefix-match) SELALU yang akhirnya
  // berhasil (terbukti konsisten di puluhan run), tapi sebelumnya baru
  // dicoba SETELAH menunggu 30 detik (exact gagal) + 10 detik (fallback
  // class gagal) = 40 detik BUANG-BUANG WAKTU per pemanggilan, dan
  // dipanggil 2x per siswa (isiDataPendukung + modal Konfirmasi
  // Kehadiran) = ~80 detik percuma per siswa, dikali puluhan siswa per
  // run. Prefix-match juga tetap valid untuk heading POLOS tanpa
  // bintang (mis. "Sekolah"/"Kelas" — regex-nya mensyaratkan teks persis
  // habis di situ atau diikuti "*"), jadi aman dijadikan jalur PERTAMA
  // untuk SEMUA heading, dengan timeout yang jauh lebih pendek. Metode
  // lama (exact getByText, class mb-2) tetap disimpan sebagai fallback
  // kalau-kalau prefix-match gagal untuk kasus heading yang belum
  // pernah ditemui.
  const prefixRegex = new RegExp('^\\s*' + String(headingLabel).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(\\*|$)', 'i');
  let heading = page
    .locator('[class*="font-semibold"]')
    .filter({ hasText: prefixRegex })
    .first();
  let ketemu = await tungguElemenMuncul(page, heading, 8000, `label "${headingLabel}" (prefix-match)`);

  if (!ketemu) {
    console.log(`  Prefix-match belum ketemu — coba jalur cadangan exact getByText...`);
    const exactHeading = page.getByText(headingLabel, { exact: true }).first();
    ketemu = await tungguElemenMuncul(page, exactHeading, 8000, `label "${headingLabel}" (exact)`);
    if (ketemu) heading = exactHeading;
  }

  if (!ketemu) {
    console.log(`  Exact getByText juga gagal — coba jalur cadangan terakhir selector class mb-2...`);
    const fallbackHeading = page
      .locator('div.mb-2.font-semibold')
      .filter({ hasText: rxExact(headingLabel) })
      .first();
    ketemu = await tungguElemenMuncul(page, fallbackHeading, 5000, `label fallback "${headingLabel}"`);
    if (ketemu) heading = fallbackHeading;
  }

  if (!ketemu) {
    diag.labelDitemukan = false;
    return null;
  }
  diag.labelDitemukan = true;

  diag.shimmerHilang = await tungguShimmerHilang(page, heading, 25000);

  const wadah = heading.locator('xpath=following-sibling::div[1]').first();
  if (!(await tungguElemenMuncul(page, wadah, 5000, `wadah ${headingLabel}`))) {
    diag.wadahDitemukan = false;
    return null;
  }
  diag.wadahDitemukan = true;
  return wadah;
}

// v0.54: dump HTML nyata membuktikan trigger combobox "Alamat Domisili"
// (dan "Jenjang Pendidikan" di modal yang sama) TIDAK membungkus teksnya
// dalam <span class="line-clamp-2">, melainkan taruh teksnya LANGSUNG di
// dalam div.cursor-pointer itu sendiri (mis. "Pilih alamat domisili" atau
// "Kelas 9" langsung sebagai teks div, tanpa span pembungkus). Komponen
// Sekolah/Kelas di modal AWAL (Daftar Baru) memang pakai span.line-clamp-2
// (itulah kenapa fungsi lama hanya mengecek itu), tapi komponen combobox
// di modal "Isi data pendukung" ternyata beda markup. Tambahkan fallback:
// kalau span.line-clamp-2 tidak ada/tidak terlihat, baca teks div trigger
// itu sendiri langsung.
async function bacaTeksTrigger(wadah) {
  const span = wadah.locator('span.line-clamp-2').first();
  if (await visible(span, 500)) {
    return ((await span.innerText().catch(() => '')) || '').trim();
  }
  const trigger = wadah.locator('div.cursor-pointer').first();
  if (await visible(trigger, 500)) {
    return ((await trigger.innerText().catch(() => '')) || '').trim();
  }
  return '';
}

// v0.55: dump nyata (run batch 50 siswa, 2026-09-16 malam) membuktikan
// kegagalan "Dropdown Kelas tidak benar-benar terbuka" yang beruntun TANPA
// JEDA dari satu titik seterusnya (beda dari kasus Jenjang Pendidikan yang
// sporadis) disebabkan oleh DIALOG ERROR APLIKASI "Gagal memproses data"
// (tombol "Ok") yang muncul menutupi SELURUH halaman dan tidak pernah
// tertutup — kemungkinan besar kegagalan API SATUSEHAT setelah run
// panjang & beban paralel Sekolah+Dewasa. Dump HTML wadah combobox Kelas
// di baliknya terbukti NORMAL (trigger "Pilih kelas" utuh) — jadi bukan
// DOM-nya yang rusak. Klik force:true tetap gagal karena `force` hanya
// melewati pengecekan actionability Playwright sendiri (visible/stable),
// TIDAK mengubah ke elemen mana klik BROWSER sungguhan mendarat pada
// koordinat itu — kalau ada overlay modal di atas, klik tetap jatuh ke
// modal itu, bukan ke trigger di baliknya. Deteksi & tutup dulu modal ini
// sebelum (dan di setiap percobaan) mencoba buka combobox apapun.
async function tutupModalErrorJikaAda(page) {
  const dialog = page.getByText('Gagal memproses data', { exact: false }).first();
  if (!(await visible(dialog, 500))) return false;
  console.log('  ⚠ Modal error "Gagal memproses data" terdeteksi menutupi halaman — menutup dulu...');
  const tombolOk = page.getByRole('button', { name: /^ok$/i }).first();
  if (await visible(tombolOk, 1000)) {
    await tombolOk.click({ force: true }).catch(() => {});
  } else {
    await page.keyboard.press('Escape').catch(() => {});
  }
  await page.waitForTimeout(400);
  return true;
}

// Buka panel opsi dengan mengklik div trigger (yang membungkus span
// placeholder/nilai). Diverifikasi lewat munculnya panel <div class=
// "absolute ...">, BUKAN lewat fokus elemen (field trigger BUKAN input).
async function bukaCombobox(page, wadah, diag) {
  diag.modalErrorTerdeteksi = await tutupModalErrorJikaAda(page);

  const trigger = wadah.locator('div.cursor-pointer').first();
  diag.triggerDitemukan = await visible(trigger, 1500);

  const panel = wadah.locator('div.absolute').first();

  // Sudah terbuka dari sebelumnya (mis. sisa interaksi manual saat CAPTCHA)?
  if (await visible(panel, 400)) {
    diag.panelTerbuka = true;
    return panel;
  }

  for (let percobaan = 0; percobaan < 3; percobaan++) {
    // v0.55: cek ulang tiap percobaan — modal error bisa muncul PERSIS di
    // antara satu percobaan klik dengan berikutnya (mis. dipicu request API
    // lain yang jalan bersamaan di tab Dewasa).
    if (await tutupModalErrorJikaAda(page)) diag.modalErrorTerdeteksi = true;

    if (diag.triggerDitemukan) {
      await trigger.scrollIntoViewIfNeeded().catch(() => {});
      await trigger.click({ force: true }).catch(() => {});
    } else {
      // Trigger div spesifik tidak ketemu — klik wadah langsung sebagai fallback.
      await wadah.click({ force: true }).catch(() => {});
    }
    await page.waitForTimeout(350);
    if (await visible(panel, 1200)) {
      diag.panelTerbuka = true;
      return panel;
    }
  }

  diag.panelTerbuka = false;
  return null;
}

// Field pencarian di dalam panel adalah <input> SUNGGUHAN dan TERPISAH
// dari span trigger (lihat catatan struktur di atas) — bukan dobel
// fungsi seperti dugaan v0.8.
async function ketikFilterDiPanel(page, panel, teks, diag) {
  const input = panel.locator('input').first();
  diag.inputPencarian = await visible(input, 1200);
  if (!diag.inputPencarian) return false;

  const ketik = async (t) => {
    await input.click({ force: true }).catch(() => {});
    await input.fill('').catch(() => {});
    await input.type(String(t), { delay: 30 }).catch(async () => {
      await input.fill(String(t)).catch(() => {});
    });
    // Jaga-jaga andai framework butuh event input/change eksplisit selain type().
    await input.evaluate(el => {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }).catch(() => {});
    await page.waitForTimeout(600);
  };

  // v0.38: pencarian situs bisa lambat / kadang menampilkan "Data tidak
  // ditemukan" untuk teks penuh padahal diketik manual ("sdn 1 pag") ada.
  // Tunggu sampai ada opsi nyata (bukan pesan kosong) hingga 4 detik.
  const adaOpsi = async () => {
    const end = Date.now() + 4000;
    while (Date.now() < end) {
      const opsi = panel.locator('div.cursor-pointer');
      const n = await opsi.count().catch(() => 0);
      for (let i = 0; i < n; i++) {
        const el = opsi.nth(i);
        if (!(await visible(el, 150))) continue;
        const txt = ((await el.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
        if (txt && !/data tidak ditemukan/i.test(txt)) return true;
      }
      await page.waitForTimeout(300);
    }
    return false;
  };

  const penuh = String(teks).replace(/[\s\u00a0\u200b\u200c\u200d\ufeff]+/g, ' ').trim();
  const kandidat = [penuh];
  const pendek = penuh.slice(0, Math.max(6, Math.ceil(penuh.length * 0.6))).trim();
  if (pendek && pendek.length < penuh.length) kandidat.push(pendek);

  for (const t of kandidat) {
    await ketik(t);
    if (await adaOpsi()) {
      if (t !== penuh) console.log(`  ℹ Pencarian "${penuh}" kosong, memakai kata kunci lebih pendek "${t}".`);
      return true;
    }
    console.log(`  ℹ Pencarian "${t}" belum menampilkan opsi.`);
  }
  return true;
}

// Opsi berbentuk <div class="py-2 px-4 cursor-pointer ..."><div><div>NAMA</div></div></div>.
// v0.28: nama sekolah (atau opsi lain) di data impor kadang DITULIS
// BEDA dari yang tertulis persis di SATUSEHAT (singkatan, spasi, format
// "SMP Negeri" vs "SMPN", dst) — exact-match akan gagal walau kotak
// pencarian situs sendiri sudah benar menemukan & menyaring opsinya.
// Perbaikan: kalau hasil pencarian sudah tersaring jadi HANYA SATU
// opsi yang terlihat, percaya saja hasil itu (situsnya sendiri yang
// sudah mencocokkan) — tidak perlu dipaksa cocok persis lagi di sisi
// bot. Exact-match tetap WAJIB dipakai kalau opsi yang tersisa lebih
// dari satu, supaya tidak asal pilih kalau ada beberapa opsi mirip.
async function pilihOpsiDiPanel(page, panel, optionText, diag) {
  const exact = rxExact(optionText);
  const semuaOpsi = panel.locator('div.cursor-pointer');
  const totalTampil = await semuaOpsi.count();

  const opsiVisible = [];
  for (let i = 0; i < totalTampil; i++) {
    const el = semuaOpsi.nth(i);
    if (!(await visible(el, 300))) continue;
    const txt = ((await el.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (txt) opsiVisible.push({ el, txt });
  }

  const klik = async (el) => {
    await el.scrollIntoViewIfNeeded().catch(() => {});
    const box = await el.boundingBox().catch(() => null);
    if (box) {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2).catch(() => {});
    } else {
      await el.click({ force: true }).catch(() => {});
    }
    await page.waitForTimeout(450);
  };

  if (opsiVisible.length === 1) {
    if (!exact.test(opsiVisible[0].txt)) {
      console.log(`  ℹ Hasil pencarian cuma 1 opsi ("${opsiVisible[0].txt}"), beda penulisan dari data ("${optionText}") — dipakai karena sudah difilter oleh pencarian situs.`);
    }
    diag.optionDitemukan = true;
    await klik(opsiVisible[0].el);
    return true;
  }

  const cocokPersis = opsiVisible.find(o => exact.test(o.txt));
  if (cocokPersis) {
    diag.optionDitemukan = true;
    await klik(cocokPersis.el);
    return true;
  }

  if (opsiVisible.length > 1) {
    console.log(`  ❌ Ada ${opsiVisible.length} opsi untuk "${optionText}" tapi tidak ada yang cocok persis. Opsi tersedia: ${opsiVisible.slice(0, 8).map(o => o.txt).join(' | ')}`);
  }

  diag.optionDitemukan = false;
  return false;
}

async function verifikasiTerpilih(page, wadah, optionText, timeoutMs = 3000) {
  const exact = rxExact(optionText);
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const txt = await bacaTeksTrigger(wadah);
    if (txt && exact.test(txt)) return true;
    await page.waitForTimeout(200);
  }
  return false;
}

async function pilihDropdownUtamaTerbukti(page, headingLabel, optionText, label, patient = null) {
  // v0.38: rapikan spasi tersembunyi (NBSP, spasi ganda, zero-width) di nama yang diketik/dicocokkan.
  optionText = String(optionText == null ? '' : optionText).replace(/[\s\u00a0\u200b\u200c\u200d\ufeff]+/g, ' ').trim();
  const diag = {
    label, optionText,
    labelDitemukan: false, shimmerHilang: undefined, wadahDitemukan: false, triggerDitemukan: false,
    panelTerbuka: false, inputPencarian: false, optionDitemukan: false, terpilih: false
  };

  const wadah = await cariWadahCombobox(page, headingLabel, diag);
  if (!wadah) {
    console.log(`❌ Label/wadah dropdown ${label} tidak ditemukan di halaman.`);
    await kumpulkanDiagnostikHalaman(page, diag);
    await simpanDebugDropdown(page, `wadah-tidak-ada-${label}`, patient, null);
    cetakDiagnostik(label, diag);
    return false;
  }

  // Sudah terpilih dari sebelumnya (mis. lanjut siswa berikutnya dengan
  // sekolah yang sama)? Tidak usah buka panel lagi.
  if (await verifikasiTerpilih(page, wadah, optionText, 500)) {
    console.log(`✓ ${label} dipilih: ${optionText}`);
    return true;
  }

  const panel = await bukaCombobox(page, wadah, diag);
  if (!panel) {
    console.log(`❌ Dropdown ${label} tidak benar-benar terbuka (panel tidak muncul setelah diklik).`);
    await kumpulkanDiagnostikHalaman(page, diag);
    await simpanDebugDropdown(page, `dropdown-tidak-terbuka-${label}`, patient, wadah);
    cetakDiagnostik(label, diag);
    return false;
  }
  console.log(`✓ Dropdown ${label} terbuka`);

  await ketikFilterDiPanel(page, panel, optionText, diag);

  const pilih = await pilihOpsiDiPanel(page, panel, optionText, diag);
  if (!pilih) {
    console.log(`❌ Opsi ${label} "${optionText}" tidak ditemukan di panel (sudah dicoba mengetik filter).`);
    await kumpulkanDiagnostikHalaman(page, diag);
    await simpanDebugDropdown(page, `opsi-gagal-${label}`, patient, panel);
    cetakDiagnostik(label, diag);
    return false;
  }

  const terpilih = await verifikasiTerpilih(page, wadah, optionText, 2500);
  diag.terpilih = terpilih;
  if (!terpilih) {
    console.log(`❌ Opsi ${label} "${optionText}" sudah diklik tapi belum terverifikasi terpilih.`);
    await kumpulkanDiagnostikHalaman(page, diag);
    await simpanDebugDropdown(page, `verifikasi-gagal-${label}`, patient, wadah);
    cetakDiagnostik(label, diag);
    return false;
  }

  console.log(`✓ ${label} dipilih: ${optionText}`);
  return true;
}

async function clickText(page, text, timeout = 2200) {
  const re = toleransiWhitespace(text instanceof RegExp ? text : rxExact(text));
  const candidates = [
    page.getByRole('button', { name: re }).first(),
    page.getByText(re).last(),
    page.locator('button, a, div, span').filter({ hasText: re }).last()
  ];
  for (const el of candidates) {
    if (await visible(el, timeout)) {
      await el.scrollIntoViewIfNeeded().catch(() => {});
      await el.click({ force: true }).catch(() => {});
      return true;
    }
  }
  return false;
}

async function waitText(page, text, timeout = 8000) {
  const re = toleransiWhitespace(text instanceof RegExp ? text : new RegExp(text, 'i'));
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await visible(page.getByText(re).first(), 350)) return true;
    await page.waitForTimeout(250);
  }
  return false;
}

async function modalTextAround(page, titleRegex) {
  // v0.37: dulu pakai .first() — kalau ada LEBIH DARI SATU elemen yang
  // cocok dengan titleRegex di DOM (mis. instance modal LAMA yang sudah
  // ditutup tapi node-nya masih tertinggal, plus instance BARU yang
  // sedang benar2 terbuka), .first() bisa kena yang lama (tersembunyi)
  // duluan, gagal, lalu FUNGSI INI MENYERAH TOTAL walau modal yang
  // sebenarnya SEDANG terbuka. Sekarang: cari dari BELAKANG (instance
  // terbaru biasanya di-append terakhir oleh Vue) dan ambil yang
  // benar2 visible() saat ini — bukan asumsi urutan DOM.
  const kandidat = page.getByText(titleRegex);
  const n = await kandidat.count();
  let title = null;
  for (let i = n - 1; i >= 0; i--) {
    if (await visible(kandidat.nth(i), 200)) { title = kandidat.nth(i); break; }
  }
  if (!title) return '';
  const xps = [
    'xpath=ancestor::*[@role="dialog"][1]',
    'xpath=ancestor::div[contains(@class,"fixed")][1]',
    'xpath=ancestor::div[contains(@class,"modal")][1]',
    'xpath=ancestor::div[1]'
  ];
  for (const xp of xps) {
    try {
      const box = title.locator(xp).first();
      if ((await box.count()) && await visible(box, 250)) {
        return (await box.innerText().catch(() => '')) || '';
      }
    } catch (_) {}
  }
  return (await page.locator('body').innerText().catch(() => '')) || '';
}

function ticketFromText(text) {
  const m = String(text || '').match(/No\.\s*Tiket\s*:\s*([A-Z0-9-]+)/i);
  return m ? m[1].toUpperCase() : '';
}

// ---- Ketahanan (v0.60): halaman error server, sesi habis, dan pemulihan awal-proses ----
const SESI_LOGIN_RX = /\/auth\/login/i;
async function halamanRusakDaftar(page) {
  try {
    if (!page || page.isClosed()) return false;
    if (/^chrome-error:/i.test(page.url())) return true;
    return await page.evaluate(() => {
      const t = String((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim();
      return t.length < 300 && /service unavailable|bad gateway|gateway time-?out|temporarily unavailable|too many requests|\b50[234]\b|this site can.t be reached|err_[a-z_]+/i.test(t);
    });
  } catch (_) { return false; }
}
// Halaman error / kosong terus -> muat ulang segera (maks 4x).
async function pulihkanHalamanRusak(page) {
  for (let i = 1; i <= 4; i++) {
    if (!(await halamanRusakDaftar(page))) return true;
    console.log(`  ↻ Halaman error (Service Unavailable/gagal muat), muat ulang ${i}/4...`);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(800 * i).catch(() => {});
  }
  return !(await halamanRusakDaftar(page));
}
async function tungguLoginUlang(page) {
  console.log('\n##################################################');
  console.log('# SESI LOGIN HABIS. Bot berhenti sebentar.');
  console.log('# LOGIN ULANG di jendela ini (isi CAPTCHA lalu klik Masuk). Bot lanjut sendiri dan mengulang siswa ini.');
  console.log('##################################################\n');
  const main = require('./main_pendaftaran_sekolah');
  await main.pastikanLogin(page);
}
const GAGAL_AWAL_RX = /Route CKG Sekolah|Sekolah gagal dipilih|Kelas gagal dipilih|Filter NIK gagal|NIK gagal dicari|Tombol Daftar Baru tidak ditemukan|Formulir Pendaftaran tidak muncul/i;

async function gotoRoute(page) {
  // v0.29: kalau siswa SEBELUMNYA gagal di tengah proses (mis. modal
  // "Formulir Pendaftaran" masih terbuka saat error dilempar), blok
  // "sudah di route ini, tidak reload" di bawah dulu MEMBIARKAN modal
  // lama itu tetap menutupi layar untuk siswa berikutnya — efek
  // berantai: siswa2 setelahnya bisa pilih Sekolah/Kelas (dropdown itu
  // ada di halaman belakang, masih bisa diklik), tapi "Cek NIK"/tombol
  // lain di form BARU tidak ketemu karena ketutup/tertumpuk form lama.
  // Sekarang SETIAP kali fungsi ini dipanggil (yaitu di awal proses
  // tiap siswa), dicek dulu ada modal "Formulir Pendaftaran" tersisa
  // atau tidak, dan dibersihkan SEBELUM lanjut — baik lewat rute cepat
  // (tidak reload) maupun rute goto biasa.
  await pulihkanHalamanRusak(page);
  await tutupModalTersisa(page);

  if (/ckg-pendaftaran-anak-sekolah/i.test(page.url())) {
    console.log('  (sudah di halaman CKG Sekolah — tidak reload ulang)');
    await bangunkanHalaman(page);
    return true;
  }
  await page.goto(ROUTE, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(900);
  await bangunkanHalaman(page);
  return /ckg-pendaftaran-anak-sekolah/i.test(page.url());
}

// Membersihkan modal "Formulir Pendaftaran" yang mungkin tertinggal
// terbuka dari kegagalan siswa sebelumnya (lihat catatan di gotoRoute
// di atas). Tidak melakukan apa2 kalau memang tidak ada modal terbuka
// (jalur cepat/aman untuk kasus normal — tidak menambah waktu proses).
//
// v0.39: bukti nyata (screenshot debug "tahun-gagal-...") menunjukkan
// modal SUB-POPUP "Data Peserta ditemukan" bisa tertinggal terbuka
// MENUTUPI form baru (tepat di atas kalender tanggal lahir, membuat
// "tombol navigasi dekade tidak ditemukan" — padahal kalendernya
// sendiri tidak bermasalah, cuma TERTUTUP modal ini) — dan deteksi
// lama (hanya cek teks "Formulir Pendaftaran") TIDAK menangkapnya di
// awal proses siswa berikutnya. Sekarang cek beberapa sinyal modal
// leftover sekaligus, bukan cuma satu.
async function tutupModalTersisa(page) {
  const sinyalModal = [
    /Formulir Pendaftaran/i,
    /Data Peserta ditemukan/i,
    /Individu sudah menerima layanan/i
  ];
  const adaModal = async () => {
    for (const rx of sinyalModal) {
      if (await visible(page.getByText(rx).first(), 400)) return true;
    }
    return false;
  };
  if (!(await adaModal())) return;

  console.log('  ⚠ Modal "Formulir Pendaftaran" tersisa dari kegagalan sebelumnya — membersihkan dulu...');

  for (let percobaan = 0; percobaan < 3; percobaan++) {
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
    if (!(await adaModal())) { console.log('  ✓ Modal berhasil ditutup (Escape).'); return; }

    for (const sel of ['button:has-text("Batal")', 'button:has-text("Kembali")', '[aria-label="close" i]', '[aria-label="Tutup" i]']) {
      try {
        const el = page.locator(sel).last();
        if (await visible(el, 300)) {
          await el.click({ force: true }).catch(() => {});
          await page.waitForTimeout(400);
          if (!(await adaModal())) { console.log('  ✓ Modal berhasil ditutup.'); return; }
        }
      } catch (_) {}
    }
  }

  if (await adaModal()) {
    console.log('  ⚠ Modal masih terbuka setelah beberapa percobaan — reload halaman penuh sebagai pemulihan terakhir.');
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(900);
  }
}

// Sebagian komponen Nuxt baru benar-benar "hidup" (event listener terpasang,
// mulai fetch data) setelah ada interaksi pengguna pertama di halaman
// (hydrate-on-interaction). Klik ringan di area netral (judul halaman, bukan
// tombol apa pun) supaya nudge ini terjadi lebih awal, sebelum mulai mencari
// label Sekolah/Kelas.
//
// v0.12 — PERBAIKAN PENTING: versi lama mengklik KOORDINAT PIKSEL TETAP
// (220, 160) tanpa tahu elemen apa yang sebenarnya ada di titik itu. Saat
// sidebar masih shimmer, titik itu memang kosong/netral. Tapi begitu sidebar
// selesai loading, (220, 160) jatuh nyaris tepat di menu "CKG Umum" — sebuah
// tombol accordion sungguhan (aria-controls="dropdown-content") yang men-
// TOGGLE submenu. Kalau klik ini kena di saat yang salah (mis. run kedua/
// ketiga saat halaman sudah lebih siap), ia bisa membuka/menutup accordion
// sidebar yang salah, memicu re-render layout yang TIDAK PERLU tepat saat
// panel "Cari/Daftarkan Individu" sedang dicari — kandidat kuat penyebab
// label "Sekolah" tampak ada di screenshot/dump akhir, tapi count() Playwright
// melaporkan 0 terus selama polling.
// Sekarang klik diarahkan ke elemen NYATA lewat locator teks judul halaman
// ("Cari/Daftarkan Individu"), yang letaknya jelas di luar sidebar — kalau
// itu belum ada, baru fallback ke titik piksel lama sebagai upaya terakhir.
async function bangunkanHalaman(page) {
  try {
    const judul = page.getByText('Cari/Daftarkan Individu').first();
    const judulAda = await judul.isVisible({ timeout: 0 }).catch(() => false);
    if (judulAda) {
      await judul.click({ timeout: 2000, force: true }).catch(() => {});
    } else {
      await page.mouse.move(220, 160);
      await page.mouse.click(220, 160);
    }
    await page.waitForTimeout(400);
    // Beri jeda tambahan untuk request async yang mungkin dipicu oleh nudge
    // ini (mis. fetch daftar sekolah) sebelum mulai polling label.
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  } catch (_) {}
}

async function pilihSekolahUtama(page, sekolah, patient = null) {
  return pilihDropdownUtamaTerbukti(page, 'Sekolah', sekolah, 'Sekolah', patient);
}

async function pilihKelasUtama(page, kelas, patient = null) {
  await page.waitForTimeout(500); // cascading setelah sekolah
  return pilihDropdownUtamaTerbukti(page, 'Kelas', kelas, 'Kelas', patient);
}


async function pilihFilterNik(page) {
  const current = page.getByText(/^(Nomor Tiket|NIK)$/i).first();
  if (await visible(current, 1500)) {
    const txt = ((await current.innerText().catch(() => '')) || '').trim();
    if (/^NIK$/i.test(txt)) return true;
    await current.click({ force: true });
    await page.waitForTimeout(250);
  }
  const nik = page.getByText(/^NIK$/i).last();
  if (!(await visible(nik, 1800))) return false;
  await nik.click({ force: true });
  await page.waitForTimeout(250);
  return true;
}

async function cariNikUtama(page, nik) {
  const inputs = page.locator('input[type="text"], input[type="search"]');
  const n = await inputs.count();
  for (let i = n - 1; i >= 0; i--) {
    const el = inputs.nth(i);
    if (!(await visible(el, 200))) continue;
    const ph = ((await el.getAttribute('placeholder')) || '').toLowerCase();
    if (!/tiket|nik|nama|masukkan/.test(ph)) continue;
    await el.fill(String(nik));
    await el.press('Enter').catch(() => {});
    await page.waitForTimeout(900);
    return true;
  }
  return false;
}

async function rowHasil(page, patient) {
  const rows = page.locator('tbody tr');
  const n = await rows.count();
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    if (!(await visible(row, 150))) continue;
    const text = ((await row.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (!text || /Silahkan lakukan filter/i.test(text)) continue;
    if (patient.nama && text.toLowerCase().includes(patient.nama.toLowerCase())) return row;
    if (/Konfirmasi Hadir|Sudah Hadir/i.test(text)) return row;
  }
  return null;
}

async function clickDaftarBaru(page) {
  return clickText(page, /^\+?\s*Daftar Baru$/i, 2500);
}

async function bacaPopupSudahDiperiksa(page) {
  // v0.37: sama seperti modalTextAround — cari instance yang benar2
  // visible saat ini, bukan cuma .first() yang bisa kena node lama.
  const kandidat = page.getByText(/Individu sudah menerima layanan/i);
  const n = await kandidat.count();
  let ketemu = false;
  for (let i = n - 1; i >= 0; i--) {
    if (await visible(kandidat.nth(i), 200)) { ketemu = true; break; }
  }
  if (!ketemu) return null;
  const teksModal = await modalTextAround(page, /Individu sudah menerima layanan/i).catch(() => '');
  const mPuskesmas = teksModal.match(/Puskesmas pemeriksa:\s*([^\n]+)/i);
  const mTanggal = teksModal.match(/Tanggal pemeriksaan:\s*([^\n]+)/i);
  const mLayanan = teksModal.match(/Layanan:\s*([^\n]+)/i);
  return {
    puskesmas: mPuskesmas ? mPuskesmas[1].trim() : '',
    tanggal: mTanggal ? mTanggal[1].trim() : '',
    layanan: mLayanan ? mLayanan[1].trim() : ''
  };
}

function statusSudahDiperiksa(puskesmas) {
  return /pagerageung/i.test(puskesmas || '') ? 'SUDAH_DIPERIKSA_PAGERAGEUNG' : 'SUDAH_DIPERIKSA_PUSKESMAS_LAIN';
}

function keteranganSudahDiperiksa(info) {
  return `Individu sudah menerima layanan — Puskesmas: ${info.puskesmas || '(tidak terbaca)'}${info.tanggal ? `, ${info.tanggal}` : ''}${info.layanan ? `, ${info.layanan}` : ''}`;
}

// v0.37: popup "Individu sudah menerima layanan" terbukti dari
// screenshot nyata bisa muncul di WAKTU YANG BERBEDA-BEDA — kadang
// sebelum tanggal lahir sempat diisi sama sekali, kadang setelah
// tanggal lahir selesai dipilih. Ini kemungkinan pengecekan async di
// belakang layar oleh SATUSEHAT begitu Nama+NIK (atau Nama+Tanggal
// Lahir) cukup lengkap untuk dicocokkan — TIDAK terikat ke satu
// langkah tertentu di form. Makanya deteksi 1-2 checkpoint saja
// (setelah Selanjutnya) tidak cukup. SudahDiperiksaSignal ini dilempar
// dari titik manapun sepanjang fillManual/isiDataPendukung yang
// memanggil jagaSudahDiperiksa(), lalu ditangkap SEKALI di
// processStudent supaya penanganannya konsisten di satu tempat.
class SudahDiperiksaSignal extends Error {
  constructor(info) {
    super('SUDAH_DIPERIKSA_SIGNAL');
    this.info = info;
  }
}

async function jagaSudahDiperiksa(page) {
  const sd = await bacaPopupSudahDiperiksa(page);
  if (sd) throw new SudahDiperiksaSignal(sd);
}

async function formNikCek(page, nik, patient) {
  if (!(await waitText(page, /Formulir Pendaftaran/i, 9000))) {
    await simpanDebugDropdown(page, 'formulir-pendaftaran-tidak-muncul', patient, null);
    return { kind: 'error', message: 'Formulir Pendaftaran tidak muncul' };
  }

  const fields = page.locator('input[name="NIK"], input[placeholder*="NIK" i]');
  let field = null;
  const n = await fields.count();
  for (let i = n - 1; i >= 0; i--) {
    const el = fields.nth(i);
    if (await visible(el, 250)) { field = el; break; }
  }
  if (!field) return { kind: 'error', message: 'Field NIK pada form tidak ditemukan' };
  await field.fill(String(nik));
  await page.waitForTimeout(150);

  if (!(await clickText(page, /^Cek NIK$/i, 2200))) return { kind: 'error', message: 'Tombol Cek NIK tidak ditemukan' };

  const end = Date.now() + 8500;
  while (Date.now() < end) {
    if (await visible(page.getByText(/Data Peserta ditemukan/i).first(), 250)) return { kind: 'found' };
    if (await visible(page.getByText(/Data Tidak Ditemukan/i).first(), 250)) return { kind: 'not_found' };
    // v0.35/v0.36: popup "Individu sudah menerima layanan" bisa muncul
    // di sini (jaga2) MAUPUN — berdasarkan run nyata — lebih sering
    // muncul belakangan, setelah tahap "Selanjutnya" di
    // validasiIdentitas(). Dicek di kedua tempat dengan helper yang
    // sama supaya tidak ada celah lagi.
    const sd = await bacaPopupSudahDiperiksa(page);
    if (sd) return { kind: 'sudah_diperiksa', ...sd };
    await page.waitForTimeout(250);
  }
  return { kind: 'error', message: 'Hasil Cek NIK tidak muncul' };
}

async function klikGunakanData(page) {
  // v0.39: clickText() mengembalikan true walau klik TIDAK benar2 kena
  // (error klik ditelan). Akibatnya popup "Data Peserta ditemukan" tetap
  // terbuka, bot lanjut ke langkah berikutnya, menunggu ~20 detik, lalu
  // gagal dan pindah ke siswa lain. Sekarang: klik, lalu PASTIKAN popup
  // benar2 hilang; kalau belum, coba cara klik lain (maks 4 percobaan).
  const popupAda = async (ms = 300) => visible(page.getByText(/Data Peserta ditemukan/i).first(), ms);
  const cariTombol = async () => {
    const kandidat = [
      page.getByRole('button', { name: /^\s*Gunakan Data\s*$/i }).last(),
      page.locator('button').filter({ hasText: /^\s*Gunakan Data\s*$/i }).last(),
      page.getByText(/^\s*Gunakan Data\s*$/i).last()
    ];
    for (const el of kandidat) {
      if (await visible(el, 1500)) return el;
    }
    return null;
  };
  const hilang = async () => {
    const end = Date.now() + 3500;
    while (Date.now() < end) {
      if (!(await popupAda(250))) return true;
      await page.waitForTimeout(250);
    }
    return false;
  };

  for (let percobaan = 1; percobaan <= 4; percobaan++) {
    const tombol = await cariTombol();
    if (!tombol) {
      if (!(await popupAda(400))) return true; // popup sudah tidak ada
      await page.waitForTimeout(500);
      continue;
    }
    await tombol.scrollIntoViewIfNeeded().catch(() => {});
    if (percobaan === 1) {
      await tombol.click({ force: true, timeout: 3000 }).catch(() => {});
    } else if (percobaan === 2) {
      const box = await tombol.boundingBox().catch(() => null);
      if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2).catch(() => {});
    } else if (percobaan === 3) {
      await tombol.evaluate(el => el.click()).catch(() => {});
    } else {
      await tombol.focus().catch(() => {});
      await page.keyboard.press('Enter').catch(() => {});
    }
    if (await hilang()) {
      console.log(`  ✓ Gunakan Data diklik (percobaan ${percobaan}), popup tertutup.`);
      await page.waitForTimeout(700);
      return true;
    }
    console.log(`  ⚠ Gunakan Data percobaan ${percobaan}/4: popup masih terbuka, coba cara klik lain...`);
  }
  return false;
}

// v0.40: setelah "Gunakan Data" (diklik bot ATAU manual), bot dulu langsung
// memanggil validasiIdentitas() tanpa melihat isi form: form tidak di-scroll
// ke bawah, dan kalau Data Wali kosong tombol "Selanjutnya" tetap disabled
// sehingga bot "diam" tanpa tahu langkah berikutnya. Sekarang: scroll ke
// bawah, tunggu "Selanjutnya" aktif, dan bila belum aktif isi Data Wali dari
// PUSAKA (kalau ada), baru lanjut.
async function selanjutnyaDisabled(page) {
  const re = toleransiWhitespace(rxExact('Selanjutnya'));
  const el = page.locator('button, a, div, span').filter({ hasText: re }).last();
  if (!(await visible(el, 1500))) return null;
  const cls = (await el.getAttribute('class').catch(() => '')) || '';
  return /cursor-not-allowed|bg-disabled/.test(cls);
}

async function scrollFormKeBawah(page) {
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('End').catch(() => {});
    await page.mouse.wheel(0, 4000).catch(() => {});
    await page.waitForTimeout(300);
  }
}

async function lanjutkanSetelahGunakanData(page, patient) {
  await page.waitForTimeout(800);
  console.log('  ℹ Setelah Gunakan Data: scroll ke bawah dan periksa kelengkapan form...');
  await scrollFormKeBawah(page);

  let dis = await selanjutnyaDisabled(page);
  const mulai = Date.now();
  while (dis === true && Date.now() - mulai < 3000) {
    await page.waitForTimeout(300);
    dis = await selanjutnyaDisabled(page);
  }

  if (dis === true) {
    if (patient && patient.wali_nik) {
      console.log('  ℹ Tombol Selanjutnya belum aktif — Data Wali kemungkinan kosong, mengisi dari PUSAKA...');
      const wali = await isiDataWaliDariPusaka(page, patient);
      if (wali.ok) console.log('  ✓ Data Wali dari PUSAKA terisi.');
      else console.log(`  ⚠ Data Wali dari PUSAKA gagal diisi: ${wali.message}`);
      await scrollFormKeBawah(page);
    } else {
      console.log('  ⚠ Tombol Selanjutnya belum aktif dan data wali PUSAKA tidak tersedia — lanjut apa adanya.');
    }
  } else {
    console.log('  ✓ Form lengkap, tombol Selanjutnya aktif.');
  }
}

// v0.41: popup "Individu sudah menerima layanan" punya 2 tombol. "Kembali"
// hanya menutup popup dan MENINGGALKAN Formulir Pendaftaran terbuka, sehingga
// siswa berikutnya ikut macet. "Cari Individu" menutup popup sekaligus form
// dan kembali ke halaman pencarian — itu yang dipakai sekarang. "Kembali"
// hanya cadangan kalau "Cari Individu" tidak berhasil menutup popup.
async function tutupPopupSudahDiperiksa(page) {
  const popupAda = async (ms = 500) => visible(page.getByText(/Individu sudah menerima layanan/i).first(), ms);
  if (await clickText(page, /^Cari Individu$/i, 2500)) {
    await page.waitForTimeout(800);
    if (!(await popupAda(600))) {
      console.log('  ✓ Popup ditutup lewat "Cari Individu" — lanjut ke peserta berikutnya.');
      return true;
    }
  }
  console.log('  ⚠ "Cari Individu" tidak menutup popup — memakai "Kembali" lalu membersihkan form tersisa...');
  await clickText(page, /^Kembali$/i, 1800).catch(() => {});
  await page.waitForTimeout(400);
  await tutupModalTersisa(page).catch(() => {});
  return false;
}

function parseYmd(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

// ================================================================
// TANGGAL LAHIR — PERBAIKAN v0.14 (dikonfirmasi lewat screenshot run
// gagal 2026-09-04): begitu trigger "Pilih tanggal lahir" diklik,
// panel LANGSUNG terbuka dalam mode grid TAHUN/dekade (header
// "2020 ~ 2029" dengan tombol "<<" / ">>" di kiri-kanan, tahun berjalan
// disorot teal) — BUKAN tampilan hari dengan tombol "tahun berjalan"
// yang bisa diklik seperti asumsi lama (button.mx-btn-current-year,
// class .mx-calendar). Karena tombol itu tak pernah ada di panel ini,
// kode lama langsung lompat mencari sel HARI padahal panel masih di
// mode TAHUN — selalu gagal ("Tanggal lahir gagal dipilih"), persis
// seperti dugaan: "urutannya seharusnya dicari dulu tahunnya, baru
// bulannya, baru tanggal".
//
// Perbaikan: pilihTahunDiPanel() mengetik ulang urutan itu secara
// eksplisit — cari langsung teks tahun target di panel yang SEDANG
// terbuka; kalau tidak ada di rentang dekade yang tampil, baca header
// "XXXX ~ XXXX", tentukan arah, lalu klik "<<"/">>" berulang sampai
// tahun target masuk rentang (murid sekolah lahir jauh sebelum
// 2020-2029, jadi hampir selalu perlu beberapa kali "<<"). Tombol
// mx-btn-current-year lama TETAP dicoba dulu (tidak dihapus) untuk
// jaga-jaga kalau di form lain panel masih mulai dari tampilan hari.
// ================================================================

const DEBUG_DIR_TANGGAL = path.join(process.cwd(), 'debug-tanggal-lahir');

async function simpanDebugTanggalLahir(page, patient, tahap) {
  try {
    fs.mkdirSync(DEBUG_DIR_TANGGAL, { recursive: true });
    const nik = patient && patient.nik ? String(patient.nik).replace(/[^\w-]/g, '') : 'unknown';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const base = `${tahap}-${nik}-${stamp}`;
    await page.screenshot({ path: path.join(DEBUG_DIR_TANGGAL, `${base}.png`), fullPage: false }).catch(() => {});
    const html = await page.locator('body').evaluate(el => el.outerHTML).catch(() => '');
    fs.writeFileSync(path.join(DEBUG_DIR_TANGGAL, `${base}.html`), html || '(HTML kosong / gagal diambil)');
    console.log(`  Debug tanggal lahir disimpan: ${base} (.png/.html)`);
  } catch (_) {}
}

// ================================================================
// PANEL TAHUN — PERBAIKAN v0.27 BERDASARKAN DUMP HTML ASLI
// ================================================================
// Dump HTML mengonfirmasi ini library mx-datepicker (vue2-datepicker)
// dengan class CSS yang jelas & stabil:
//   <button class="mx-btn mx-btn-icon-double-left">  <- mundur dekade
//   <button class="mx-btn mx-btn-icon-double-right"> <- maju dekade
//   <span class="mx-calendar-header-label">
//     <span>2020</span><span class="mx-calendar-decade-separator"></span><span>2029</span>
//   </span>
//   <td class="cell" data-year="2020"><div>2020</div></td>
// AKAR MASALAH v0.15: karakter "~" yang terlihat di layar TERNYATA
// bukan teks asli — <span class="mx-calendar-decade-separator"> KOSONG
// (pemisahnya kemungkinan besar dirender lewat CSS ::before/::after),
// jadi textContent gabungannya cuma "20202029" TANPA "~" — regex
// /\d{4}\s*~\s*\d{4}/ tidak akan PERNAH cocok, sehingga headerRange
// selalu gagal ditemukan dan navigasi dekade dianggap "tombolnya tidak
// ada" padahal tombolnya ADA, cuma caranya mendeteksi rentang yang
// salah dari awal.
// Perbaikan: pakai selector class asli mx-datepicker langsung (jauh
// lebih presisi & stabil daripada menebak teks) — baca DUA angka tahun
// dari dua <span> terpisah di dalam header-label (bukan gabungan
// teksnya), klik tombol prev/next lewat class-nya, dan pilih tahun
// langsung lewat atribut data-year (tidak perlu cocok teks sama sekali).
// Jalur generik lama (v0.15, berbasis posisi sibling) TETAP disimpan
// sebagai fallback kalau suatu saat markup mx-datepicker ini berubah.
async function bacaRentangDekadeMx(page) {
  const label = page.locator('.mx-calendar-panel-year .mx-calendar-header-label').last();
  if (!(await visible(label, 500))) return null;
  const spans = label.locator('span');
  const n = await spans.count().catch(() => 0);
  const angka = [];
  for (let i = 0; i < n; i++) {
    const t = ((await spans.nth(i).innerText().catch(() => '')) || '').trim();
    if (/^\d{4}$/.test(t)) angka.push(Number(t));
  }
  if (angka.length < 2) return null;
  return { awal: Math.min(...angka), akhir: Math.max(...angka) };
}

async function klikNavigasiDekadeMx(page, arah) {
  const sel = arah === 'next' ? 'button.mx-btn-icon-double-right' : 'button.mx-btn-icon-double-left';
  const tombol = page.locator(sel).last();
  if (!(await visible(tombol, 700))) return false;
  await tombol.click({ force: true }).catch(() => {});
  return true;
}

// Jalur generik lama (v0.15) — jaga2 kalau markup mx-datepicker berubah.
async function bacaRentangDekade(page) {
  const headerRange = page.getByText(/^\s*\d{4}\s*~\s*\d{4}\s*$/).last();
  if (!(await visible(headerRange, 600))) return null;
  const teks = ((await headerRange.innerText().catch(() => '')) || '').trim();
  const m = teks.match(/(\d{4})\s*~\s*(\d{4})/);
  if (!m) return null;
  return { awal: Number(m[1]), akhir: Number(m[2]) };
}

async function klikNavigasiDekadeGenerik(page, arah) {
  const headerRange = page.getByText(/^\s*\d{4}\s*~\s*\d{4}\s*$/).last();
  if (!(await visible(headerRange, 600))) return false;
  const hasil = await headerRange.evaluate((el, arahParam) => {
    const row = el.parentElement;
    if (!row) return false;
    const anak = Array.from(row.children).filter(c => c !== el);
    if (!anak.length) return false;
    anak.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    const target = arahParam === 'next' ? anak[anak.length - 1] : anak[0];
    if (!target) return false;
    target.click();
    return true;
  }, arah).catch(() => false);
  return hasil;
}

async function klikNavigasiDekade(page, arah) {
  if (await klikNavigasiDekadeMx(page, arah)) return true;
  return klikNavigasiDekadeGenerik(page, arah);
}

async function bacaRentangDekadeGabungan(page) {
  return (await bacaRentangDekadeMx(page)) || (await bacaRentangDekade(page));
}

// Panel bisa langsung dalam mode grid tahun (tanpa perlu klik tombol
// "tahun berjalan" dulu). Coba dulu klik LANGSUNG lewat data-year (jauh
// lebih presisi, tidak butuh teks yang cocok sama sekali); baru fallback
// ke cocokkan teks kalau atribut data-year ternyata tidak ada. Kalau
// belum ada di rentang dekade yang tampil, navigasi mundur/maju dulu.
async function pilihTahunDiPanel(page, targetYear) {
  let rentangTerakhir = null;
  for (let percobaan = 0; percobaan < 25; percobaan++) {
    const cellDataYear = page.locator(`td.cell[data-year="${targetYear}"]`).last();
    if (await visible(cellDataYear, 350)) {
      await cellDataYear.click({ force: true });
      await page.waitForTimeout(350);
      return true;
    }
    const yearOptTeks = page.getByText(rxExact(String(targetYear))).last();
    if (await visible(yearOptTeks, 200)) {
      await yearOptTeks.click({ force: true });
      await page.waitForTimeout(350);
      return true;
    }

    const rentang = await bacaRentangDekadeGabungan(page);
    if (rentang) console.log(`  ...tahun ${targetYear} belum di rentang ${rentang.awal}~${rentang.akhir}, geser...`);

    if (rentang && rentangTerakhir && rentang.awal === rentangTerakhir.awal) {
      console.log('  ❌ Rentang dekade tidak bergeser setelah klik navigasi sebelumnya — dihentikan.');
      return false;
    }
    rentangTerakhir = rentang;

    const arah = rentang && targetYear < rentang.awal ? 'prev' : 'next';
    const klikOk = await klikNavigasiDekade(page, arah);
    if (!klikOk) {
      console.log('  ❌ Tombol navigasi dekade (mundur/maju) tidak ditemukan.');
      return false;
    }
    await page.waitForTimeout(320);
  }

  return false;
}

async function isiTanggalLahir(page, ymd, patient) {
  const d = parseYmd(ymd);
  if (!d) return false;

  // Coba input native terlebih dulu jika tersedia.
  const nativeCandidates = page.locator('input[type="date"], input[placeholder*="tanggal lahir" i]');
  const nc = await nativeCandidates.count();
  for (let i = nc - 1; i >= 0; i--) {
    const el = nativeCandidates.nth(i);
    if (!(await visible(el, 150))) continue;
    const readonly = await el.getAttribute('readonly');
    if (readonly === null) {
      const type = ((await el.getAttribute('type')) || '').toLowerCase();
      const value = type === 'date' ? ymd : `${String(d.day).padStart(2,'0')}/${String(d.month).padStart(2,'0')}/${d.year}`;
      await el.fill(value).catch(() => {});
      const after = (await el.inputValue().catch(() => '')) || '';
      if (after) return true;
    }
  }

  const trigger = page.locator('div.mx-input-wrapper, div.form-input, input[placeholder*="tanggal lahir" i]')
    .filter({ hasText: /Pilih tanggal lahir/i })
    .first();
  let klikTarget = trigger;
  let triggerOk = await visible(trigger, 2000);
  if (!triggerOk) {
    // Trigger mungkin berupa <input> beneran dengan atribut placeholder
    // (bukan teks span), jadi filter({hasText}) di atas tidak akan cocok.
    const inputTrigger = page.locator('input[placeholder*="tanggal lahir" i]').first();
    if (await visible(inputTrigger, 1500)) { klikTarget = inputTrigger; triggerOk = true; }
  }
  if (!triggerOk) {
    // v0.29: dulu gagal DIAM-DIAM di sini tanpa log/debug sama sekali
    // (pernah terjadi 1x dari puluhan percobaan lain yang berhasil
    // dengan kode identik — kemungkinan modal "Isi identitas" belum
    // sempat selesai render). Tunggu sedikit lebih lama & coba sekali
    // lagi sebelum benar2 menyerah, dan simpan debug kalau tetap gagal.
    console.log('  ...trigger "Pilih tanggal lahir" belum terlihat, tunggu sebentar & coba lagi...');
    await page.waitForTimeout(1200);
    triggerOk = await visible(trigger, 2000);
    if (triggerOk) { klikTarget = trigger; }
    else {
      const inputTrigger2 = page.locator('input[placeholder*="tanggal lahir" i]').first();
      if (await visible(inputTrigger2, 1500)) { klikTarget = inputTrigger2; triggerOk = true; }
    }
  }
  if (!triggerOk) {
    console.log('  ❌ Trigger "Pilih tanggal lahir" tidak ditemukan sama sekali.');
    await simpanDebugTanggalLahir(page, patient, 'trigger-tidak-ada');
    return false;
  }
  await klikTarget.click({ force: true });
  await page.waitForTimeout(500);

  // v0.33: dua kegagalan nyata (run 2026-09-05) menunjukkan pola: TEPAT
  // setelah reload halaman penuh (pemulihan dari modal siswa
  // sebelumnya yang nyangkut), klik trigger tanggal lahir kadang tidak
  // sempat membuka panel kalender sama sekali (JS/komponen mx-datepicker
  // masih "dingin" pasca reload) — pilihTahunDiPanel() langsung gagal
  // total tanpa retry klik. Sama seperti bug modal Jenjang Pendidikan:
  // verifikasi dulu ADA sinyal panel kalender terbuka (mode tahun/dekade
  // ATAU mode hari) sebelum lanjut; kalau belum ada, klik trigger sekali
  // lagi dengan jeda lebih panjang.
  const panelSignal = page.locator(
    '.mx-calendar-panel-year, .mx-calendar, button.mx-btn-icon-double-left, button.mx-btn-icon-double-right, button.mx-btn-current-year'
  ).first();
  // v0.44: v0.33 punya race condition — trigger adalah TOGGLE. Kalau
  // panel sebenarnya SUDAH terbuka tapi cuma lambat dirender (terutama
  // pasca "reload halaman penuh" saat Vue/mx-datepicker masih dingin),
  // re-klik trigger di bawah ini malah MENUTUPNYA lagi, lalu semua
  // langkah berikutnya gagal ("Tombol navigasi dekade tidak
  // ditemukan") karena panelnya memang sudah benar2 tertutup — bukan
  // gagal ditemukan. Perbaikan: polling lebih sabar dulu (sampai 2.5s)
  // sebelum menyimpulkan panel tertutup; kalau re-klik ternyata
  // membuatnya makin tertutup (bukan malah membuka), klik SEKALI LAGI
  // untuk mengembalikannya, lalu verifikasi ulang.
  let panelTerbuka = await tungguElemenMuncul(page, panelSignal, 2500, 'panel kalender');
  if (!panelTerbuka) {
    console.log('  ...panel kalender belum terbuka, coba klik trigger tanggal lahir sekali lagi...');
    await klikTarget.click({ force: true }).catch(() => {});
    await page.waitForTimeout(800);
    panelTerbuka = await tungguElemenMuncul(page, panelSignal, 1500, 'panel kalender (percobaan ke-2)');
    if (!panelTerbuka) {
      // Kemungkinan klik di atas justru MENUTUP panel yang sebenarnya
      // sudah terbuka duluan (race condition v0.33) — klik sekali lagi
      // untuk membukanya kembali, lalu verifikasi final.
      console.log('  ...masih belum terbuka, mencoba klik sekali lagi (jaga2 klik sebelumnya menutup panel)...');
      await klikTarget.click({ force: true }).catch(() => {});
      await page.waitForTimeout(800);
      panelTerbuka = await tungguElemenMuncul(page, panelSignal, 1500, 'panel kalender (percobaan ke-3)');
    }
  }
  if (!panelTerbuka) {
    console.log('  ❌ Panel kalender tanggal lahir tidak pernah terbuka setelah beberapa percobaan.');
    await simpanDebugTanggalLahir(page, patient, 'panel-tidak-terbuka');
    return false;
  }

  // Jalur lama: kalau panel ternyata masih di tampilan HARI dengan
  // tombol "tahun berjalan" untuk masuk mode tahun, tetap dicoba dulu.
  const yearButton = page.locator('button.mx-btn-current-year').first();
  if (await visible(yearButton, 900)) {
    await yearButton.click({ force: true });
    await page.waitForTimeout(300);
  }

  const tahunOk = await pilihTahunDiPanel(page, d.year);
  if (!tahunOk) {
    console.log(`  ❌ Tahun ${d.year} tidak ditemukan di panel tanggal lahir.`);
    await simpanDebugTanggalLahir(page, patient, 'tahun-gagal');
    return false;
  }

  const monthNames = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agt','Sep','Okt','Nov','Des'];
  const monthButton = page.locator('button.mx-btn-current-month').first();
  if (await visible(monthButton, 800)) {
    await monthButton.click({ force: true });
    await page.waitForTimeout(300);
  }
  const monthOpt = page.getByText(rxExact(monthNames[d.month - 1])).last();
  if (!(await visible(monthOpt, 1800))) {
    console.log(`  ❌ Bulan ${monthNames[d.month - 1]} tidak ditemukan di panel tanggal lahir.`);
    await simpanDebugTanggalLahir(page, patient, 'bulan-gagal');
    return false;
  }
  await monthOpt.click({ force: true });
  await page.waitForTimeout(350);

  const dayCandidates = page.locator('.mx-calendar td:not(.disabled), .mx-calendar button, td:not(.disabled), button, div, span')
    .filter({ hasText: rxExact(String(d.day)) });
  const count = await dayCandidates.count();
  for (let i = 0; i < count; i++) {
    const el = dayCandidates.nth(i);
    if (await visible(el, 150)) {
      const text = ((await el.innerText().catch(() => '')) || '').trim();
      if (text === String(d.day) || text === String(d.day).padStart(2,'0')) {
        await el.click({ force: true });
        await page.waitForTimeout(350);

        // v0.30: pastikan popup kalender BENAR2 tertutup sebelum lanjut
        // ke langkah berikutnya (Selanjutnya, dst). Kalau popup masih
        // terbuka (jarang, tapi terlihat lebih sering pada siswa yang
        // butuh navigasi dekade — proses lebih panjang/lebih banyak
        // klik), klik "Selanjutnya" nanti bisa MELESET ke overlay
        // kalender ini (klik force:true tetap ikut hit-testing browser
        // sungguhan di koordinat itu, bukan target yang kita maksud) —
        // ini kemungkinan besar penyebab "Tahap Isi data pendukung
        // tidak muncul" yang berulang khusus pada siswa dengan tanggal
        // lahir jauh dari 2020-2029.
        // v0.47: dulu cuma SEKALI cek di 500ms — di sesi yang render-nya
        // lambat (terbukti lewat log "panel kalender muncul setelah 1.6
        // detik"), popup kadang MEMANG masih dalam proses animasi
        // tertutup di titik itu, sehingga rutin "menutup paksa" di bawah
        // ini (Escape + klik "Isi identitas") jalan padahal tidak perlu
        // — dan efek sampingnya (klik di tempat lain, Escape) terbukti
        // mengacaukan state modal "Pilih jenjang pendidikan" yang
        // otomatis terbuka setelahnya (lihat pilihJenjangPendidikanPendukung).
        // Sekarang: polling sampai 1200ms dulu (beri kesempatan animasi
        // tertutup sendiri) sebelum menyimpulkan perlu ditutup paksa.
        let popupMasihAda = await visible(page.locator('.mx-datepicker-popup, .mx-calendar').first(), 200);
        if (popupMasihAda) {
          const tutupSendiri = await tungguElemenHilang(page, page.locator('.mx-datepicker-popup, .mx-calendar').first(), 1200);
          popupMasihAda = !tutupSendiri;
        }
        if (popupMasihAda) {
          console.log('  ...popup kalender masih terbuka setelah pilih tanggal, menutup paksa...');
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(300);
          if (await visible(page.locator('.mx-datepicker-popup, .mx-calendar').first(), 400)) {
            await page.getByText(/Isi identitas/i).first().click({ force: true }).catch(() => {});
            await page.waitForTimeout(300);
          }
          // v0.47: beri jeda tambahan supaya Vue benar2 selesai re-render
          // sebelum kode lanjut ke langkah berikutnya (mis. modal Jenjang
          // Pendidikan yang bisa auto-terbuka tepat setelah ini) —
          // mencegah race condition akibat penutupan paksa di atas.
          await page.waitForTimeout(500);
        }

        return true;
      }
    }
  }
  console.log(`  ❌ Tanggal ${d.day} tidak ditemukan di panel tanggal lahir.`);
  await simpanDebugTanggalLahir(page, patient, 'hari-gagal');
  return false;
}

async function pilihJenisKelamin(page, value) {
  const wanted = /perempuan/i.test(value) ? 'Perempuan' : 'Laki-Laki';
  const trigger = page.locator('div, span').filter({ hasText: /^Pilih jenis kelamin$/i }).last();
  if (!(await visible(trigger, 2500))) {
    // Data mungkin sudah terisi.
    return await visible(page.getByText(rxExact(wanted)).last(), 600);
  }
  await trigger.click({ force: true });
  await page.waitForTimeout(250);
  const opt = page.getByText(new RegExp(`^${wanted.replace('-', '[- ]?')}$`, 'i')).last();
  if (!(await visible(opt, 1800))) return false;
  await opt.click({ force: true });
  await page.waitForTimeout(250);
  return true;
}

// ================================================================
// NAMA LENGKAP (PESERTA) — PERBAIKAN v0.31
// ================================================================
// Bug lama: nameField = ...locator(...).last(). Modal "Formulir
// Pendaftaran" ini eksplisit menyebut "Silakan lengkapi data peserta
// DAN WALI (jika diperlukan)" — kalau seksi Wali juga punya input
// dengan placeholder/name yang SAMA ("nama lengkap" / name="Nama"),
// .last() bisa kena field WALI, bukan field PESERTA. Akibatnya field
// Nama Lengkap peserta tetap kosong dan form menampilkan "Field wajib
// diisi" (persis kasus yang dilaporkan), padahal kode mengira sudah
// berhasil mengisi (tidak ada verifikasi nilai setelah .fill()).
//
// Perbaikan: kalau field yang cocok > 1, pilih yang posisinya
// (boundingBox.y) SEBELUM heading "Data Wali" — itu pasti milik
// peserta. Kalau heading Wali tidak ada / tidak kelihatan, ambil yang
// PALING ATAS (.first()), bukan .last(). Setelah fill(), baca ulang
// nilainya untuk verifikasi; kalau ternyata kosong/salah, simpan
// debug (screenshot+HTML) sebelum menyerah, supaya kalau masih gagal
// lagi penyebabnya kelihatan jelas dari dump HTML-nya.
async function cariFieldNamaPeserta(page) {
  const kandidat = page.locator('input[placeholder*="nama lengkap" i], input[name="Nama"]');
  const n = await kandidat.count();
  if (n === 0) return null;
  if (n === 1) return kandidat.first();

  const waliHeading = page.getByText(/Data Wali/i).first();
  let waliY = null;
  if (await visible(waliHeading, 500)) {
    const box = await waliHeading.boundingBox().catch(() => null);
    waliY = box ? box.y : null;
  }

  for (let i = 0; i < n; i++) {
    const el = kandidat.nth(i);
    if (!(await visible(el, 200))) continue;
    if (waliY === null) return el; // tidak ada seksi Wali terlihat — ambil field pertama yang tampak
    const box = await el.boundingBox().catch(() => null);
    if (box && box.y < waliY) return el; // di ATAS heading Data Wali = milik Peserta
  }
  return kandidat.first();
}

// v0.32: dump HTML dari kegagalan nyata (2026-09-05) membuktikan HANYA
// ADA SATU <input> yang cocok (id="Nama Lengkap" name="Nama") — dugaan
// "kena field Wali" di v0.31 SALAH; field Wali di modal ini bukan
// <input> sama sekali (komponen custom lain), jadi cariFieldNamaPeserta
// tetap dipakai untuk jaga2 tapi bukan itu akar masalahnya.
// Dump juga menunjukkan class "!border-error" SUDAH aktif tepat saat
// debug diambil — tanda validasi form baru saja dipicu. Dugaan kuat:
// race condition — begitu toast "Data Tidak Ditemukan" muncul, seksi
// "Data Peserta" masih bertransisi (Vue re-render dari state loading
// ke state siap-isi). Kalau fill() dieksekusi tepat di celah itu,
// input yang baru diisi bisa "tertimpa ulang" oleh re-render Vue,
// dan verifikasi lama cuma cek 1x setelah 200ms — tidak sempat retry.
// Perbaikan: retry beberapa kali, CARI ULANG field-nya tiap percobaan
// (bukan pakai locator lama yang state DOM-nya mungkin sudah berubah),
// dengan jeda makin panjang di antara percobaan.
async function fillManual(page, patient) {
  const namaTarget = String(patient.nama).trim();
  let terisi = '';
  let nameFieldTerakhir = null;

  for (let percobaan = 1; percobaan <= 4; percobaan++) {
    const nameField = await cariFieldNamaPeserta(page);
    if (!nameField || !(await visible(nameField, 2000))) {
      console.log(`  ...field Nama Lengkap belum terlihat (percobaan ${percobaan}/4), tunggu sebentar...`);
      await page.waitForTimeout(500);
      continue;
    }
    nameFieldTerakhir = nameField;
    await nameField.fill(namaTarget).catch(() => {});
    await page.waitForTimeout(300 + percobaan * 150);

    terisi = ((await nameField.inputValue().catch(() => '')) || '').trim();
    if (terisi && terisi.toLowerCase() === namaTarget.toLowerCase()) break;

    console.log(`  ...Nama Lengkap belum terisi benar setelah percobaan ${percobaan}/4 (nilai saat ini: "${terisi}"), coba lagi...`);
    await page.waitForTimeout(400);
  }

  if (!terisi || terisi.toLowerCase() !== namaTarget.toLowerCase()) {
    console.log('  ❌ Nama Lengkap tetap gagal terisi setelah beberapa percobaan.');
    await simpanDebugDropdown(page, 'nama-lengkap-gagal', patient, null);
    return { ok:false, message:'Field Nama Lengkap gagal terisi setelah beberapa percobaan (lihat debug-dropdown-sekolah-kelas/)' };
  }

  await jagaSudahDiperiksa(page);
  if (!(await isiTanggalLahir(page, patient.tgl_lahir, patient))) {
    await jagaSudahDiperiksa(page);
    return { ok:false, message:'Tanggal lahir gagal dipilih' };
  }
  await jagaSudahDiperiksa(page);
  if (!(await pilihJenisKelamin(page, patient.jenis_kelamin))) return { ok:false, message:'Jenis kelamin gagal dipilih' };
  await jagaSudahDiperiksa(page);

  const waFields = page.locator('input[placeholder*="whatsapp" i], input[name*="Whatsapp" i], input[id*="Whatsapp" i]');
  let waField = null;
  const n = await waFields.count();
  for (let i = 0; i < n; i++) {
    const el = waFields.nth(i);
    if (await visible(el, 180) && await el.isEnabled().catch(() => false)) { waField = el; break; }
  }
  if (!waField) return { ok:false, message:'Field WhatsApp peserta tidak ditemukan' };
  await waField.fill(String(patient.whatsapp || '').replace(/^\+?62/, '').replace(/^0/, ''));
  await jagaSudahDiperiksa(page);
  return { ok:true };
}

// ================================================================
// CHECKBOX GENERIK — PERBAIKAN v0.18
// ================================================================
// ensureCheckboxByText() lama HANYA mengenali <input type="checkbox">
// literal di dalam parent (maks 6 level) — gagal total kalau checkbox
// itu komponen custom Vue (div/span dengan role="checkbox",
// aria-checked, atau class *checkbox*), PERSIS seperti kasus checkbox
// popup Privasi yang sudah pernah ditangani dengan cara jauh lebih
// robust (tanganiSatuPopupPrivasi di main_pendaftaran_sekolah.js).
// Fungsi baru ini memakai pola yang sama (terbukti berhasil untuk
// popup Privasi): coba <label> pembungkus dulu, lalu beberapa selector
// checkbox-like generik, lalu DOM-walk naik/turun dari node teksnya,
// terakhir fallback klik koordinat kiri teks — dengan verifikasi
// status "tercentang" yang mengenali properti checked, aria-checked,
// data-checked, maupun pola nama class.
async function cekCheckboxTercentang(loc) {
  try {
    return await loc.evaluate(el => {
      if (!el) return false;
      if ('checked' in el && el.checked === true) return true;
      if ((el.getAttribute('aria-checked') || '').toLowerCase() === 'true') return true;
      if ((el.getAttribute('data-checked') || '').toLowerCase() === 'true') return true;
      const cls = String(el.className || '');
      return /(^|[\s-_])(checked|is-checked|active|selected)([\s-_]|$)/i.test(cls);
    });
  } catch (_) { return false; }
}

async function centangCheckboxDekatTeks(page, textRegex) {
  const teks = page.getByText(textRegex).last();
  if (!(await visible(teks, 3000))) return false;
  await teks.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(200);

  const SEL_CB = 'input[type="checkbox"], [role="checkbox"], [aria-checked], [class*="checkbox" i]';
  const kandidat = [];

  try {
    const labelWrap = page.locator('label').filter({ hasText: textRegex }).last();
    if (await visible(labelWrap, 500)) {
      const inner = labelWrap.locator(SEL_CB);
      if ((await inner.count()) > 0) kandidat.push(inner.first());
      const forId = await labelWrap.getAttribute('for').catch(() => null);
      if (forId) kandidat.push(page.locator(`[id="${forId}"]`).first());
      kandidat.push(labelWrap);
    }
  } catch (_) {}

  for (const sel of [SEL_CB, '[class*="Checkbox" i]']) {
    try {
      const loc = page.locator(sel);
      const count = await loc.count();
      for (let i = count - 1; i >= 0; i--) kandidat.push(loc.nth(i));
    } catch (_) {}
  }

  for (const cb of kandidat) {
    try {
      if (!(await cb.isVisible({ timeout:200 }).catch(() => false))) continue;
      if (await cekCheckboxTercentang(cb)) return true;
      await cb.scrollIntoViewIfNeeded().catch(() => {});
      await cb.click({ force:true, timeout:1200 }).catch(async () => {
        await cb.evaluate(el => el.click()).catch(() => {});
      });
      await page.waitForTimeout(250);
      if (await cekCheckboxTercentang(cb)) return true;
    } catch (_) {}
  }

  // Fallback: DOM-walk naik/turun dari node teks (pola yang sama seperti
  // penanganan popup Privasi yang sudah terbukti berhasil).
  try {
    const elHandle = await teks.evaluateHandle((node, selector) => {
      const find = el => {
        if (!el || !el.querySelector) return null;
        if (el.matches && el.matches(selector)) return el;
        return el.querySelector(selector);
      };
      let el = node.nodeType === 3 ? node.parentElement : node;
      for (let depth = 0; el && depth < 7; depth++, el = el.parentElement) {
        const inside = find(el);
        if (inside) return inside;
        for (let sib = el.previousElementSibling; sib; sib = sib.previousElementSibling) {
          const found = find(sib);
          if (found) return found;
        }
        for (let sib = el.nextElementSibling; sib; sib = sib.nextElementSibling) {
          const found = find(sib);
          if (found) return found;
        }
      }
      return null;
    }, SEL_CB);

    const target = elHandle ? elHandle.asElement() : null;
    if (target) {
      const sudah = await target.evaluate(el => {
        if ('checked' in el && el.checked === true) return true;
        if ((el.getAttribute('aria-checked') || '').toLowerCase() === 'true') return true;
        return false;
      }).catch(() => false);
      if (!sudah) {
        await target.click({ force:true }).catch(async () => {
          await target.evaluate(el => el.click()).catch(() => {});
        });
        await page.waitForTimeout(300);
      }
      const akhir = await target.evaluate(el => {
        if ('checked' in el && el.checked === true) return true;
        if ((el.getAttribute('aria-checked') || '').toLowerCase() === 'true') return true;
        const cls = String(el.className || '');
        return /(^|[\s-_])(checked|is-checked|active|selected)([\s-_]|$)/i.test(cls);
      }).catch(() => false);
      if (akhir) return true;
    }
  } catch (_) {}

  // Fallback terakhir: klik koordinat sedikit di kiri teks (checkbox
  // biasanya diletakkan tepat di situ pada pola UI SATUSEHAT).
  try {
    const box = await teks.boundingBox();
    if (box) {
      await page.mouse.click(Math.max(5, box.x - 22), box.y + 10);
      await page.waitForTimeout(300);
    }
  } catch (_) {}

  return false;
}

// v0.44: digeneralisasi supaya bisa MENCENTANG *maupun* MENGOSONGKAN
// checkbox (dulu cuma bisa mencentang) — dibutuhkan untuk fallback Data
// Wali, yang harus meng-uncheck "Daftarkan tanpa data wali" (kebalikan
// dari alur normal yang selalu mencentangnya).
async function setCheckboxByText(page, textRegex, desiredChecked) {
  const label = page.getByText(textRegex).last();
  if (!(await visible(label, 1500))) return false;
  const result = await label.evaluate((el, desired) => {
    let node = el;
    for (let i = 0; i < 6 && node; i++, node = node.parentElement) {
      const cb = node.querySelector && node.querySelector('input[type="checkbox"]');
      if (cb) {
        if (cb.checked !== desired) cb.click();
        return cb.checked;
      }
    }
    return null;
  }, desiredChecked).catch(() => null);
  if (result === null) return false;
  await page.waitForTimeout(180);
  return result === desiredChecked;
}

async function ensureCheckboxByText(page, textRegex) {
  return setCheckboxByText(page, textRegex, true);
}

// v0.44: cari field <input> yang posisinya di ATAS atau di BAWAH sebuah
// heading tertentu (dipakai untuk membedakan field Peserta vs field
// Wali yang berbagi placeholder sama persis — "Masukkan NIK",
// "Masukkan nama lengkap", "Masukkan nomor whatsapp" — begitu seksi
// Data Wali dibuka manual (checkbox "Daftarkan tanpa data wali"
// di-uncheck). Pola sama seperti cariFieldNamaPeserta, digeneralisasi.
async function cariFieldSetelahHeadingY(page, selector, headingY, arah = 'bawah') {
  const kandidat = page.locator(selector);
  const n = await kandidat.count();
  for (let i = 0; i < n; i++) {
    const el = kandidat.nth(i);
    if (!(await visible(el, 200))) continue;
    const box = await el.boundingBox().catch(() => null);
    if (!box) continue;
    if (arah === 'bawah' ? box.y > headingY : box.y < headingY) return el;
  }
  return null;
}

// ================================================================
// DATA WALI DARI PUSAKA — v0.6x (disamakan dengan alur Dewasa)
// ================================================================
// Awalnya fungsi ini hanya dipanggil sebagai FALLBACK belakangan,
// setelah 2x popup "Data peserta tidak valid" (lihat v0.44 lama).
// Ditemukan lewat reproduksi manual (2026-09-08) bahwa popup itu pada
// sebagian siswa BUKAN karena data peserta salah, tapi karena
// SATUSEHAT mewajibkan Data Wali diisi untuk siswa sekolah — sama
// seperti bot Dewasa. Karena itu, mulai v0.6x fungsi ini dipanggil
// PROAKTIF oleh processStudent() segera setelah identitas manual
// (Nama/Tanggal Lahir/dll) selesai diisi — BUKAN lagi menunggu
// beberapa kali gagal dulu. Ini juga memperbaiki kegagalan "Field
// Nama Lengkap Wali tidak ditemukan" yang sering muncul saat dicoba
// belakangan, karena pada saat itu DOM sudah berubah-ubah akibat
// beberapa kali klik "Selanjutnya"/"Periksa Kembali".
// Kalau PUSAKA sama sekali tidak punya data wali (wali_nik kosong)
// untuk siswa ini, processStudent() langsung menganggapnya TIDAK
// VALID tanpa mencoba jalur "Daftarkan tanpa data wali" — persis
// seperti logika bot Dewasa.
// Alur pengisian: uncheck "Daftarkan tanpa data wali" → isi
// NIK/Nama/Tanggal Lahir/Jenis Kelamin/WhatsApp Wali dari kolom
// wali_nik/wali_nama/wali_tgl_lahir/wali_jenis_kelamin/wali_whatsapp
// pada payload antrean bot (lihat pagar_bambu_ckg_sekolah_pendaftaran.php).
async function isiDataWaliDariPusaka(page, patient) {
  if (!patient || !patient.wali_nik) {
    return { ok:false, message:'Data wali (NIK) tidak tersedia di PUSAKA' };
  }

  const dicentang = await setCheckboxByText(page, /Daftarkan tanpa data wali/i, false);
  if (!dicentang) {
    return { ok:false, message:'Gagal membuka form Data Wali (uncheck "Daftarkan tanpa data wali")' };
  }
  await page.waitForTimeout(400);

  const waliHeading = page.getByText(/^Data Wali$/i).first();
  if (!(await visible(waliHeading, 2500))) {
    return { ok:false, message:'Bagian Data Wali tidak muncul setelah uncheck "Daftarkan tanpa data wali"' };
  }
  await waliHeading.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(200);
  const headingBox = await waliHeading.boundingBox().catch(() => null);
  const headingY = headingBox ? headingBox.y : 0;
  const cariBawah = (selector) => cariFieldSetelahHeadingY(page, selector, headingY, 'bawah');

  const nikField = await cariBawah('input[placeholder*="NIK" i]');
  if (!nikField) return { ok:false, message:'Field NIK Wali tidak ditemukan' };
  await nikField.scrollIntoViewIfNeeded().catch(() => {});
  await nikField.fill(String(patient.wali_nik));
  await page.waitForTimeout(200);

  const namaField = await cariBawah('input[placeholder*="nama lengkap" i], input[name="Nama"]');
  if (!namaField) return { ok:false, message:'Field Nama Lengkap Wali tidak ditemukan' };
  await namaField.fill(String(patient.wali_nama || ''));
  await page.waitForTimeout(200);

  if (patient.wali_tgl_lahir) {
    if (!(await isiTanggalLahir(page, patient.wali_tgl_lahir, patient))) {
      return { ok:false, message:'Tanggal lahir Wali gagal dipilih' };
    }
  } else {
    console.log('  ⚠ Tanggal lahir Wali kosong di data — dilewati (field wajib, kemungkinan tetap gagal validasi).');
  }

  if (patient.wali_jenis_kelamin) {
    if (!(await pilihJenisKelamin(page, patient.wali_jenis_kelamin))) {
      return { ok:false, message:'Jenis kelamin Wali gagal dipilih' };
    }
  } else {
    console.log('  ⚠ Jenis kelamin Wali kosong di data — dilewati (field wajib, kemungkinan tetap gagal validasi).');
  }

  if (patient.wali_whatsapp) {
    const waField = await cariBawah('input[placeholder*="whatsapp" i]');
    if (!waField) return { ok:false, message:'Field WhatsApp Wali tidak ditemukan' };
    await waField.fill(String(patient.wali_whatsapp).replace(/^\+?62/, '').replace(/^0/, ''));
  } else {
    const sama = await setCheckboxByText(page, /Nomor sama dengan peserta/i, true);
    if (!sama) return { ok:false, message:'No. WhatsApp Wali kosong & checkbox "Nomor sama dengan peserta" gagal dicentang' };
  }

  await page.waitForTimeout(300);
  return { ok:true };
}

// v0.56: AKAR MASALAH SEBENARNYA DITEMUKAN dari log nyata (2026-09-11) —
// tombol "Selanjutnya" di form ini BUKAN <button disabled="">, melainkan
// <div> polos yang HANYA diberi styling disabled (class mengandung
// "bg-disabled" dan "cursor-not-allowed") ketika form belum valid — tanpa
// atribut disabled asli. clickText()/force-click SEBELUMNYA memaksa klik
// elemen ini APA PUN kondisinya dan SELALU melaporkan sukses (elemen
// ditemukan & event klik berhasil ditembakkan) — padahal kalau sedang
// disabled, TIDAK ADA APA-APA yang terjadi (modal diam di tempat). Bot
// lama menganggap ini berhasil dan lanjut ke langkah berikutnya, lalu
// baru gagal BELAKANGAN di titik yang jauh lebih membingungkan (mis.
// "Popup Berhasil Daftar tidak muncul") tanpa jejak akar masalah sama
// sekali — persis pola yang terlihat di run terakhir (Alamat Domisili
// tetap "Domisili tidak boleh kosong", checkbox dicentang, tapi
// "Selanjutnya" tidak pernah benar2 mengklik apa pun).
//
// Diperbaiki: cek dulu apakah elemen "Selanjutnya" berstatus disabled
// (class mengandung "cursor-not-allowed" ATAU "bg-disabled") SEBELUM
// diklik. Kalau ya, tunggu singkat (barangkali validasi async belum
// selesai), lalu kalau MASIH disabled, JANGAN paksa klik — laporkan
// gagal dengan jelas, sertakan teks error validasi (class "text-error")
// yang masih terlihat di halaman supaya akar masalahnya kelihatan
// LANGSUNG di log, bukan menyusul gagal samar beberapa langkah kemudian.
async function klikSelanjutnya(page) {
  const re = toleransiWhitespace(rxExact('Selanjutnya'));
  const kandidat = page.locator('button, a, div, span').filter({ hasText: re }).last();
  if (!(await visible(kandidat, 2500))) return false;

  const cekDisabled = async () => {
    const cls = (await kandidat.getAttribute('class').catch(() => '')) || '';
    return /cursor-not-allowed|bg-disabled/.test(cls);
  };

  let disabled = await cekDisabled();
  if (disabled) {
    const start = Date.now();
    while (disabled && Date.now() - start < 3000) {
      await page.waitForTimeout(300);
      disabled = await cekDisabled();
    }
  }

  if (disabled) {
    const errorTexts = await page.locator('.text-error').allInnerTexts().catch(() => []);
    const errorRingkas = [...new Set(errorTexts.map(t => (t || '').trim()).filter(t => t && t !== '*'))];
    console.log(`  ❌ Tombol "Selanjutnya" masih DISABLED (form belum lolos validasi) — TIDAK dipaksa klik.${errorRingkas.length ? ' Error validasi yang masih terlihat: ' + errorRingkas.join(' | ') : ' (tidak ada teks error merah yang terdeteksi — cek screenshot debug.)'}`);
    return false;
  }

  await kandidat.scrollIntoViewIfNeeded().catch(() => {});
  await kandidat.click({ force: true }).catch(() => {});
  await page.waitForTimeout(650);
  return true;
}

async function validasiIdentitas(page, patient = null) {
  if (!(await klikSelanjutnya(page))) {
    await simpanDebugDropdown(page, 'selanjutnya-gagal-diklik', patient, null);
    return { ok:false, code:'GAGAL_SELANJUTNYA', message:'Tombol Selanjutnya tidak dapat diklik' };
  }

  // v0.36: berdasarkan run nyata, popup "Individu sudah menerima
  // layanan" TERNYATA muncul di titik INI (setelah "Selanjutnya"
  // pertama) — bukan setelah "Cek NIK" seperti dugaan awal. Cek dulu
  // sebelum melanjutkan ke pengecekan "Data peserta tidak valid".
  let sudahDiperiksa = await bacaPopupSudahDiperiksa(page);
  if (sudahDiperiksa) return { ok:true, code:'SUDAH_DIPERIKSA', sudahDiperiksa };

  if (await visible(page.getByText(/Data peserta tidak valid/i).first(), 2200)) {
    await clickText(page, /^Periksa Kembali$/i, 1800);
    await page.waitForTimeout(500);
    if (!(await klikSelanjutnya(page))) {
      await simpanDebugDropdown(page, 'data-tidak-valid-selanjutnya-kedua-gagal', patient, null);
      return { ok:false, code:'DATA_TIDAK_VALID', message:'Data peserta tidak valid; Selanjutnya kedua gagal' };
    }
    sudahDiperiksa = await bacaPopupSudahDiperiksa(page);
    if (sudahDiperiksa) return { ok:true, code:'SUDAH_DIPERIKSA', sudahDiperiksa };
    if (await visible(page.getByText(/Data peserta tidak valid/i).first(), 2200)) {
      // v0.6x: Data Wali dari PUSAKA (kalau tersedia) sudah diisi LEBIH
      // DULU oleh processStudent(), sebelum validasiIdentitas() ini
      // dipanggil (disamakan dengan alur Dewasa — lihat
      // isiDataWaliDariPusaka). Kalau masih "tidak valid" juga di sini,
      // tidak ada lagi yang bisa dicoba otomatis — tandai gagal.
      await simpanDebugDropdown(page, 'data-peserta-tetap-tidak-valid', patient, null);
      await clickText(page, /^Periksa Kembali$/i, 1500).catch(() => {});
      return { ok:false, code:'DATA_TIDAK_VALID', message:'Data peserta tetap tidak valid setelah pemeriksaan ulang' };
    }
  }

  if (await visible(page.getByText(/Data peserta valid/i).first(), 2500)) {
    if (!(await clickText(page, /^Lanjutkan$/i, 1800))) {
      await simpanDebugDropdown(page, 'tombol-lanjutkan-tidak-ada', patient, null);
      return { ok:false, code:'GAGAL_LANJUTKAN', message:'Tombol Lanjutkan tidak ditemukan' };
    }
    await page.waitForTimeout(650);
    sudahDiperiksa = await bacaPopupSudahDiperiksa(page);
    if (sudahDiperiksa) return { ok:true, code:'SUDAH_DIPERIKSA', sudahDiperiksa };
  }

  // v0.36: dulu cuma waitText polos untuk "Isi data pendukung". Sekarang
  // polling manual yang JUGA memeriksa popup "sudah diperiksa" di setiap
  // putaran — supaya kalau popup itu muncul agak belakangan (SATUSEHAT
  // butuh beberapa detik memeriksa status layanan), tetap tertangkap,
  // bukan cuma timeout lalu salah dilaporkan "Tahap Isi data pendukung
  // tidak muncul".
  const batasWaktu = Date.now() + 13000;
  while (Date.now() < batasWaktu) {
    if (await visible(page.getByText(/Isi data pendukung/i).first(), 300)) return { ok:true };
    sudahDiperiksa = await bacaPopupSudahDiperiksa(page);
    if (sudahDiperiksa) return { ok:true, code:'SUDAH_DIPERIKSA', sudahDiperiksa };
    await page.waitForTimeout(300);
  }

  await simpanDebugDropdown(page, 'tahap-data-pendukung-tidak-muncul', patient, null);
  return { ok:false, code:'GAGAL_DATA_PENDUKUNG', message:'Tahap Isi data pendukung tidak muncul' };
}

async function chooseOptionFromPlaceholder(page, placeholderRegex, optionText) {
  const trigger = page.locator('div, span').filter({ hasText: placeholderRegex }).last();
  if (!(await visible(trigger, 1600))) {
    // Sudah terisi?
    return await visible(page.getByText(rxExact(optionText)).last(), 500);
  }
  const option = page.getByText(rxExact(optionText)).last();

  // v0.34: sama seperti bug modal Jenjang Pendidikan — klik trigger
  // kadang tidak sempat membuka panel opsi. Retry sampai 2x sebelum
  // menyerah, bukan cuma sekali.
  for (let percobaan = 1; percobaan <= 2; percobaan++) {
    await trigger.click({ force:true });
    await page.waitForTimeout(300 + percobaan * 150);
    if (await visible(option, 1500)) break;
    if (percobaan === 2) return false;
  }

  await option.click({ force:true });
  await page.waitForTimeout(250);
  return true;
}

// v0.48: ditemukan lewat log nyata (kasus NABILA ZAKIAH MAHESWARI,
// alur "found"/Gunakan Data) — sekali dari beberapa kasus serupa,
// modal "Pilih jenjang pendidikan" yang biasanya auto-terbuka SETELAH
// Nama Sekolah diganti butuh waktu render lebih lama dari biasanya,
// sehingga retry loop di pilihJenjangPendidikanPendukung (yang mulai
// menghitung waktunya SENDIRI begitu dipanggil) kehabisan jatah
// percobaan duluan. pilihNamaSekolahPendukung() dulu langsung
// return true begitu verifikasi field cocok, tanpa beri jeda untuk
// watcher Vue yang memicu auto-open modal itu. Jeda singkat di sini
// memberi ruang untuk itu sebelum kontrol kembali ke caller.
async function settleSetelahGantiSekolah(page) {
  await page.waitForTimeout(500);
}

async function pilihNamaSekolahPendukung(page, sekolah, patient) {
  const exact = rxExact(sekolah);

  // v0.42: baris "sudah benar isinya" versi lama pakai
  // page.getByText(exact) TANPA scope — ini bisa salah tangkap teks
  // sekolah yang SAMA dari HALAMAN FILTER di belakang modal (yang
  // memang sudah benar sejak awal), padahal field Nama Sekolah YANG
  // SEBENARNYA di form Data Pendukung ini masih menunjukkan sekolah
  // lain yang salah (mis. "SDN 1 TANJUNGKERTA" — dikonfirmasi lewat
  // dump HTML nyata). Sekarang baca nilai TEPAT di field ini lewat
  // bacaTeksSetelahHeading (scoped ke heading "Nama Sekolah" saja),
  // bukan mencari teks di seluruh halaman.
  const nilaiSaatIni = await bacaTeksSetelahHeading(page, 'Nama Sekolah').catch(() => null);
  if (nilaiSaatIni && exact.test(nilaiSaatIni)) return true;
  if (nilaiSaatIni && !/^pilih\b/i.test(nilaiSaatIni)) {
    console.log(`  ⚠ Nama Sekolah saat ini "${nilaiSaatIni}" tidak sesuai target "${sekolah}" — mengganti...`);
  }

  // v0.40/v0.41: dump HTML nyata (kasus Risa Rohaeni) membuktikan field
  // ini bisa PRE-FILLED dengan sekolah lain yang SALAH (mis. "SDN 1
  // TANJUNGKERTA" padahal target "SMP ISLAM SERBA BAKTI"). Percobaan
  // v0.40 memakai page.getByText(/^Nama Sekolah$/i) untuk cari heading
  // — GAGAL karena textContent asli heading ini "Nama Sekolah *" (ada
  // span tanda bintang wajib ikut ke textContent), PERSIS bug yang
  // sama seperti heading "Jenjang Pendidikan" (lihat catatan v0.21 di
  // atas) yang SUDAH punya solusi generik: bacaTeksSetelahHeading /
  // klikTriggerSetelahHeading (cocokkan prefix, bukan exact match).
  // Pakai helper yang sama di sini, bukan menulis ulang regex naif.
  const placeholder = page.getByText(/^Pilih nama sekolah$/i).last();
  if (await visible(placeholder, 800)) {
    await placeholder.click({ force:true });
    await page.waitForTimeout(350);
  } else {
    const trigger = await klikTriggerSetelahHeading(page, 'Nama Sekolah');
    if (trigger) {
      await trigger.click({ force:true }).catch(async () => {
        await trigger.evaluate(el => el.click()).catch(() => {});
      });
      console.log('  ...field Nama Sekolah sudah terisi sekolah lain yang tidak sesuai, diklik untuk diganti...');
      await page.waitForTimeout(350);
    }
  }

  // v0.50: ditemukan lewat log nyata (DAVIK KAMALI SOLEHUDIN) — kalau
  // modal "Pilih Sekolah" tidak terdeteksi terbuka dalam 1200ms, kode
  // lama langsung fallback ke scope=page dan menganggap SEMUA
  // button/div/li di halaman sebagai "opsi sekolah" — termasuk menu
  // SIDEBAR (CKG Umum, Tatalaksana, Klaster 2, dst) yang jelas bukan
  // sekolah, menyebabkan kegagalan aneh yang salah didiagnosis sebagai
  // "16 opsi tidak ada yang cocok". Sekarang: retry klik trigger sampai
  // 3x (pola sama seperti pilihJenjangPendidikanPendukung) sebelum
  // benar2 menyerah — dan kalau modal TETAP tidak terbuka, GAGAL BERSIH
  // di sini (jangan fallback ke scope=page yang berbahaya).
  const title = page.getByText(/^Pilih Sekolah$/i).last();
  let modalTerbuka = await visible(title, 1200);
  for (let percobaan = 1; percobaan <= 2 && !modalTerbuka; percobaan++) {
    console.log(`  ...modal "Pilih Sekolah" belum terbuka (percobaan ${percobaan}/2), coba klik trigger lagi...`);
    const triggerLagi = await klikTriggerSetelahHeading(page, 'Nama Sekolah');
    if (triggerLagi) {
      await triggerLagi.click({ force:true }).catch(async () => {
        await triggerLagi.evaluate(el => el.click()).catch(() => {});
      });
    }
    await page.waitForTimeout(500 + percobaan * 300);
    modalTerbuka = await visible(title, 1200);
  }

  if (!modalTerbuka) {
    console.log('  ❌ Modal "Pilih Sekolah" tidak terbuka setelah beberapa percobaan — dihentikan (tidak mencoba scope halaman penuh).');
    await simpanDebugDropdown(page, 'nama-sekolah-modal-tidak-terbuka', patient, null);
    return false;
  }

  let scope = page;
  {
    for (const xp of ['xpath=ancestor::*[@role="dialog"][1]', 'xpath=ancestor::div[contains(@class,"fixed")][1]', 'xpath=ancestor::div[1]']) {
      try {
        const s = title.locator(xp).first();
        if ((await s.count()) && await visible(s, 200)) { scope = s; break; }
      } catch (_) {}
    }
    const inputs = scope.locator('input');
    const n = await inputs.count();
    for (let i = 0; i < n; i++) {
      const el = inputs.nth(i);
      if (await visible(el, 150)) { await el.fill(sekolah); await page.waitForTimeout(500); break; }
    }
  }

  // v0.28: nama sekolah di data impor kadang ditulis beda dari yang
  // tertulis persis di SATUSEHAT (singkatan, spasi, dst) — exact-match
  // akan gagal walau kotak pencarian situs sendiri sudah benar
  // menemukan sekolahnya. Kalau hasil pencarian sudah tersaring jadi
  // HANYA SATU baris, percaya saja hasil itu; kalau lebih dari satu,
  // baru wajib cocok persis untuk menghindari salah pilih sekolah.
  const kandidat = scope.locator('button, div[role="button"], li');
  const total = await kandidat.count();
  const opsiVisible = [];
  for (let i = 0; i < total; i++) {
    const el = kandidat.nth(i);
    if (!(await visible(el, 200))) continue;
    const txt = ((await el.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (txt) opsiVisible.push({ el, txt });
  }

  // v0.42: verifikasi SETIAP klik lewat bacaTeksSetelahHeading (scoped
  // ke field-nya, bukan page-wide) — supaya tidak ada lagi kemungkinan
  // "berhasil" padahal field aslinya belum benar2 berubah, seperti
  // kasus baris pertama fungsi ini yang baru diperbaiki di atas.
  const verifikasiTerpilih = async () => {
    await page.waitForTimeout(150);
    const nilai = await bacaTeksSetelahHeading(page, 'Nama Sekolah').catch(() => null);
    return Boolean(nilai && exact.test(nilai));
  };

  // v0.43: Locator.click({force:true}) berulang kali gagal dengan error
  // "Element is outside of the viewport" untuk opsi di modal "Pilih
  // Sekolah" (dikonfirmasi lewat log nyata — kasus SYAHIRA). Pola yang
  // SUDAH TERBUKTI stabil di pilihOpsiDiPanel() (dropdown Sekolah/Kelas
  // di halaman filter) dipakai di sini juga: scroll eksplisit + klik
  // lewat koordinat tengah elemen (page.mouse.click), bukan Locator.click().
  const klikOpsiRobust = async (el) => {
    await el.evaluate(node => node.scrollIntoView({ block: 'center' })).catch(() => {});
    await page.waitForTimeout(150);
    const box = await el.boundingBox().catch(() => null);
    if (box) {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2).catch(() => {});
    } else {
      await el.click({ force: true }).catch(() => {});
    }
  };

  if (opsiVisible.length === 1) {
    if (!exact.test(opsiVisible[0].txt)) {
      console.log(`  ℹ Hasil pencarian sekolah cuma 1 opsi ("${opsiVisible[0].txt}"), beda penulisan dari data ("${sekolah}") — dipakai karena sudah difilter oleh pencarian situs.`);
    }
    await klikOpsiRobust(opsiVisible[0].el);
    await page.waitForTimeout(400);
    if (await verifikasiTerpilih()) { await settleSetelahGantiSekolah(page); return true; }
  } else {
    const cocokPersis = opsiVisible.find(o => exact.test(o.txt));
    if (cocokPersis) {
      await klikOpsiRobust(cocokPersis.el);
      await page.waitForTimeout(400);
      if (await verifikasiTerpilih()) { await settleSetelahGantiSekolah(page); return true; }
    }
  }

  // Fallback lama: cari teks persis di mana pun (jaga2 struktur beda).
  // Diverifikasi juga lewat field-nya langsung, bukan langsung dipercaya
  // begitu saja (rawan salah tangkap teks sekolah dari halaman filter
  // di belakang modal — persis bug yang baru diperbaiki di atas).
  const optionLama = page.getByText(exact).last();
  if (await visible(optionLama, 1500)) {
    await klikOpsiRobust(optionLama);
    await page.waitForTimeout(350);
    if (await verifikasiTerpilih()) { await settleSetelahGantiSekolah(page); return true; }
  }

  if (opsiVisible.length > 1) {
    console.log(`  ❌ Ada ${opsiVisible.length} opsi sekolah untuk "${sekolah}" tapi tidak ada yang cocok persis. Opsi: ${opsiVisible.slice(0, 8).map(o => o.txt).join(' | ')}`);
  } else {
    console.log(`  ❌ Tidak ada opsi sekolah ditemukan untuk "${sekolah}".`);
  }
  return false;
}

// ================================================================
// KELAS (JENJANG PENDIDIKAN) DI "DATA PENDUKUNG" — PERBAIKAN v0.20
// ================================================================
// Dump HTML terbaru mengonfirmasi AKAR MASALAH pasti dari v0.19: heading
// aslinya adalah <div class="mb-1 font-semibold">Jenjang Pendidikan
// <span class="text-error">*</span></div> — teks LENGKAP elemen ini
// adalah "Jenjang Pendidikan *" (ada tanda bintang wajib di elemen yang
// SAMA), jadi getByText(/^Jenjang Pendidikan$/i) yang butuh kecocokan
// PERSIS tidak akan pernah cocok — trigger tidak pernah diklik, modal
// tidak pernah terbuka. Field tetap di nilai default SATUSEHAT ("Kelas
// 8"), dan verifikasi lama (page.getByText(kelasTarget) page-wide) malah
// salah tangkap teks "Kelas 9" dari langkah filter sebelumnya yang masih
// ada di DOM — persis pola bug yang sama seperti kasus dropdown Sekolah
// (BACA_INI v0.13: markup "Sekolah <!----> " juga gagal cocok exact-text
// karena elemen tambahan/whitespace di sekitarnya).
//
// Perbaikan definitif: TIDAK pakai Playwright getByText sama sekali
// untuk heading ini. Cari lewat DOM langsung (document.querySelectorAll),
// cocokkan heading yang teksnya trim() lalu DIAWALI "Jenjang Pendidikan"
// (menoleransi tanda bintang/spasi apa pun di belakangnya), ambil
// sibling elemen berikutnya sebagai trigger. Verifikasi SETELAH memilih
// juga membaca ulang teks TEPAT di trigger field ini lewat jalur DOM
// yang sama — bukan mencari teks di seluruh halaman — supaya tidak
// mungkin salah tangkap elemen lain yang kebetulan teksnya sama.
async function bacaTeksSetelahHeading(page, awalanHeading) {
  return page.evaluate((awalan) => {
    const semua = Array.from(document.querySelectorAll('[class*="font-semibold"]'));
    for (const heading of semua) {
      const teks = (heading.textContent || '').replace(/\s+/g, ' ').trim();
      if (teks.toLowerCase().startsWith(awalan.toLowerCase())) {
        let sib = heading.nextSibling;
        while (sib && sib.nodeType !== 1) sib = sib.nextSibling;
        return sib ? (sib.textContent || '').replace(/\s+/g, ' ').trim() : null;
      }
    }
    return null;
  }, awalanHeading);
}

// v0.23: sama seperti bacaTeksSetelahHeading, tapi juga membaca .value
// kalau sibling-nya (atau elemen di dalamnya) adalah <input>/<textarea>
// asli — karena textContent SELALU KOSONG untuk elemen form seperti
// itu (isinya ada di properti .value, bukan sebagai teks anak). Field
// "Detail Alamat Domisili" ternyata gagal terdeteksi terisi lewat
// bacaTeksSetelahHeading kalau dia berupa input/textarea, bukan <div>
// seperti "Alamat Domisili" — makanya dibuatkan versi universal ini.
async function bacaNilaiSetelahHeading(page, awalanHeading) {
  return page.evaluate((awalan) => {
    const semua = Array.from(document.querySelectorAll('[class*="font-semibold"]'));
    for (const heading of semua) {
      const teks = (heading.textContent || '').replace(/\s+/g, ' ').trim();
      if (teks.toLowerCase().startsWith(awalan.toLowerCase())) {
        let sib = heading.nextSibling;
        while (sib && sib.nodeType !== 1) sib = sib.nextSibling;
        if (!sib) return null;
        if (sib.tagName === 'INPUT' || sib.tagName === 'TEXTAREA') return (sib.value || '').trim();
        const inputDalam = sib.querySelector && sib.querySelector('input, textarea');
        if (inputDalam) return (inputDalam.value || '').trim();
        return (sib.textContent || '').replace(/\s+/g, ' ').trim();
      }
    }
    return null;
  }, awalanHeading);
}

async function klikTriggerSetelahHeading(page, awalanHeading) {
  const handle = await page.evaluateHandle((awalan) => {
    const semua = Array.from(document.querySelectorAll('[class*="font-semibold"]'));
    for (const heading of semua) {
      const teks = (heading.textContent || '').replace(/\s+/g, ' ').trim();
      if (teks.toLowerCase().startsWith(awalan.toLowerCase())) {
        let sib = heading.nextSibling;
        while (sib && sib.nodeType !== 1) sib = sib.nextSibling;
        return sib || null;
      }
    }
    return null;
  }, awalanHeading);
  return handle.asElement();
}

async function pilihJenjangPendidikanPendukung(page, kelasTarget, patient) {
  const target = String(kelasTarget || '').trim();

  // v0.50: dulu cuma SEKALI baca sebelum menyimpulkan perlu diklik ulang
  // — di modal Konfirmasi Kehadiran, field ini kadang masih dalam proses
  // auto-terisi ulang oleh Vue saat pertama dibaca (lihat catatan v0.50
  // di isiDataPendukungPadaKonfirmasiHadir). Polling singkat dulu supaya
  // tidak salah menyimpulkan "belum sesuai" padahal cuma telat render.
  let nilaiAwal = null;
  const batasAwal = Date.now() + 1200;
  while (Date.now() < batasAwal) {
    nilaiAwal = await bacaTeksSetelahHeading(page, 'Jenjang Pendidikan').catch(() => null);
    if (nilaiAwal && nilaiAwal === target) {
      console.log(`✓ Jenjang Pendidikan sudah sesuai: ${target}`);
      return true;
    }
    if (nilaiAwal && !/^pilih\b/i.test(nilaiAwal)) break; // sudah ada nilai (walau beda) — bukan transisi kosong, tak perlu polling lagi
    await page.waitForTimeout(200);
  }

  const trigger = await klikTriggerSetelahHeading(page, 'Jenjang Pendidikan');
  if (!trigger) {
    console.log('  ❌ Trigger Jenjang Pendidikan tidak ditemukan di DOM sama sekali.');
    await simpanDebugDropdown(page, 'jenjang-pendidikan-trigger-tidak-ada', patient, null);
    return false;
  }
  const dalamHandle = await trigger.evaluateHandle(el => (el.querySelector && el.querySelector('.cursor-pointer')) || el).catch(() => null);
  const klikTarget = (dalamHandle && dalamHandle.asElement()) || trigger;

  // Sinyal unik modal benar2 terbuka: kotak pencarian "Cari jenjang
  // pendidikan" (teks ini TIDAK ada di trigger, beda dengan judul modal
  // yang teksnya sama persis dengan placeholder trigger — ambigu kalau
  // dipakai untuk deteksi).
  // v0.33: dulu hanya dicoba 2x klik, dan kalau modal TETAP tidak
  // terbuka, kode lanjut mencari opsi di scope=page (seluruh halaman)
  // — ini berisiko mengklik elemen "Kelas X" yang SALAH di tempat lain
  // di halaman (verifikasi baru gagal belakangan, state halaman sudah
  // terlanjur kacau — kemungkinan penyebab "Tahap Isi data pendukung
  // tidak muncul" pada siswa2 lain). Sekarang: coba klik trigger sampai
  // 3x dengan jeda lebih panjang; kalau modal TETAP tidak terbuka,
  // GAGAL BERSIH di sini juga (jangan lanjut menebak di scope=page).
  const searchBox = page.locator('input[placeholder*="Cari jenjang" i]').last();
  let modalTerbuka = false;
  for (let percobaan = 1; percobaan <= 3; percobaan++) {
    await klikTarget.click({ force:true }).catch(async () => {
      await klikTarget.evaluate(el => el.click()).catch(() => {});
    });
    await page.waitForTimeout(450 + percobaan * 200);
    if (await visible(searchBox, 2000)) { modalTerbuka = true; break; }
    console.log(`  ...modal Jenjang Pendidikan belum terbuka (percobaan ${percobaan}/3), coba lagi...`);
  }

  if (!modalTerbuka) {
    console.log('  ❌ Modal "Pilih jenjang pendidikan" tidak terbuka setelah 3x percobaan — dihentikan (tidak mencoba scope halaman penuh).');
    await simpanDebugDropdown(page, 'jenjang-pendidikan-modal-tidak-terbuka', patient, null);
    return false;
  }

  console.log('✓ Modal "Pilih jenjang pendidikan" terbuka');
  await searchBox.fill(target).catch(() => {});
  await page.waitForTimeout(400);
  let scope = page;
  for (const xp of ['xpath=ancestor::*[@role="dialog"][1]', 'xpath=ancestor::div[contains(@class,"fixed")][1]']) {
    try {
      const s = searchBox.locator(xp).first();
      if ((await s.count()) && await visible(s, 200)) { scope = s; break; }
    } catch (_) {}
  }

  const option = scope.getByText(rxExact(target)).last();
  if (!(await visible(option, 2500))) {
    console.log(`  ❌ Opsi "${target}" tidak ditemukan di modal Jenjang Pendidikan.`);
    await simpanDebugDropdown(page, 'jenjang-pendidikan-opsi-tidak-ada', patient, null);
    return false;
  }
  // v0.43: option.click({force:true}) berulang kali gagal dengan error
  // "Element is outside of the viewport" — opsi ini ada di dalam daftar
  // hasil pencarian yang scroll-nya terpisah dari halaman utama, dan
  // scrollIntoViewIfNeeded() Playwright tidak selalu berhasil membawanya
  // ke area yang bisa diklik. Pola yang SUDAH TERBUKTI stabil di
  // pilihOpsiDiPanel() (dropdown Sekolah/Kelas) dipakai di sini juga:
  // scroll eksplisit lewat evaluate + klik lewat koordinat tengah
  // elemennya (page.mouse.click), bukan Locator.click().
  //
  // v0.54: dump nyata (folder debug, kasus run batch 50 siswa
  // 2026-09-16) membuktikan klik-koordinat ini BISA gagal mendarat sama
  // sekali — screenshot & HTML debug menunjukkan modal MASIH TERBUKA
  // PENUH dan opsi masih terlihat belum terklik saat verifikasi
  // menyerah (bukan soal Vue telat commit teks seperti dugaan v0.47).
  // Polanya selalu muncul tepat setelah recovery "reload halaman
  // penuh" di tutupModalTersisa() — dugaan: micro-layout-shift pasca
  // reload membuat boundingBox() yang dibaca sesaat sebelum klik jadi
  // basi. Sekarang: verifikasi & percobaan klik digabung jadi SATU
  // LOOP sampai 2x percobaan, strategi klik BERBEDA tiap percobaan
  // (percobaan 1: koordinat mouse seperti sebelumnya — cocok untuk
  // kasus viewport v0.43; percobaan 2 kalau masih gagal: Locator
  // .click({force:true}) yang auto-recompute posisi tepat sebelum
  // klik, dipakai sebagai fallback karena TIDAK bergantung pada
  // boundingBox yang mungkin sudah basi). Tiap percobaan tetap scroll
  // ulang dulu supaya posisi selalu dihitung segar.
  let nilaiAkhir = null;
  for (let percobaanKlik = 1; percobaanKlik <= 2; percobaanKlik++) {
    await option.evaluate(el => el.scrollIntoView({ block: 'center' })).catch(() => {});
    await page.waitForTimeout(150);

    if (percobaanKlik === 1) {
      const boxOpsi = await option.boundingBox().catch(() => null);
      if (boxOpsi) {
        await page.mouse.click(boxOpsi.x + boxOpsi.width / 2, boxOpsi.y + boxOpsi.height / 2).catch(() => {});
      } else {
        await option.click({ force: true }).catch(() => {});
      }
    } else {
      console.log('  ...klik koordinat belum terverifikasi, coba fallback Locator.click({force:true})...');
      await option.click({ force: true, timeout: 2000 }).catch(async () => {
        await option.evaluate(el => el.click()).catch(() => {});
      });
    }
    await page.waitForTimeout(450);

    // Verifikasi PALING PENTING: baca ulang teks TEPAT di trigger field
    // ini lewat jalur DOM yang sama (bukan cari page-wide) — supaya tidak
    // mungkin salah tangkap elemen "Kelas X" lain yang kebetulan sama teksnya.
    // v0.47: dulu cuma SEKALI baca setelah 450ms tetap — di sesi yang
    // render-nya lambat (lihat catatan v0.47 di isiTanggalLahir), Vue
    // kadang belum sempat commit ulang teks trigger di titik itu padahal
    // klik-nya sendiri sudah benar, jadi verifikasi gagal PADAHAL opsinya
    // sebetulnya sudah terpilih. Sekarang: polling sampai ~2 detik.
    const batasVerifikasi = Date.now() + 2000;
    while (Date.now() < batasVerifikasi) {
      nilaiAkhir = await bacaTeksSetelahHeading(page, 'Jenjang Pendidikan').catch(() => null);
      if (nilaiAkhir && nilaiAkhir === target) {
        console.log(`✓ Jenjang Pendidikan dipilih: ${target}`);
        return true;
      }
      await page.waitForTimeout(200);
    }
  }

  console.log(`  ❌ Setelah klik opsi (2x percobaan, 2 strategi), trigger Jenjang Pendidikan masih menunjukkan "${nilaiAkhir}" (bukan "${target}").`);
  await simpanDebugDropdown(page, 'jenjang-pendidikan-tidak-terverifikasi', patient, null);
  return false;
}

function dataText(patient, key, fallback = '') {
  const v = patient && patient[key] != null ? String(patient[key]).trim() : '';
  return v || fallback;
}

function isYa(value) {
  return /^(ya|y|yes|1|true|sama|sama dengan sekolah)$/i.test(String(value || '').trim());
}

// ================================================================
// CHECKBOX "ALAMAT DOMISILI SAMA DENGAN ALAMAT SEKOLAH" — v0.19
// ================================================================
// Dump HTML asli mengonfirmasi: kotak checkbox-nya adalah <div> POLOS
// tanpa role/aria-checked/class apa pun yang mengandung kata
// "checkbox" — jadi centangCheckboxDekatTeks() v0.18 (yang mencari
// selector2 semacam itu) tidak akan pernah menemukannya. Kotaknya juga
// ber-class "pointer-events-none", artinya klik WAJIB menyasar baris
// pembungkusnya (div flex items-center), bukan kotak kecilnya sendiri.
// Baris ini juga sempat ber-class "opacity-30" (nonaktif) di dump
// kegagalan kemarin — kemungkinan besar karena Jenjang Pendidikan
// belum benar2 terisi saat itu; sekarang ditunggu dulu sampai aktif.
// ================================================================
// CHECKBOX "ALAMAT DOMISILI SAMA DENGAN ALAMAT SEKOLAH" — v0.20
// ================================================================
// Dump HTML memastikan struktur persisnya:
//   <div class="flex gap-2 relative items-center">
//     <div><div class="w-[18px] h-[18px] ... pointer-events-none"></div></div>
//     <div><div class="... opacity-30">Alamat domisili sama dengan alamat sekolah</div>...</div>
//   </div>
// Klik ke SELURUH baris (v0.18/v0.19) memusatkan klik di tengah baris —
// karena teks labelnya jauh lebih lebar dari kotak checkbox, titik
// tengah itu kemungkinan besar jatuh di AREA TEKS, bukan di kotaknya,
// dan handler klik Vue-nya kemungkinan cuma terpasang di wrapper
// kotak (child pertama baris), bukan di seluruh baris. v0.20 sekarang
// klik SPESIFIK ke wrapper kotak itu (child pertama baris — bukan
// <div class="...pointer-events-none"> itu sendiri, karena itu memang
// sengaja tidak bisa menerima klik, tapi div PEMBUNGKUSnya bisa).
// Waktu tunggu "opacity-30" juga diperpanjang 8 -> 15 detik, karena log
// terakhir menunjukkan baris ini baru benar2 aktif SETELAH loop lama
// menyerah (kemungkinan field ini bergantung pada validasi Jenjang
// Pendidikan yang baru benar2 diperbaiki di v0.20 ini).
// v0.25: dijadikan fungsi generik supaya bisa dipakai untuk checkbox
// custom LAIN yang polanya sama — terbukti checkbox "Peserta memahami
// & bersedia untuk menjalani prosedur CKG" di modal Konfirmasi Hadir
// JUGA gagal tercentang lewat ensureCheckboxByText() lama (yang cuma
// mengenali <input type="checkbox"> literal), persis pola yang sama
// dengan checkbox alamat sebelumnya — tombol "Hadir" tetap abu-abu
// (disabled) walau bot mengira sudah mencentangnya, karena klik lama
// kemungkinan besar meleset atau tidak benar2 memicu handler Vue-nya.
// ================================================================
// CHECKBOX PERSETUJUAN CKG — <input type="checkbox"> ASLI, v0.26
// ================================================================
// Dump HTML mengonfirmasi checkbox "Peserta memahami & bersedia..."
// TERNYATA <input type="checkbox" name="verify"> ASLI — beda total
// dari checkbox alamat (yang <div> custom). Tapi teks labelnya adalah
// <div> SIBLING dari container checkbox (bukan turunan/descendant),
// jadi centangCheckboxBaris() (yang mencari ancestor flex+items-center
// dari teks) salah sasaran untuk struktur ini.
// Lebih penting lagi: klik lama (ensureCheckboxByText, lewat el.click()
// dari DALAM JavaScript halaman via page.evaluate) menghasilkan event
// isTrusted:false. Untuk field bernama "verify" (kemungkinan besar
// pakai library validasi form), event sintetis semacam ini kadang
// tidak dianggap sah oleh validasi — cb.checked bisa saja sempat true
// tapi tombol Hadir tetap disabled karena state form-nya tidak ikut
// ter-update. Klik lewat Playwright (ElementHandle.click) mengirim
// event mouse SUNGGUHAN (isTrusted:true) yang identik dengan klik
// manusia asli — jauh lebih mungkin dianggap sah oleh validasi apa pun.
async function centangInputCheckboxDekatTeks(page, textRegex, patient, labelDebug) {
  const teks = page.getByText(textRegex).last();
  if (!(await visible(teks, 3000))) return false;
  await teks.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(150);

  const inputHandle = await teks.evaluateHandle((node, sel) => {
    const cari = el => (el && el.querySelector) ? el.querySelector(sel) : null;
    let el = node.nodeType === 3 ? node.parentElement : node;
    for (let depth = 0; el && depth < 6; depth++, el = el.parentElement) {
      const langsung = cari(el);
      if (langsung) return langsung;
      for (let sib = el.previousElementSibling; sib; sib = sib.previousElementSibling) {
        const f = cari(sib);
        if (f) return f;
      }
      for (let sib = el.nextElementSibling; sib; sib = sib.nextElementSibling) {
        const f = cari(sib);
        if (f) return f;
      }
    }
    return null;
  }, 'input[type="checkbox"]');

  const inputEl = inputHandle.asElement();
  if (!inputEl) {
    await simpanDebugDropdown(page, `checkbox-${labelDebug}-input-tidak-ada`, patient, null);
    return false;
  }

  // v0.50: ditemukan lewat log nyata (SANDI ARDIANSAH) — checkbox ini
  // bisa masih ter-disable kalau field lain di atasnya (di form Isi
  // Data Pendukung yang baru diisi ulang di modal Konfirmasi Kehadiran)
  // belum selesai divalidasi Vue. Klik ke checkbox yang masih disabled
  // tidak berefek apa pun (checked tetap false tanpa error). Tunggu
  // sampai 5 detik sebelum mulai mengklik.
  const batasDisabled = Date.now() + 5000;
  while (Date.now() < batasDisabled) {
    const disabled = await inputEl.evaluate(el => el.disabled).catch(() => false);
    if (!disabled) break;
    console.log(`  ...checkbox ${labelDebug} masih disabled, menunggu field lain selesai divalidasi...`);
    await page.waitForTimeout(400);
  }

  const sudahCentang = await inputEl.evaluate(el => el.checked).catch(() => false);
  if (sudahCentang) return true;

  await inputEl.scrollIntoViewIfNeeded().catch(() => {});
  await inputEl.click({ force:true }).catch(() => {});
  await page.waitForTimeout(300);

  let hasil = await inputEl.evaluate(el => el.checked).catch(() => false);
  if (hasil) return true;

  // Fallback: klik div visual "check" di sampingnya (di dump HTML ada
  // <div class="check"> bersebelahan dengan input-nya) — jaga2 kalau
  // handler klik yang sebenarnya ada di elemen visual itu.
  try {
    const divCheckHandle = await inputEl.evaluateHandle(el => el.parentElement && el.parentElement.querySelector('.check'));
    const divCheckEl = divCheckHandle.asElement();
    if (divCheckEl) {
      await divCheckEl.click({ force:true }).catch(() => {});
      await page.waitForTimeout(300);
      hasil = await inputEl.evaluate(el => el.checked).catch(() => false);
      if (hasil) return true;
    }
  } catch (_) {}

  await simpanDebugDropdown(page, `checkbox-${labelDebug}-masih-gagal`, patient, null);
  return false;
}

async function centangCheckboxBaris(page, textRegex, patient, labelDebug) {
  const teks = page.getByText(textRegex).last();
  if (!(await visible(teks, 3000))) return false;
  await teks.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(150);

  const barisHandle = await teks.evaluateHandle(node => {
    let el = node.nodeType === 3 ? node.parentElement : node;
    for (let i = 0; i < 6 && el; i++, el = el.parentElement) {
      const cls = String(el.className || '');
      if (/flex/.test(cls) && /items-center/.test(cls)) return el;
    }
    return node.parentElement ? node.parentElement.parentElement : node;
  });
  const baris = barisHandle.asElement();
  if (!baris) return false;

  // Tunggu baris ini aktif (bukan opacity-30) sampai 15 detik — kalau
  // memang tidak pernah opacity-30, loop ini langsung lolos di percobaan
  // pertama, jadi aman dipakai untuk checkbox mana pun.
  const mulai = Date.now();
  while (Date.now() - mulai < 15000) {
    const nonaktif = await baris.evaluate(el => /opacity-30/.test(el.innerHTML || '')).catch(() => false);
    if (!nonaktif) break;
    console.log(`  ...checkbox ${labelDebug} masih nonaktif (opacity-30), menunggu field lain terisi lengkap...`);
    await page.waitForTimeout(500);
  }

  // Klik SPESIFIK ke wrapper kotak (child pertama baris), bukan seluruh
  // baris — kotak checkbox jauh lebih sempit dari teks labelnya, jadi
  // klik di tengah baris kemungkinan besar meleset ke area teks.
  const kotakWrapperHandle = await baris.evaluateHandle(el => (el.children && el.children[0]) || el).catch(() => null);
  const kotakWrapper = (kotakWrapperHandle && kotakWrapperHandle.asElement()) || baris;

  const ambilSnapshotKotak = async () => baris.evaluate(el => {
    const kotak = el.querySelector('div > div');
    return kotak ? kotak.outerHTML : '';
  }).catch(() => '');

  const sebelum = await ambilSnapshotKotak();
  await kotakWrapper.click({ force:true }).catch(async () => {
    await kotakWrapper.evaluate(el => el.click()).catch(() => {});
  });
  await page.waitForTimeout(350);
  let sesudah = await ambilSnapshotKotak();
  if (sesudah && sesudah !== sebelum) return true;

  // Fallback 1: klik seluruh baris (kalau ternyata handler-nya memang di baris).
  await baris.click({ force:true }).catch(async () => {
    await baris.evaluate(el => el.click()).catch(() => {});
  });
  await page.waitForTimeout(350);
  sesudah = await ambilSnapshotKotak();
  if (sesudah && sesudah !== sebelum) return true;

  // Fallback 2: klik koordinat tepat di kotak kecil.
  try {
    const box = await kotakWrapper.boundingBox();
    if (box) {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(350);
      sesudah = await ambilSnapshotKotak();
      if (sesudah && sesudah !== sebelum) return true;
    }
  } catch (_) {}

  await simpanDebugDropdown(page, `checkbox-${labelDebug}-masih-gagal`, patient, null);
  return false;
}

// v0.57: STRUKTUR ASLI DITEMUKAN dari screenshot + dump nyata (2026-09-11)
// — field "Alamat Domisili" TERNYATA BUKAN dropdown inline (div.absolute
// di dalam wadah) seperti Sekolah/Kelas, melainkan MODAL TERPUSAT
// tersendiri berjudul "Pilih Lokasi" dengan:
//   - kotak pencarian <input placeholder="Cari Kecamatan"> (placeholder
//     berubah sesuai tingkat yang sedang dipilih: Provinsi/Kabupaten/
//     Kecamatan/Kelurahan),
//   - baris breadcrumb tingkat yang SUDAH dipilih (mis. "Bali",
//     "Kab. Bangli") tetap terlihat di atas daftar,
//   - daftar opsi tingkat SEKARANG ("Daftar Kecamatan" -> Bangli,
//     Kintamani, Susut, Tembuku, ...).
// Modal ini TETAP TERBUKA sepanjang 4 tingkat (tidak tertutup di antara
// pilihan) — breadcrumb "Bali" + "Kab. Bangli" terlihat BERSAMAAN saat
// user sedang memilih Kecamatan, membuktikan satu sesi modal dipakai
// untuk semua tingkat. Fungsi lama (bukaCombobox/ketikFilterDiPanel/
// pilihOpsiDiPanel — dibangun utk pola dropdown inline Sekolah/Kelas)
// TIDAK COCOK untuk modal ini, makanya selalu gagal di "panel tidak
// terbuka" walau sebenarnya modalnya SUDAH kebuka (cuma beda struktur,
// bukan div.absolute di dalam wadah).
//
// Kalau di tengah jalan gagal, modal SENGAJA ditutup paksa (Escape) dulu
// sebelum melapor gagal — supaya form di belakangnya tidak ketutupan
// modal saat alur fallback (centang checkbox) dijalankan.
async function tutupModalLokasiPaksa(page) {
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(200);
}

async function bukaModalAlamatDomisili(page, wadah, diag) {
  const trigger = wadah.locator('div.cursor-pointer').first();
  diag.triggerDitemukan = await visible(trigger, 1500);
  if (diag.triggerDitemukan) {
    await trigger.scrollIntoViewIfNeeded().catch(() => {});
    await trigger.click({ force: true }).catch(() => {});
  } else {
    await wadah.click({ force: true }).catch(() => {});
  }

  const cariInput = page.locator('input[placeholder^="Cari"]').first();
  diag.panelTerbuka = await tungguElemenMuncul(page, cariInput, 5000, 'kotak pencarian modal Pilih Lokasi');
  return diag.panelTerbuka;
}

async function ketikDanCariOpsi(page, queryText, matchText, diag) {
  const cariInput = page.locator('input[placeholder^="Cari"]').first();
  diag.inputPencarian = await visible(cariInput, 2000);
  if (!diag.inputPencarian) return null;

  await cariInput.click({ force: true }).catch(() => {});
  await cariInput.fill('').catch(() => {});
  await cariInput.type(String(queryText), { delay: 30 }).catch(async () => {
    await cariInput.fill(String(queryText)).catch(() => {});
  });
  await cariInput.evaluate(el => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }).catch(() => {});
  await page.waitForTimeout(600);

  // Exact-match dulu (rxExact, toleran whitespace/comment-node Vue);
  // scoped ke elemen paling dalam yang teksnya PERSIS match supaya tidak
  // kena container besar (breadcrumb+daftar) yang juga "mengandung" teks
  // itu tapi bukan barisnya sendiri.
  const exact = rxExact(matchText);
  const kandidat = page.locator('div, li, span, p, button').filter({ hasText: exact });
  const n = await kandidat.count();
  for (let i = n - 1; i >= 0; i--) {
    const el = kandidat.nth(i);
    if (await visible(el, 250)) return el;
  }

  // Fallback: lucuti prefix administratif dari MATCH TEXT (bukan query),
  // cari kandidat yang mengandung kata itu (word-boundary) dan panjang
  // teksnya wajar (<=80 karakter) supaya tidak kena container besar.
  const stripped = String(matchText).trim().replace(/^(kab\.|kabupaten|kota|kec\.|kecamatan|desa|kelurahan)\s*/i, '');
  if (stripped) {
    const reStripped = new RegExp('\\b' + stripped.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
    const kandidat2 = page.locator('div, li, span, p, button').filter({ hasText: reStripped });
    const n2 = await kandidat2.count();
    const layak = [];
    for (let i = n2 - 1; i >= 0; i--) {
      const el = kandidat2.nth(i);
      if (!(await visible(el, 200))) continue;
      const txt = ((await el.innerText().catch(() => '')) || '').trim();
      if (!txt || txt.length > 80) continue;
      layak.push({ el, txt });
    }
    // v0.60: DITEMUKAN dari log nyata (2026-09-12) — untuk nama daerah
    // yang punya DUA entitas berbeda dengan kata dasar sama (mis. "Kab.
    // Tasikmalaya" vs "Kota Tasikmalaya"), fallback lama asal ambil
    // kandidat manapun yang mengandung kata itu — dan TERBUKTI salah
    // pilih "Kota Tasikmalaya" padahal Kecamatan Pagerageung ada di
    // KABUPATEN Tasikmalaya. Prioritaskan kandidat berawalan "Kab."/
    // "Kabupaten" dulu; kalau tidak ada baru pakai kandidat lain apa
    // adanya (mis. utk kecamatan/desa yang memang tidak ambigu).
    const prioritasKab = layak.find(k => /^kab(\.|upaten)?\b/i.test(k.txt));
    if (prioritasKab) return prioritasKab.el;
    if (layak.length) return layak[0].el;
  }
  return null;
}

// v0.59: DITAMBAHKAN setelah fallback prefix-strip (v0.58) TERNYATA MASIH
// GAGAL terus-menerus untuk "Tasikmalaya" walau kotak pencarian & panel
// terbukti ketemu (lihat log 2026-09-12). Dugaan barunya: kotak pencarian
// situs ini kemungkinan besar MENCOCOKKAN DARI AWAL KATA (prefix-search),
// BUKAN substring — jadi mengetik "Tasikmalaya" TIDAK PERNAH memunculkan
// opsi "Kab. Tasikmalaya" di hasil filter SAMA SEKALI (bukan soal
// selector-nya salah, tapi opsinya memang tidak pernah dirender karena
// kefilter oleh situs sendiri). Solusi: coba ULANG mengetik dengan
// beberapa VARIAN PREFIX yang lazim dipakai administrasi Indonesia (mis.
// "Kab. Tasikmalaya", "Kabupaten Tasikmalaya") sampai salah satu query
// benar2 memunculkan opsinya di panel.
async function pilihOpsiModalLokasi(page, target, diag, prefixVariants = []) {
  const queries = [String(target), ...prefixVariants.map(p => p + target)];
  let opsi = null;
  let queryBerhasil = null;
  for (const q of queries) {
    opsi = await ketikDanCariOpsi(page, q, target, diag);
    if (opsi) { queryBerhasil = q; break; }
  }

  if (!opsi) {
    diag.optionDitemukan = false;
    return false;
  }
  diag.optionDitemukan = true;
  if (queryBerhasil !== String(target)) {
    console.log(`  ℹ Opsi "${target}" tidak ketemu lewat pencarian polos — ditemukan setelah dicari sebagai "${queryBerhasil}".`);
  }

  await opsi.scrollIntoViewIfNeeded().catch(() => {});
  const box = await opsi.boundingBox().catch(() => null);
  if (box) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2).catch(() => {});
  } else {
    await opsi.click({ force: true }).catch(() => {});
  }
  await page.waitForTimeout(500);
  diag.terpilih = true;
  return true;
}

async function isiAlamatDomisiliCascading(page, patient) {
  const HEADING = 'Alamat Domisili';
  // v0.59: atas instruksi eksplisit user (2026-09-12) — cukup isi
  // Provinsi s/d Kecamatan (3 tingkat). Desa/Kelurahan TIDAK diisi lagi.
  const levels = [
    { label: 'Provinsi',        key: 'domisili_provinsi',  fallback: DEFAULT_DOMISILI.provinsi,  prefixVariants: [] },
    { label: 'Kabupaten/Kota',  key: 'domisili_kabupaten', fallback: DEFAULT_DOMISILI.kabupaten, prefixVariants: [] },
    { label: 'Kecamatan',       key: 'domisili_kecamatan', fallback: DEFAULT_DOMISILI.kecamatan, prefixVariants: [] },
    // v0.60: DIKEMBALIKAN — bukti nyata dari log (2026-09-12): walau
    // Provinsi+Kabupaten+Kecamatan SUDAH terpilih semua ("✓" ketiganya),
    // situs TETAP menampilkan "Domisili tidak boleh kosong" dan tombol
    // Selanjutnya TETAP disabled. Ini membuktikan situs mewajibkan
    // sampai tingkat Desa/Kelurahan untuk alamat dianggap lengkap —
    // berhenti di Kecamatan (permintaan sebelumnya) TIDAK CUKUP.
    { label: 'Desa/Kelurahan',  key: 'domisili_desa',      fallback: DEFAULT_DOMISILI.desa,      prefixVariants: [] },
  ];

  const diagWadah = { label: HEADING, labelDitemukan: false, wadahDitemukan: false };
  const wadah = await cariWadahCombobox(page, HEADING, diagWadah);
  if (!wadah) {
    console.log(`  ❌ Wadah dropdown "${HEADING}" tidak ditemukan — tidak bisa mengisi cascading alamat domisili.`);
    await simpanDebugDropdown(page, 'alamat-domisili-wadah-tidak-ada', patient, null);
    return { ok:false, message:'Wadah Alamat Domisili tidak ditemukan' };
  }

  const levelDiagAwal = { label: `Alamat Domisili - buka modal`, labelDitemukan:true, wadahDitemukan:true, triggerDitemukan:false, panelTerbuka:false };
  const modalTerbuka = await bukaModalAlamatDomisili(page, wadah, levelDiagAwal);
  if (!modalTerbuka) {
    console.log('  ❌ Modal "Pilih Lokasi" Alamat Domisili tidak terbuka.');
    await kumpulkanDiagnostikHalaman(page, levelDiagAwal);
    await simpanDebugDropdown(page, 'alamat-domisili-modal-gagal-buka', patient, wadah);
    cetakDiagnostik('Alamat Domisili - buka modal', levelDiagAwal);
    return { ok:false, message:'Modal Pilih Lokasi Alamat Domisili gagal terbuka' };
  }

  for (const lvl of levels) {
    const target = dataText(patient, lvl.key, lvl.fallback);
    const levelDiag = {
      label: `Alamat Domisili - ${lvl.label}`, optionText: target,
      labelDitemukan: true, wadahDitemukan: true, triggerDitemukan: true,
      panelTerbuka: true, inputPencarian: false, optionDitemukan: false, terpilih: false
    };

    // v0.58: DITERAPKAN dari bot "CKG Dewasa" yang sudah terbukti
    // berhasil — kegagalan di satu tingkat kadang cuma gangguan sesaat
    // render/timing (nilai yang SAMA bisa berhasil di percobaan
    // berikutnya), bukan soal datanya salah. Retry ringan 3x sebelum
    // benar-benar menyerah di tingkat ini.
    let pilih = false;
    for (let percobaan = 1; percobaan <= 3 && !pilih; percobaan++) {
      pilih = await pilihOpsiModalLokasi(page, target, levelDiag, lvl.prefixVariants || []);
      if (!pilih && percobaan < 3) await page.waitForTimeout(500 * percobaan);
    }

    if (!pilih) {
      console.log(`  ❌ Opsi "${target}" (${lvl.label}) tidak ditemukan/gagal dipilih di modal Pilih Lokasi (setelah 3x percobaan).`);
      await kumpulkanDiagnostikHalaman(page, levelDiag);
      await simpanDebugDropdown(page, `alamat-domisili-modal-opsi-gagal-${lvl.label}`, patient, null);
      cetakDiagnostik(`Alamat Domisili - ${lvl.label}`, levelDiag);
      await tutupModalLokasiPaksa(page);
      return { ok:false, message:`Alamat Domisili tingkat ${lvl.label} ("${target}") gagal dipilih di modal` };
    }

    console.log(`  ✓ Alamat Domisili - ${lvl.label}: "${target}" dipilih.`);
    await page.waitForTimeout(300);
  }

  // Setelah tingkat terakhir (Desa/Kelurahan), modal semestinya menutup
  // sendiri. Kalau ternyata masih terbuka, tutup paksa supaya tidak
  // menghalangi langkah berikutnya (Detail Alamat Domisili, Selanjutnya).
  const cariInputMasihAda = await visible(page.locator('input[placeholder^="Cari"]').first(), 800);
  if (cariInputMasihAda) {
    console.log('  ℹ Modal Pilih Lokasi masih terbuka setelah tingkat terakhir — ditutup manual.');
    await tutupModalLokasiPaksa(page);
  }

  await page.waitForTimeout(300);
  const teksAkhir = await bacaTeksTrigger(wadah);
  console.log(`  ✓ Alamat Domisili lengkap terisi lewat cascading: "${teksAkhir}"`);
  return { ok:true, teks:teksAkhir };
}

async function centangAlamatSamaSekolah(page, patient) {
  return centangCheckboxBaris(page, /^Alamat domisili sama dengan alamat sekolah$/i, patient, 'alamat');
}


async function isiDataPendukung(page, patient) {
  await jagaSudahDiperiksa(page);
  // Nilai dari Excel/Word PUSAKA diprioritaskan. Bila kosong, gunakan default alur sekolah.
  const statusPernikahan = dataText(patient, 'status_pernikahan', 'Belum Menikah');
  const disabilitas = dataText(patient, 'penyandang_disabilitas', 'Tidak memiliki disabilitas');
  const pekerjaan = dataText(patient, 'pekerjaan', 'Pelajar');
  const alamatSama = dataText(patient, 'alamat_sama_sekolah', 'Ya');
  const detailAlamat = dataText(patient, 'detail_alamat_domisili', 'Kecamatan Pagerageung');

  // v0.38: dump HTML nyata membuktikan field ini class="bg-disabled" —
  // DIV BIASA baca-saja (bukan dropdown yang bisa diklik sama sekali),
  // otomatis terisi dari data Dukcapil. Bedanya dengan field serupa di
  // bawah (Penyandang disabilitas, dst): field itu KEBETULAN sudah ada
  // isinya, sedangkan Status Pernikahan bisa saja KOSONG untuk siswa
  // tertentu (wajar — banyak siswa memang belum tercatat status
  // pernikahannya). Field ini juga TIDAK ada tanda bintang (*) wajib —
  // beda dari field lain yang wajib — mengonfirmasi ini opsional.
  // Kalau tidak bisa dipastikan terisi, JANGAN gagalkan seluruh
  // pendaftaran karenanya — cukup catat peringatan dan lanjut.
  if (!(await chooseOptionFromPlaceholder(page, /^Pilih status pernikahan$/i, statusPernikahan))) {
    if (!(await visible(page.getByText(rxExact(statusPernikahan)).last(), 800))) {
      console.log(`  ⚠ Status Pernikahan tidak terisi/kosong (field ini baca-saja & opsional, dilanjutkan tanpa dianggap gagal).`);
    }
  }

  if (!(await chooseOptionFromPlaceholder(page, /^Pilih.*disabilitas$/i, disabilitas))) {
    if (!(await visible(page.getByText(rxExact(disabilitas)).last(), 800))) {
      await simpanDebugDropdown(page, 'disabilitas-gagal', patient, null);
      return {ok:false,message:`Penyandang disabilitas gagal diisi: ${disabilitas}`};
    }
  }

  // SATUSEHAT sudah mengisi Pekerjaan = Pelajar. Sesuai pemetaan, jangan diubah.
  if (!/^Pelajar$/i.test(pekerjaan)) {
    console.log(`  ℹ Pekerjaan dari import = "${pekerjaan}", tetapi field SATUSEHAT tetap tidak diubah (Pelajar).`);
  }

  if (!(await pilihNamaSekolahPendukung(page, patient.sekolah, patient))) {
    await simpanDebugDropdown(page, 'nama-sekolah-pendukung-gagal', patient, null);
    return {ok:false,message:'Nama Sekolah gagal dipilih'};
  }

  const kelasOk = await pilihJenjangPendidikanPendukung(page, patient.kelas_satusehat, patient);
  if (!kelasOk) {
    return {ok:false,message:'Jenjang pendidikan/kelas gagal dipilih'};
  }

  // Alur yang sudah terpetakan saat ini hanya alamat sama dengan sekolah.
  if (!isYa(alamatSama)) {
    return {
      ok:false,
      message:'Alamat Domisili Sama Sekolah bernilai Tidak. Bot pendaftaran belum boleh menebak struktur alamat manual; ubah menjadi Ya atau petakan form alamat terlebih dulu.'
    };
  }

  // v0.59: atas instruksi eksplisit user (2026-09-12) — checkbox "Alamat
  // domisili sama dengan alamat sekolah" DIABAIKAN SEPENUHNYA, baik saat
  // isi domisili berhasil MAUPUN gagal. Cukup coba isi Provinsi s/d
  // Kecamatan via modal Pilih Lokasi; kalau gagal, TIDAK ada fallback
  // checkbox lagi — biarkan klikSelanjutnya() (v0.56) yang melaporkan
  // dengan jelas kalau form memang belum valid untuk lanjut.
  const domisili = await isiAlamatDomisiliCascading(page, patient);
  if (domisili.ok) {
    console.log('  ✓ Alamat Domisili (Provinsi-Kecamatan) berhasil diisi bot lewat modal Pilih Lokasi.');
  } else {
    console.log(`  ℹ Alamat Domisili gagal diisi lewat modal (${domisili.message}) — checkbox diabaikan, lanjut apa adanya.`);
  }

  const isiDetailSaatIni = await bacaNilaiSetelahHeading(page, 'Detail Alamat Domisili').catch(() => null);
  const detailMasihKosong = !isiDetailSaatIni;

  if (detailMasihKosong) {
    const textareas = page.locator('textarea, input[type="text"]');
    let detail = null;
    const n = await textareas.count();
    for (let i = n - 1; i >= 0; i--) {
      const el = textareas.nth(i);
      if (await visible(el, 200) && await el.isEnabled().catch(() => false)) { detail = el; break; }
    }
    if (!detail) {
      await simpanDebugDropdown(page, 'detail-alamat-tidak-ditemukan', patient, null);
      return {ok:false,message:'Detail Alamat Domisili tidak ditemukan'};
    }
    await detail.fill(detailAlamat);
  } else {
    console.log(`  ℹ Detail Alamat Domisili sudah otomatis terisi ("${isiDetailSaatIni}") — dilewati.`);
  }

  // v0.23: pastikan halaman/modal benar2 di-scroll SAMPAI PALING BAWAH
  // dulu sebelum mencari tombol Selanjutnya — field2 di atas (Alamat
  // Domisili, checkbox, Detail Alamat Domisili) semuanya di atas tombol
  // ini, jadi kalau baru selesai isi field terakhir, posisi scroll
  // belum tentu sudah sampai ke area tombolnya.
  await page.keyboard.press('End').catch(() => {});
  await page.mouse.wheel(0, 4000).catch(() => {});
  await page.waitForTimeout(300);

  if (!(await klikSelanjutnya(page))) {
    await simpanDebugDropdown(page, 'data-pendukung-selanjutnya-gagal', patient, null);
    return {ok:false,message:'Selanjutnya data pendukung gagal (kemungkinan besar form belum valid — lihat log & debug dump)'};
  }

  if (!(await waitText(page, /Berhasil Daftar/i, 6000))) {
    return {ok:false,message:'Popup Berhasil Daftar tidak muncul'};
  }

  const text = await modalTextAround(page, /Berhasil Daftar/i);
  const ticket = ticketFromText(text);
  if (!(await clickText(page, /^Tutup$/i, 2000))) return {ok:false,message:'Tombol Tutup setelah Berhasil Daftar tidak ditemukan'};
  await page.waitForTimeout(600);
  return {ok:true,ticket};
}

// v0.46: BARU DITEMUKAN lewat reproduksi manual (2026-09-08) — untuk
// alur "Data Peserta ditemukan"/"Gunakan Data" (v0.45), modal
// "Konfirmasi Kehadiran" yang muncul setelah klik "Konfirmasi Hadir"
// BUKAN cuma checkbox+tombol Hadir seperti asumsi lama, tapi berisi
// SELURUH "Isi Data Pendukung" lagi (No. Whatsapp Aktif, Status
// Pernikahan, Penyandang Disabilitas, Pekerjaan, Nama Sekolah, Jenjang
// Pendidikan, Alamat Domisili) — field2 yang SAMA persis dengan tahap
// Isi Data Pendukung saat Daftar, tapi harus diisi ULANG di sini.
// Fungsi ini dipanggil kondisional: kalau field "No. Whatsapp Aktif"
// (kosong) terdeteksi di modal, berarti form panjang ini muncul dan
// perlu diisi; kalau tidak ada (alur "not found"/manual lama, yang
// datanya sudah lengkap sejak tahap Daftar), dilewati tanpa error.
async function isiDataPendukungPadaKonfirmasiHadir(page, patient) {
  const waInput = page.locator('input[placeholder*="whatsapp" i]').first();
  if (!(await visible(waInput, 1200))) {
    return { ok:true, ada:false }; // form panjang tidak muncul di modal ini — normal untuk alur lama
  }

  console.log('  ℹ Modal Konfirmasi Kehadiran berisi Isi Data Pendukung lagi — mengisi ulang...');

  // v0.50: ditemukan lewat log nyata (3 siswa berturut-turut gagal di
  // "Jenjang Pendidikan" tepat di modal ini) — begitu modal Konfirmasi
  // Kehadiran terbuka, Vue butuh waktu untuk auto-mengisi ulang field2
  // dari data pendaftaran sebelumnya (Nama Sekolah, Jenjang Pendidikan,
  // dst). Kalau kode langsung membaca nilainya tanpa jeda, kadang masih
  // menangkap state kosong/transisi, sehingga field yang SEBENARNYA
  // sudah benar malah dianggap perlu diklik ulang — dan klik di saat
  // Vue masih sibuk me-render ulang itu yang menyebabkan modal Jenjang
  // Pendidikan gagal terbuka.
  await page.waitForTimeout(500);


  // Tanggal Kehadiran: default platform sudah hari ini. Hanya diubah
  // kalau PUSAKA secara eksplisit mengirim tanggal lain.
  if (patient && patient.tanggal_kehadiran) {
    const tglInput = page.locator('input[type="date"]').first();
    if (await visible(tglInput, 1000)) {
      await tglInput.fill(String(patient.tanggal_kehadiran)).catch(() => {});
      await page.waitForTimeout(200);
    }
  }

  // No. Whatsapp Aktif — kosong di modal ini, wajib diisi manual.
  const waNilai = String(patient.whatsapp || '').replace(/^\+?62/, '').replace(/^0/, '');
  if (!waNilai) return { ok:false, message:'Nomor WhatsApp peserta tidak tersedia di data' };
  await waInput.fill(waNilai);
  await page.waitForTimeout(200);

  const statusPernikahan = dataText(patient, 'status_pernikahan', 'Belum Menikah');
  const disabilitas = dataText(patient, 'penyandang_disabilitas', 'Tidak memiliki disabilitas');
  const pekerjaan = dataText(patient, 'pekerjaan', 'Pelajar');

  if (!(await chooseOptionFromPlaceholder(page, /^Pilih status pernikahan$/i, statusPernikahan))) {
    if (!(await visible(page.getByText(rxExact(statusPernikahan)).last(), 800))) {
      console.log('  ⚠ Status Pernikahan gagal diisi di modal Konfirmasi Kehadiran (dilanjutkan, field opsional).');
    }
  }

  if (!(await chooseOptionFromPlaceholder(page, /^Pilih.*disabilitas$/i, disabilitas))) {
    if (!(await visible(page.getByText(rxExact(disabilitas)).last(), 800))) {
      await simpanDebugDropdown(page, 'konfirmasi-hadir-disabilitas-gagal', patient, null);
      return { ok:false, message:`Penyandang disabilitas gagal diisi di modal Konfirmasi Kehadiran: ${disabilitas}` };
    }
  }

  // Beda dengan tahap Daftar (di sana Pekerjaan dikunci SATUSEHAT =
  // Pelajar, baca-saja) — di modal Konfirmasi Kehadiran field ini
  // BENAR2 berupa modal pencarian yang harus diklik & dipilih.
  if (!(await chooseOptionFromPlaceholder(page, /^Pilih pekerjaan$/i, pekerjaan))) {
    if (!(await visible(page.getByText(rxExact(pekerjaan)).last(), 800))) {
      await simpanDebugDropdown(page, 'konfirmasi-hadir-pekerjaan-gagal', patient, null);
      return { ok:false, message:`Pekerjaan gagal dipilih di modal Konfirmasi Kehadiran: ${pekerjaan}` };
    }
  }

  if (!(await pilihNamaSekolahPendukung(page, patient.sekolah, patient))) {
    await simpanDebugDropdown(page, 'konfirmasi-hadir-nama-sekolah-gagal', patient, null);
    return { ok:false, message:'Nama Sekolah gagal dipilih di modal Konfirmasi Kehadiran' };
  }

  if (!(await pilihJenjangPendidikanPendukung(page, patient.kelas_satusehat, patient))) {
    return { ok:false, message:'Jenjang pendidikan/kelas gagal dipilih di modal Konfirmasi Kehadiran' };
  }

  // v0.59: sama seperti isiDataPendukung() — checkbox diabaikan
  // sepenuhnya. Cukup coba isi Provinsi s/d Kecamatan via modal Pilih
  // Lokasi; kalau gagal, lanjut apa adanya tanpa fallback checkbox.
  const domisiliKonfirmasi = await isiAlamatDomisiliCascading(page, patient);
  if (domisiliKonfirmasi.ok) {
    console.log('  ✓ Alamat Domisili (Provinsi-Kecamatan) berhasil diisi bot lewat modal Pilih Lokasi di modal Konfirmasi Kehadiran.');
  } else {
    console.log(`  ℹ Alamat Domisili gagal diisi lewat modal di modal Konfirmasi Kehadiran (${domisiliKonfirmasi.message}) — checkbox diabaikan, lanjut apa adanya.`);
  }

  // v0.46: instruksi eksplisit — Detail Alamat Domisili di modal ini
  // disamakan PERSIS dengan teks yang tertera di field Alamat Domisili
  // (bukan default generik seperti di tahap Daftar).
  await page.waitForTimeout(200);
  const teksAlamatUntukDetail = (await bacaTeksSetelahHeading(page, 'Alamat Domisili').catch(() => null))
    || dataText(patient, 'detail_alamat_domisili', 'Kecamatan Pagerageung');
  const isiDetailSaatIni = await bacaNilaiSetelahHeading(page, 'Detail Alamat Domisili').catch(() => null);
  if (!isiDetailSaatIni) {
    const textareas = page.locator('textarea, input[type="text"]');
    let detail = null;
    const n = await textareas.count();
    for (let i = n - 1; i >= 0; i--) {
      const el = textareas.nth(i);
      if (await visible(el, 200) && await el.isEnabled().catch(() => false)) { detail = el; break; }
    }
    if (!detail) {
      await simpanDebugDropdown(page, 'konfirmasi-hadir-detail-alamat-tidak-ditemukan', patient, null);
      return { ok:false, message:'Detail Alamat Domisili tidak ditemukan di modal Konfirmasi Kehadiran' };
    }
    await detail.fill(teksAlamatUntukDetail);
    await page.waitForTimeout(200);
  }

  return { ok:true, ada:true };
}

async function konfirmasiHadir(page, patient, ticketAwal = '') {
  let row = await rowHasil(page, patient);
  if (!row) {
    // Filter mungkin hilang setelah pendaftaran; cari ulang.
    if (!(await pilihFilterNik(page))) return {ok:false,message:'Filter NIK gagal saat Konfirmasi Hadir'};
    if (!(await cariNikUtama(page, patient.nik))) return {ok:false,message:'Pencarian NIK gagal saat Konfirmasi Hadir'};
    row = await rowHasil(page, patient);
  }
  if (!row) return {ok:false,message:'Baris peserta tidak ditemukan setelah pendaftaran'};

  const rowText = ((await row.innerText().catch(() => '')) || '').replace(/\s+/g,' ');
  if (/Sudah Hadir/i.test(rowText)) return {ok:true,ticket:ticketAwal,already:true};

  const btn = row.getByRole('button', { name:/Konfirmasi Hadir/i }).first();
  if (!(await visible(btn, 1800))) {
    const fallback = row.getByText(/Konfirmasi Hadir/i).first();
    if (!(await visible(fallback, 1200))) return {ok:false,message:'Tombol Konfirmasi Hadir tidak ditemukan'};
    await fallback.scrollIntoViewIfNeeded().catch(() => {});
    await fallback.click({force:true});
  } else {
    await btn.scrollIntoViewIfNeeded().catch(() => {});
    await btn.click({force:true});
  }
  await page.waitForTimeout(550);
  if (!(await waitText(page, /Konfirmasi Kehadiran/i, 7000))) {
    await simpanDebugDropdown(page, 'konfirmasi-kehadiran-modal-tidak-muncul', patient, null);
    return {ok:false,message:'Modal Konfirmasi Kehadiran tidak muncul'};
  }

  const pendukung = await isiDataPendukungPadaKonfirmasiHadir(page, patient);
  if (!pendukung.ok) return {ok:false,message:pendukung.message};

  // v0.23-style: pastikan sudah scroll ke bawah dulu sebelum mencari
  // checkbox persetujuan & tombol Hadir, terutama kalau form panjang
  // di atas baru saja diisi.
  await page.keyboard.press('End').catch(() => {});
  await page.mouse.wheel(0, 4000).catch(() => {});
  await page.waitForTimeout(250);

  const checked = await centangInputCheckboxDekatTeks(page, /Peserta memahami\s*&\s*bersedia untuk menjalani prosedur CKG/i, patient, 'persetujuan-ckg');
  if (!checked) return {ok:false,message:'Persetujuan prosedur CKG gagal dicentang'};

  if (!(await clickText(page, /^Hadir$/i, 2200))) return {ok:false,message:'Tombol Hadir tidak dapat diklik'};
  await page.waitForTimeout(700);
  if (!(await waitText(page, /Berhasil Hadir/i, 12000))) {
    await simpanDebugDropdown(page, 'popup-berhasil-hadir-tidak-muncul', patient, null);
    return {ok:false,message:'Popup Berhasil Hadir tidak muncul'};
  }

  const text = await modalTextAround(page, /Berhasil Hadir/i);
  const ticket = ticketFromText(text) || ticketAwal;
  // v0.46: popup "Berhasil Hadir" sekarang bisa membawa catatan
  // "Pemeriksaan mandiri belum lengkap" dengan DUA tombol ("Periksa
  // Skrining Mandiri" / "Tutup") — di luar cakupan bot Pendaftaran ini
  // (itu modul Pelayanan/Skrining Mandiri), jadi selalu klik "Tutup"
  // saja, jangan klik "Periksa Skrining Mandiri".
  if (!(await clickText(page, /^Tutup$/i, 2000))) return {ok:false,message:'Tutup popup Berhasil Hadir gagal'};
  await page.waitForTimeout(500);
  return {ok:true,ticket};
}

async function processStudentInti(page, patient) {
  console.log(`\n=== ${patient.nama} | ${patient.nik} ===`);
  console.log(`  Data pendukung: ${patient.data_pendukung_siap ? 'SIAP dari PUSAKA/default' : 'fallback default sekolah'}`);
  if (patient.mandiri_tersedia) {
    console.log(`  Mandiri tersimpan: ${patient.mandiri_profile || 'ADA'} — tidak dijalankan oleh bot PENDAFTARAN.`);
  } else if (patient.mandiri_profile && /^HOLD_/i.test(patient.mandiri_profile)) {
    console.log(`  Mandiri: ${patient.mandiri_profile} — DITAHAN agar tidak salah kelompok.`);
  }
  if (patient.nakes_tersedia) {
    console.log('  Data Nakes tersedia di PUSAKA — akan dipakai oleh bot PELAYANAN, bukan bot pendaftaran.');
  }

  if (!String((patient && patient.nama) || '').trim()) {
    const err = new Error(`Nama siswa kosong di PUSAKA (NIK ${patient && patient.nik}) — lengkapi nama lalu jalankan ulang`);
    err.code = 'DATA_TIDAK_VALID';
    throw err;
  }
  if (!(await gotoRoute(page))) throw new Error('Route CKG Sekolah tidak dapat dibuka');
  if (!(await pilihSekolahUtama(page, patient.sekolah, patient))) throw new Error(`Sekolah gagal dipilih: ${patient.sekolah}`);
  if (!(await pilihKelasUtama(page, patient.kelas_satusehat, patient))) throw new Error(`Kelas gagal dipilih: ${patient.kelas_satusehat}`);
  if (!(await pilihFilterNik(page))) throw new Error('Filter NIK gagal dipilih');
  if (!(await cariNikUtama(page, patient.nik))) throw new Error('NIK gagal dicari');

  let existing = await rowHasil(page, patient);
  if (existing) {
    const text = ((await existing.innerText().catch(() => '')) || '').replace(/\s+/g,' ');
    if (/Sudah Hadir/i.test(text)) return {ok:true,status:'SUDAH_HADIR',ticket:patient.nomor_tiket || '',message:'Peserta sudah berstatus Sudah Hadir'};
    if (/Konfirmasi Hadir/i.test(text)) {
      const hadir = await konfirmasiHadir(page, patient, patient.nomor_tiket || '');
      if (!hadir.ok) throw new Error(hadir.message);
      return {ok:true,status:'SUDAH_HADIR',ticket:hadir.ticket,message:'Peserta sudah terdaftar; kehadiran berhasil dikonfirmasi'};
    }
  }

  if (!(await clickDaftarBaru(page))) throw new Error('Tombol Daftar Baru tidak ditemukan');
  await page.waitForTimeout(500);

  let cek = await formNikCek(page, patient.nik, patient);
  if (cek.kind === 'error') {
    // v0.51: ditemukan lewat log nyata — 7 siswa BERTURUT-TURUT di akhir
    // satu run gagal identik "Formulir Pendaftaran tidak muncul", pola
    // yang menandakan halaman/sesi jadi rusak di satu titik dan tidak
    // pernah pulih sendiri untuk siswa-siswa berikutnya (beda dari
    // kegagalan sesaat 1x yang biasa). Sebelum benar2 menyerah, coba
    // SATU KALI pemulihan penuh: reload halaman, pilih ulang
    // Sekolah+Kelas dari awal, lalu ulangi Daftar Baru + Cek NIK.
    console.log('  ⚠ Formulir Pendaftaran tidak muncul — mencoba pemulihan (reload + pilih ulang Sekolah/Kelas)...');
    await page.reload({ waitUntil:'domcontentloaded', timeout:60000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout:8000 }).catch(() => {});
    await page.waitForTimeout(900);
    await bangunkanHalaman(page);
    const sekolahOk = await pilihSekolahUtama(page, patient.sekolah, patient);
    const kelasOk = sekolahOk && await pilihKelasUtama(page, patient.kelas_satusehat, patient);
    if (!kelasOk) throw new Error('Formulir Pendaftaran tidak muncul (pemulihan reload gagal: Sekolah/Kelas tidak bisa dipilih ulang)');
    if (!(await clickDaftarBaru(page))) throw new Error('Tombol Daftar Baru tidak ditemukan (setelah pemulihan reload)');
    await page.waitForTimeout(500);
    cek = await formNikCek(page, patient.nik, patient);
    if (cek.kind === 'error') throw new Error(`${cek.message} (tetap gagal setelah pemulihan reload)`);
    console.log('  ✓ Pemulihan berhasil, lanjut proses normal.');
  }

  if (cek.kind === 'sudah_diperiksa') {
    // v0.35: BUKAN kegagalan — peserta sudah pernah diperiksa (di sini
    // atau di Puskesmas lain). Tutup popup ("Kembali") supaya halaman
    // bersih untuk siswa berikutnya, lalu tandai selesai tanpa
    // melanjutkan proses pendaftaran (tidak perlu isi form/data
    // pendukung/konfirmasi hadir sama sekali).
    await tutupPopupSudahDiperiksa(page).catch(() => {});
    await page.waitForTimeout(400);
    const status = statusSudahDiperiksa(cek.puskesmas);
    const keterangan = keteranganSudahDiperiksa(cek);
    console.log(`  ℹ ${keterangan}`);
    // v0.49: field mentah (puskesmas/tanggal/layanan) yang sudah
    // berhasil dibaca dari popup dulu HANYA dirangkai jadi satu
    // kalimat `message`, tidak pernah diteruskan terpisah — padahal
    // endpoint PHP ?api=update butuh puskesmas_pemeriksa/
    // tanggal_pemeriksaan_riwayat/layanan TERPISAH untuk mengisi kolom
    // riwayat_* dan supaya penghitungan dashboard (Diperiksa di
    // Pagerageung / Diperiksa Puskesmas Lain) akurat. Sekarang
    // disertakan langsung di hasil return.
    return { ok:true, status, ticket:'', message:keterangan,
      puskesmas_pemeriksa: cek.puskesmas || '',
      tanggal_pemeriksaan_riwayat: cek.tanggal || '',
      layanan: cek.layanan || '',
      sekolah_riwayat: patient.sekolah || '',
      kelas_riwayat: patient.kelas_satusehat || '' };
  }

  if (cek.kind === 'found') {
    // v0.45: ALUR DIPERBARUI (dikonfirmasi lewat reproduksi manual
    // 2026-09-08, menggantikan asumsi v0.43 yang TERNYATA SALAH).
    // "Gunakan Data" mengarah ke Formulir Pendaftaran YANG SAMA — Data
    // Peserta & Data Wali otomatis terisi dari Dukcapil (termasuk
    // kalau peserta ini sebelumnya terdaftar pakai data sekolah lama,
    // mis. masih tercatat MTS padahal sekarang sudah SMK) — BUKAN ke
    // tahap Pelayanan Mandiri/Nakes seperti dugaan v0.43. Karena semua
    // field sudah terisi otomatis, TIDAK perlu fillManual() atau
    // checkbox "Daftarkan tanpa data wali" — langsung ke
    // validasiIdentitas() (klik Selanjutnya → Data peserta valid →
    // Lanjutkan) lalu isiDataPendukung(), yang SUDAH otomatis
    // mendeteksi & mengganti Nama Sekolah/Jenjang Pendidikan kalau
    // datanya masih basi dari pendaftaran sebelumnya (lihat
    // pilihNamaSekolahPendukung/pilihJenjangPendidikanPendukung).
    console.log('  ℹ "Data Peserta ditemukan" saat Cek NIK — klik Gunakan Data, lanjutkan pendaftaran (Data Peserta & Wali sudah otomatis terisi dari Dukcapil).');
    if (!(await klikGunakanData(page))) {
      await simpanDebugDropdown(page, 'gunakan-data-gagal', patient, null);
      throw new Error('Tombol "Gunakan Data" tidak dapat diklik');
    }
    try {
      await jagaSudahDiperiksa(page);
      await lanjutkanSetelahGunakanData(page, patient);

      let validasi = await validasiIdentitas(page, patient);
      if (!validasi.ok && validasi.code === 'DATA_TIDAK_VALID' && patient && patient.wali_nik) {
        console.log('  ℹ Data peserta tidak valid setelah Gunakan Data — mengisi Data Wali dari PUSAKA lalu mengulang Selanjutnya...');
        const wali = await isiDataWaliDariPusaka(page, patient);
        if (wali.ok) validasi = await validasiIdentitas(page, patient);
        else console.log(`  ⚠ Data Wali dari PUSAKA gagal diisi: ${wali.message}`);
      }
      if (validasi.code === 'SUDAH_DIPERIKSA') {
        throw new SudahDiperiksaSignal(validasi.sudahDiperiksa);
      }
      if (!validasi.ok) {
        const err = new Error(validasi.message);
        err.code = validasi.code || 'GAGAL';
        throw err;
      }

      const pendukung = await isiDataPendukung(page, patient);
      if (!pendukung.ok) throw new Error(pendukung.message);

      const hadir = await konfirmasiHadir(page, patient, pendukung.ticket || '');
      if (!hadir.ok) throw new Error(hadir.message);

      return {ok:true,status:'SUDAH_HADIR',ticket:hadir.ticket || pendukung.ticket || '',message:'Data peserta ditemukan via Gunakan Data — berhasil daftar dan Berhasil Hadir'};
    } catch (e) {
      if (e instanceof SudahDiperiksaSignal) {
        await tutupPopupSudahDiperiksa(page).catch(() => {});
        await page.waitForTimeout(400);
        const status = statusSudahDiperiksa(e.info.puskesmas);
        const keterangan = keteranganSudahDiperiksa(e.info);
        console.log(`  ℹ ${keterangan}`);
        // v0.49: lihat catatan di formNikCek sudah_diperiksa di atas —
        // field mentah disertakan terpisah untuk endpoint PHP ?api=update.
        return { ok:true, status, ticket:'', message:keterangan,
          puskesmas_pemeriksa: e.info.puskesmas || '',
          tanggal_pemeriksaan_riwayat: e.info.tanggal || '',
          layanan: e.info.layanan || '',
          sekolah_riwayat: patient.sekolah || '',
          kelas_riwayat: patient.kelas_satusehat || '' };
      }
      throw e;
    }
  }

  try {
    // v0.32: beri jeda supaya seksi "Data Peserta" selesai bertransisi
    // dari state loading ke state siap-isi setelah toast "Data Tidak
    // Ditemukan" muncul, sebelum mulai mengisi Nama Lengkap.
    await page.waitForTimeout(500);
    // v0.43: atas keputusan user (2026-12-04) — siswa yang BELUM terdaftar di
    // Satusehat WAJIB berdata wali. Tanpa wali, langsung dilewati (tidak
    // mengisi form dulu), form ditutup, dan alasannya dicatat jelas.
    // 11 Des 2026: permintaan user — tetap isi identitas (Nama, Tanggal Lahir, Jenis Kelamin, WhatsApp) walau
    // Data Wali kosong di PUSAKA. Bila SATUSEHAT menolak karena wali wajib, hasilnya dicatat DATA_TIDAK_VALID
    // lewat validasi di bawah (bukan dilewati di depan).
    if (!(patient && patient.wali_nik)) {
      console.log('  ⚠ Data Wali kosong di PUSAKA — identitas tetap diisi; bila SATUSEHAT mewajibkan wali, dicatat tidak valid.');
    }
    const manual = await fillManual(page, patient);
    if (!manual.ok) {
      // v0.41: popup "Individu sudah menerima layanan" bisa muncul di tengah pengisian
      // dan menutupi kalender; periksa dulu sebelum dianggap gagal.
      await jagaSudahDiperiksa(page);
      throw new Error(manual.message);
    }

    // v0.6x: DISAMAKAN DENGAN ALUR DEWASA. Data Wali dari PUSAKA
    // (wali_nik/wali_nama/wali_tgl_lahir/wali_jenis_kelamin/
    // wali_whatsapp) langsung diisi DI SINI, sebelum validasi
    // identitas — bukan menunggu 2x popup "Data peserta tidak valid"
    // dulu baru dicoba belakangan sebagai fallback (state DOM sudah
    // berubah-ubah di titik itu dan sering bikin "Field Nama Lengkap
    // Wali tidak ditemukan" meski datanya sebetulnya ada). SATUSEHAT
    // mewajibkan Data Wali untuk siswa sekolah, jadi kalau PUSAKA
    // sama sekali tidak punya data wali untuk siswa ini, langsung
    // dianggap TIDAK VALID dari awal — sama persis seperti bot
    // Dewasa — tanpa mencoba jalur "Daftarkan tanpa data wali" yang
    // hampir pasti berakhir gagal juga.
    if (patient && patient.wali_nik) {
      const wali = await isiDataWaliDariPusaka(page, patient);
      if (!wali.ok) {
        await simpanDebugDropdown(page, 'wali-pusaka-gagal', patient, null);
        const err = new Error(`Data Wali dari PUSAKA gagal diisi: ${wali.message}`);
        err.code = 'DATA_TIDAK_VALID';
        throw err;
      }
    } else {
      console.log('  ℹ Tanpa Data Wali (kosong di PUSAKA) — lanjut ke validasi identitas.');
    }

    await jagaSudahDiperiksa(page);

    const validasi = await validasiIdentitas(page, patient);
    if (validasi.code === 'SUDAH_DIPERIKSA') {
      throw new SudahDiperiksaSignal(validasi.sudahDiperiksa);
    }
    if (!validasi.ok) {
      const err = new Error(validasi.message);
      err.code = validasi.code || 'GAGAL';
      throw err;
    }

    const pendukung = await isiDataPendukung(page, patient);
    if (!pendukung.ok) throw new Error(pendukung.message);

    const hadir = await konfirmasiHadir(page, patient, pendukung.ticket || '');
    if (!hadir.ok) throw new Error(hadir.message);

    return {ok:true,status:'SUDAH_HADIR',ticket:hadir.ticket || pendukung.ticket || '',message:'Berhasil daftar dan Berhasil Hadir'};
  } catch (e) {
    if (e instanceof SudahDiperiksaSignal) {
      // v0.37: sinyal ini bisa dilempar dari MANA SAJA sepanjang alur
      // di atas (lihat jagaSudahDiperiksa() yang disisipkan di banyak
      // titik) — ditangkap di satu tempat ini supaya penanganannya
      // konsisten: tutup popup, tandai selesai, JANGAN dianggap gagal.
      await tutupPopupSudahDiperiksa(page).catch(() => {});
      await page.waitForTimeout(400);
      const status = statusSudahDiperiksa(e.info.puskesmas);
      const keterangan = keteranganSudahDiperiksa(e.info);
      console.log(`  ℹ ${keterangan}`);
      // v0.49: lihat catatan di formNikCek sudah_diperiksa di atas —
      // field mentah disertakan terpisah untuk endpoint PHP ?api=update.
      return { ok:true, status, ticket:'', message:keterangan,
        puskesmas_pemeriksa: e.info.puskesmas || '',
        tanggal_pemeriksaan_riwayat: e.info.tanggal || '',
        layanan: e.info.layanan || '',
        sekolah_riwayat: patient.sekolah || '',
        kelas_riwayat: patient.kelas_satusehat || '' };
    }
    throw e;
  }
}

// Pembungkus tahan-banting: sesi habis -> tunggu login ulang lalu ulang; gagal di tahap awal (pilih sekolah/kelas,
// cari NIK, Daftar Baru) -> muat ulang halaman Pendaftaran dan ulang sekali. Tahap akhir (isi form) tidak diulang otomatis.
async function processStudent(page, patient) {
  let sudahUlangAwal = false;
  for (let percobaan = 1; percobaan <= 4; percobaan++) {
    if (SESI_LOGIN_RX.test(page.url())) await tungguLoginUlang(page);
    await pulihkanHalamanRusak(page);
    try {
      return await processStudentInti(page, patient);
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      if (err && err.code === 'DATA_TIDAK_VALID') throw err;
      if (SESI_LOGIN_RX.test(page.url())) {
        console.log(`  ↻ ${msg} — ternyata sesi habis; login ulang lalu ulang siswa ini.`);
        await tungguLoginUlang(page);
        continue;
      }
      if (!sudahUlangAwal && GAGAL_AWAL_RX.test(msg)) {
        sudahUlangAwal = true;
        console.log(`  ↻ Gagal di tahap awal (${msg}). Muat ulang halaman Pendaftaran lalu ulang sekali...`);
        await page.goto(ROUTE, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(1200);
        continue;
      }
      throw err;
    }
  }
  throw new Error('Gagal setelah beberapa percobaan pemulihan');
}

module.exports = { ROUTE, processStudent };

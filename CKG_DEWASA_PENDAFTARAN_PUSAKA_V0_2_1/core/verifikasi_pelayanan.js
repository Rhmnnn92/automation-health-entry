// =====================================================
// VERIFIKASI CADANGAN LEWAT HALAMAN PELAYANAN
//
// v0.2.5: modul TERPISAH, dibuat atas permintaan eksplisit untuk
// menambah verifikasi CADANGAN/EKSTRA saat konfirmasiHadir() di
// pendaftaran_dewasa.js gagal. Ini BUKAN pengganti logika Konfirmasi
// Hadir atau deteksiHasilIdentitas ("Individu sudah menerima layanan")
// yang sudah ada — keduanya tetap dipakai apa adanya. Fungsi di sini
// HANYA dipakai untuk memperkaya 'keterangan' pada laporan; TIDAK PERNAH
// mengubah 'status'/'tahap'/'code' hasil pendaftaran, supaya logika
// lanjut-ulang (re-run) yang sudah ada tidak terganggu.
//
// Alur mengikuti penjelasan & tangkapan layar nyata:
// 1. Buka halaman Pelayanan (route: {origin}/ckg-pelayanan).
// 2. Cari peserta pakai NIK di kotak pencarian.
// 3. Cek tab "Belum Pemeriksaan" / "Sedang Pemeriksaan" — kalau peserta
//    ketemu di salah satunya, berarti peserta TERDAFTAR & HADIR.
// 4. Cek tab ketiga (pemeriksaan selesai) — kalau ketemu di sana, lihat
//    kolom Unit Pelayanan: Puskesmas Pagerageung (sendiri) atau
//    Puskesmas lain.
//
// CATATAN PENTING: label tab persis & struktur kolom tabel di bawah ini
// diasumsikan dari tangkapan layar yang tersedia saat modul ini ditulis
// dan BELUM diuji langsung ke situs sungguhan. Karena fungsi ini murni
// cadangan (kegagalannya tidak menggagalkan pendaftaran), semua error
// ditangkap dan diabaikan dengan aman — tapi kalau setelah dicoba nyata
// label/selector di bawah ternyata meleset, cukup sesuaikan regex/selector
// di fungsi-fungsi kecil ini saja tanpa menyentuh pendaftaran_dewasa.js.
// =====================================================

function hanyaAngka(value) {
  return String(value ?? '').replace(/\D/g, '');
}

// v0.2.7: bukti nyata (tangkapan layar) — pertama kali membuka
// /ckg-pelayanan, situs bisa menampilkan modal "Pengaturan Pelayanan"
// (pilih Role + Lokasi Pelaksanaan) yang WAJIB diisi/disimpan dulu
// sebelum daftar peserta & tab Belum/Sedang/Selesai Pemeriksaan bisa
// diakses.
//
// v0.2.10: bukti nyata (tangkapan layar lanjutan) — mencentang "Lokasi
// sama dengan puskesmas" TERNYATA TIDAK mengisi Provinsi/Kabupaten/
// Kecamatan/Kelurahan secara otomatis (field-field itu tetap kosong
// dengan placeholder "Pilih ..."), padahal semuanya wajib (*) untuk bisa
// klik Simpan. Bot lama akan macet lama mencoba berbagai cara sebelum
// akhirnya menyerah — padahal ini CUMA verifikasi cadangan yang boleh
// gagal kapan saja. Sekarang: kalau field lokasi masih kosong setelah
// coba centang, LANGSUNG tutup modal & menyerah cepat (anggaran waktu
// keras ~4 detik total) — jangan buang waktu mencoba klik Simpan yang
// hampir pasti disabled.
async function tanganiModalPengaturanPelayanan(page) {
  const judul = page.getByText(/Pengaturan Pelayanan/i).first();
  if (!(await judul.isVisible({ timeout: 2000 }).catch(() => false))) return true; // modal tidak muncul — anggap sudah OK

  console.log('  ℹ Modal "Pengaturan Pelayanan" muncul — mencentang "Lokasi sama dengan puskesmas"...');

  // v0.2.10: bukti nyata — klik ke TEKS label "Lokasi sama dengan
  // puskesmas" TIDAK benar2 mencentang checkbox aslinya (CMD bilang
  // "tercentang" tapi tampilan situs tetap kosong & tombol Simpan tetap
  // abu2/disabled). Ini pola yang sama seperti checkbox lain di kode ini
  // yang pernah bermasalah — perbaikannya: cari elemen
  // <input type="checkbox"> ASLINYA (bukan teksnya) dan pakai
  // .check({force:true}) yang memicu event framework dengan benar, lalu
  // VERIFIKASI ULANG lewat .isChecked() sebelum lanjut. Kalau setelah
  // beberapa cara tetap tidak benar2 tercentang, menyerah cepat (ini cuma
  // verifikasi cadangan).
  const labelTeks = page.getByText(/Lokasi sama dengan puskesmas/i).first();
  let checkboxEl = null;
  let benarTercentang = false;

  if (await labelTeks.isVisible({ timeout: 1500 }).catch(() => false)) {
    const kandidatCheckbox = [
      labelTeks.locator('xpath=ancestor::label[1]//input[@type="checkbox"]'),
      labelTeks.locator('xpath=preceding::input[@type="checkbox"][1]'),
      labelTeks.locator('xpath=following::input[@type="checkbox"][1]'),
      labelTeks.locator('xpath=ancestor::div[1]//input[@type="checkbox"]')
    ];
    for (const kand of kandidatCheckbox) {
      if (await kand.count().catch(() => 0)) { checkboxEl = kand.first(); break; }
    }

    if (checkboxEl) {
      for (let percobaan = 1; percobaan <= 3 && !benarTercentang; percobaan++) {
        await checkboxEl.check({ force: true }).catch(async () => {
          await labelTeks.click({ force: true }).catch(() => {});
        });
        await page.waitForTimeout(400);
        benarTercentang = await checkboxEl.isChecked().catch(() => false);
      }
    } else {
      // Fallback terakhir: klik label-nya langsung (cara lama), lalu
      // tetap coba cek status checkbox generik pertama di modal.
      await labelTeks.click({ force: true }).catch(() => {});
      await page.waitForTimeout(400);
      const generik = page.locator('input[type="checkbox"]').first();
      benarTercentang = await generik.isChecked().catch(() => false);
    }
  }

  if (!benarTercentang) {
    console.log('  ⚠ Checkbox "Lokasi sama dengan puskesmas" TIDAK benar-benar tercentang (diverifikasi ulang) — menyerah cepat, tutup modal.');
    const tombolTutup = page.locator('button[aria-label="Close"], button:has-text("✕"), [class*="close" i]').first();
    if (await tombolTutup.isVisible({ timeout: 800 }).catch(() => false)) {
      await tombolTutup.click({ force: true }).catch(() => {});
    } else {
      await page.keyboard.press('Escape').catch(() => {});
    }
    await page.waitForTimeout(300);
    return false;
  }

  console.log('  ✓ Checkbox benar-benar tercentang (terverifikasi).');
  await page.waitForTimeout(500); // beri waktu field lokasi auto-terisi kalau memang ada efeknya

  await page.mouse.wheel(0, 600).catch(() => {});
  await page.waitForTimeout(300);

  const tombolSimpan = await (async () => {
    const kandidat = [
      page.getByRole('button', { name: /^Simpan$/i }).last(),
      page.getByText(/^Simpan$/i).last(),
      page.locator('button, [role="button"]').filter({ hasText: /^Simpan$/i }).last()
    ];
    for (const k of kandidat) {
      if (await k.isVisible({ timeout: 1200 }).catch(() => false)) return k;
    }
    return null;
  })();

  if (!tombolSimpan) {
    console.log('  ⚠ Tombol "Simpan" tidak ditemukan — menyerah cepat.');
    return false;
  }

  const enabled = await tombolSimpan.isEnabled().catch(() => false);
  if (!enabled) {
    console.log('  ⚠ Tombol "Simpan" masih disabled (field lokasi lain mungkin masih wajib diisi manual) — menyerah cepat.');
    return false;
  }

  await tombolSimpan.click({ force: true }).catch(() => {});
  await page.waitForTimeout(800);

  const masihAda = await judul.isVisible({ timeout: 1200 }).catch(() => false);
  if (masihAda) {
    console.log('  ⚠ Modal Pengaturan Pelayanan masih terbuka setelah klik Simpan.');
    return false;
  }
  console.log('  ✓ Pengaturan Pelayanan tersimpan.');
  return true;
}

async function bukaHalamanPelayanan(page) {
  try {
    const origin = new URL(page.url()).origin;
    const target = `${origin}/ckg-pelayanan`;
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
  } catch (err) {
    console.log(`  ⚠ Verifikasi Pelayanan: gagal membuka halaman (${err && err.message}).`);
    return false;
  }
  await page.waitForTimeout(1500).catch(() => {});
  if (!(await tanganiModalPengaturanPelayanan(page))) return false;
  const judul = page.getByText(/Pelayanan|Daftar Individu/i).first();
  return judul.isVisible({ timeout: 5000 }).catch(() => false);
}

async function pilihTabPelayanan(page, regexLabel) {
  const tab = page.getByText(regexLabel).first();
  if (!(await tab.isVisible({ timeout: 2000 }).catch(() => false))) return false;
  await tab.click({ force: true }).catch(() => {});
  await page.waitForTimeout(700);
  return true;
}

// v0.2.13: bukti nyata (screenshot) — kotak pencarian di halaman
// Pelayanan punya dropdown mode terpisah (NIK/Nama/Nomor Tiket) yang
// harus SESUAI dengan apa yang diketik, sama seperti halaman Cari/
// Daftarkan Individu. Kalau mode masih "Nama" tapi yang diketik angka
// NIK, situs menolak dengan validasi "Nama hanya dapat menggunakan
// huruf..." dan pencarian tidak pernah benar2 jalan. Pilih mode "NIK"
// dulu sebelum mengetik.
async function pilihModePencarianPelayanan(page, mode) {
  const kandidatKontrol = [
    page.locator('select').first(),
    page.getByText(/^(NIK|Nama|Nomor Tiket)$/i).first()
  ];

  for (const kontrol of kandidatKontrol) {
    if (!(await kontrol.isVisible({ timeout: 800 }).catch(() => false))) continue;

    const tagName = await kontrol.evaluate(el => el.tagName).catch(() => '');
    if (tagName === 'SELECT') {
      const berhasil = await kontrol.selectOption({ label: mode }).then(() => true).catch(() => false);
      if (berhasil) { await page.waitForTimeout(300); return true; }
      continue;
    }

    // Bukan <select> asli — kemungkinan dropdown custom: klik untuk buka
    // daftar opsi, lalu klik opsi yang sesuai.
    await kontrol.click({ force: true }).catch(() => {});
    await page.waitForTimeout(300);
    const opsi = page.getByText(new RegExp(`^${mode}$`, 'i')).last();
    if (await opsi.isVisible({ timeout: 1000 }).catch(() => false)) {
      await opsi.click({ force: true }).catch(() => {});
      await page.waitForTimeout(300);
      return true;
    }
  }
  return false;
}

async function isiPencarianPelayanan(page, nik) {
  const modeOk = await pilihModePencarianPelayanan(page, 'NIK');
  if (!modeOk) console.log('  ⚠ Tidak bisa memastikan mode pencarian "NIK" di halaman Pelayanan — tetap mencoba mengetik.');

  const kandidat = page.locator('input[type="text"], input[type="search"], input:not([type])');
  const count = await kandidat.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const el = kandidat.nth(i);
    if (!(await el.isVisible({ timeout: 150 }).catch(() => false))) continue;
    await el.fill('').catch(() => {});
    await el.type(nik, { delay: 15 }).catch(() => {});
    await page.waitForTimeout(300);

    // Kalau mode masih salah, situs menolak dengan pesan validasi merah
    // ("Nama hanya dapat menggunakan huruf...") — deteksi itu supaya
    // tidak buang waktu memindai tabel yang tidak pernah ter-filter.
    const errValidasi = page.getByText(/hanya dapat menggunakan huruf/i).first();
    if (await errValidasi.isVisible({ timeout: 500 }).catch(() => false)) {
      console.log('  ⚠ Mode pencarian salah (validasi menolak angka di field Nama) — melewati.');
      await el.fill('').catch(() => {});
      return false;
    }

    await el.press('Enter').catch(() => {});
    await page.waitForTimeout(800);
    return true;
  }
  return false;
}

async function cariNikDiTabelAktif(page, nik) {
  const rows = page.locator('tbody tr');
  const count = await rows.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);
    if (!(await row.isVisible({ timeout: 100 }).catch(() => false))) continue;
    const text = await row.innerText().catch(() => '');
    if (hanyaAngka(text).includes(nik)) return text;
  }
  return null;
}

/**
 * Verifikasi CADANGAN via halaman Pelayanan. Aman dipanggil kapan saja —
 * tidak pernah melempar, dan selalu mencoba kembali ke URL semula
 * sebelum keluar supaya loop pasien berikutnya tidak terganggu posisi
 * halaman.
 *
 * @returns {{ ditemukan: boolean, tab: string|null, unitPelayanan: string|null, catatan: string }}
 */
async function verifikasiKehadiranViaPelayanan(page, patient) {
  const nik = hanyaAngka(patient && patient.nik);
  const hasilKosong = {
    ditemukan: false,
    tab: null,
    unitPelayanan: null,
    catatan: 'Verifikasi Pelayanan: peserta tidak ditemukan di halaman Pelayanan (atau pengecekan gagal).'
  };
  if (!nik) return hasilKosong;

  const urlAsal = page.url();

  // v0.2.10: bukti nyata — pengguna melaporkan bot "selalu terhenti dan
  // diam lama" di verifikasi cadangan ini. Karena ini murni tambahan
  // (kegagalannya tidak boleh menggagalkan apa pun), bungkus SELURUH
  // proses dengan batas waktu keras ~12 detik lewat Promise.race — kalau
  // ada langkah manapun yang lebih lambat dari itu (mis. modal/tab yang
  // tidak terduga), verifikasi ini dianggap gagal & dilewati saja,
  // bukannya menahan seluruh antrean.
  const prosesUtama = (async () => {
    console.log('  ↳ Verifikasi cadangan lewat halaman Pelayanan...');
    if (!(await bukaHalamanPelayanan(page))) return hasilKosong;

    const tabUntukDicoba = [
      { label: /Belum Pemeriksaan/i, kunci: 'BELUM_PEMERIKSAAN' },
      { label: /Sedang Pemeriksaan/i, kunci: 'SEDANG_PEMERIKSAAN' },
      { label: /Selesai Pemeriksaan|Sudah Pemeriksaan/i, kunci: 'SELESAI_PEMERIKSAAN' }
    ];

    for (const t of tabUntukDicoba) {
      if (!(await pilihTabPelayanan(page, t.label))) continue;
      if (!(await isiPencarianPelayanan(page, nik))) continue;
      const rowText = await cariNikDiTabelAktif(page, nik);
      if (!rowText) continue;

      let unitPelayanan = null;
      const m = rowText.match(/Puskesmas\s+([A-Za-z. ]+)/i);
      if (m) unitPelayanan = m[1].trim();

      if (t.kunci === 'SELESAI_PEMERIKSAAN') {
        const milikSendiri = unitPelayanan && /pagerageung/i.test(unitPelayanan);
        const catatan = milikSendiri
          ? 'Verifikasi Pelayanan: peserta sudah SELESAI diperiksa di Puskesmas Pagerageung (sendiri).'
          : `Verifikasi Pelayanan: peserta sudah SELESAI diperiksa${unitPelayanan ? ` di ${unitPelayanan}` : ''} (kemungkinan Puskesmas lain).`;
        console.log(`  ✓ ${catatan}`);
        return { ditemukan: true, tab: t.kunci, unitPelayanan, catatan };
      }

      const labelTab = t.kunci === 'BELUM_PEMERIKSAAN' ? 'Belum Pemeriksaan' : 'Sedang Pemeriksaan';
      const catatan = `Verifikasi Pelayanan: peserta ditemukan di tab "${labelTab}" — terdaftar & hadir.`;
      console.log(`  ✓ ${catatan}`);
      return { ditemukan: true, tab: t.kunci, unitPelayanan, catatan };
    }

    console.log('  ⚠ Verifikasi Pelayanan: peserta tidak ditemukan di ketiga tab.');
    return hasilKosong;
  })();

  const batasWaktu = new Promise(resolve => {
    setTimeout(() => {
      console.log('  ⚠ Verifikasi Pelayanan: melebihi batas waktu (~12 detik), dilewati.');
      resolve(hasilKosong);
    }, 12000);
  });

  try {
    return await Promise.race([prosesUtama, batasWaktu]);
  } catch (err) {
    console.log(`  ⚠ Verifikasi Pelayanan gagal (diabaikan, ini cuma cadangan): ${err && err.message}`);
    return hasilKosong;
  } finally {
    try {
      await page.goto(urlAsal, { waitUntil: 'domcontentloaded', timeout: 20000 });
    } catch (_) {}
  }
}

module.exports = {
  verifikasiKehadiranViaPelayanan
};

'use strict';

const {
  pilihDropdownKe,
  pilihDropdownByPlaceholder,
  pilihOpsiExactTerlihat,
  klikTerlihat,
  cariRowDenganPola,
  klikAksiDiRow,
  maskNik
} = require('./dom');

const URL = process.env.SSI_PELAYANAN_SEKOLAH_URL ||
  'https://sehatindonesiaku.kemkes.go.id/ckg-pelayanan-sekolah';

async function bukaPelayananSekolah(page) {
  console.log('Membuka Pelayanan CKG Sekolah...');
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1200);
  return /ckg-pelayanan-sekolah/i.test(page.url());
}

async function pilihSekolahKelas(page, sekolah, kelas) {
  // Halaman CKG Sekolah memakai dropdown custom tanpa <select> atau
  // [role="combobox"]. Klik placeholder yang terlihat langsung.
  if (!(await pilihDropdownByPlaceholder(page, /^Pilih\s+sekolah$/i, sekolah, 'Sekolah'))) {
    return false;
  }
  await page.waitForTimeout(600);
  if (!(await pilihDropdownByPlaceholder(page, /^Pilih\s+kelas$/i, kelas, 'Kelas'))) {
    return false;
  }

  const tampilkan = page.getByRole('button', { name: /Tampilkan Pencarian/i }).first();
  if (!(await tampilkan.isVisible({ timeout: 1800 }).catch(() => false))) {
    console.log('❌ Tombol Tampilkan Pencarian tidak ditemukan.');
    return false;
  }
  if (!(await klikTerlihat(tampilkan, 'Tampilkan Pencarian'))) return false;
  console.log('✓ Tampilkan Pencarian diklik.');
  await page.waitForTimeout(900);
  return true;
}

// Kontrol filter pencarian di SATUSEHAT adalah dropdown custom (bukan
// <select>/[role="combobox"]) dan LABEL YANG TAMPIL BERUBAH-UBAH tergantung
// pilihan terakhir yang tersimpan di sesi/browser: kadang masih placeholder
// ("Pilih pencarian"), tapi sering kali sudah menampilkan nilai sebelumnya
// seperti "Tiket", "No. Tiket", "Nomor Tiket", "NIK", atau "Nama". Kode lama
// hanya mengenali pola placeholder "Pilih ..." sehingga gagal (FILTER_NIK_GAGAL)
// begitu kontrol sudah menunjukkan label "Tiket". Fungsi ini mencoba SEMUA
// kemungkinan label tersebut sebelum menyerah ke fallback select/combobox.
const LABEL_FILTER_SAAT_INI = ['Tiket', 'No. Tiket', 'No Tiket', 'Nomor Tiket', 'NIK', 'Nama'];

// Klik satu kandidat elemen berlabel `label` lalu verifikasi bahwa itu memang
// kontrol filter (bukan header tabel/teks lain yang kebetulan sama) dengan
// mengecek apakah opsi "NIK" muncul terlihat setelah diklik. Beberapa
// instance teks yang sama bisa ada di halaman (mis. label kolom tabel), jadi
// kalau kandidat pertama ternyata bukan kontrolnya, coba kandidat berikutnya.
async function bukaKontrolFilterBerlabel(page, label) {
  const regex = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  const kandidat = page.getByText(regex, { exact: true });
  const jumlah = await kandidat.count().catch(() => 0);

  for (let i = 0; i < Math.min(jumlah, 6); i++) {
    const el = kandidat.nth(i);
    if (!(await el.isVisible({ timeout: 300 }).catch(() => false))) continue;
    if (!(await klikTerlihat(el, `kontrol Filter Pencarian (label "${label}")`))) continue;
    await page.waitForTimeout(300);

    const opsiNik = page.getByText('NIK', { exact: true });
    const jumlahOpsi = await opsiNik.count().catch(() => 0);
    let opsiTerlihat = false;
    for (let j = jumlahOpsi - 1; j >= 0; j--) {
      if (await opsiNik.nth(j).isVisible({ timeout: 250 }).catch(() => false)) { opsiTerlihat = true; break; }
    }
    if (opsiTerlihat) return true;

    // Bukan trigger dropdown yang benar (mis. tertulis "Nama" di header tabel
    // yang ikut ke-klik). Tutup kemungkinan menu/efek klik lalu coba kandidat lain.
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(150);
  }
  return false;
}

async function pilihFilterNik(page) {
  // 1) Pola lama: kontrol masih placeholder ("Pilih pencarian/filter/...").
  const kandidatPlaceholder = [
    /^Pilih\s+(jenis\s+)?pencarian$/i,
    /^Pilih\s+filter$/i,
    /^Pilih\s+berdasarkan$/i
  ];
  for (const pola of kandidatPlaceholder) {
    const adaTrigger = await page
      .getByText(pola, { exact: false })
      .first()
      .isVisible({ timeout: 800 })
      .catch(() => false);
    if (!adaTrigger) continue;
    console.log(`↷ Filter Pencarian: mencoba pola placeholder "${pola}".`);
    if (await pilihDropdownByPlaceholder(page, pola, 'NIK', 'Filter Pencarian')) return true;
  }

  // 2) Kontrol sudah punya nilai (bukan placeholder) — coba semua label yang
  //    mungkin sedang tampil: Tiket, No. Tiket, Nomor Tiket, NIK, Nama.
  for (const label of LABEL_FILTER_SAAT_INI) {
    console.log(`↷ Filter Pencarian: mencoba label kontrol saat ini "${label}".`);

    if (/^nik$/i.test(label)) {
      // Kalau kontrolnya sendiri sudah bertuliskan "NIK", cukup pastikan itu
      // benar-benar terlihat — tidak perlu klik apa pun lagi.
      const sudahNik = await page.getByText(/^NIK$/i, { exact: true }).first().isVisible({ timeout: 500 }).catch(() => false);
      if (sudahNik) {
        console.log('✓ Filter Pencarian sudah NIK.');
        return true;
      }
      continue;
    }

    const kontrolTerbuka = await bukaKontrolFilterBerlabel(page, label);
    if (!kontrolTerbuka) continue;

    if (!(await pilihOpsiExactTerlihat(page, 'NIK', 'Filter Pencarian'))) {
      console.log(`❌ Opsi "NIK" tidak ditemukan setelah membuka kontrol berlabel "${label}".`);
      continue;
    }
    await page.waitForTimeout(250);

    // Verifikasi filter benar-benar berubah menjadi NIK, jangan cuma
    // asumsikan klik opsi berhasil.
    const berhasilBerubah = await page
      .getByText('NIK', { exact: true })
      .first()
      .isVisible({ timeout: 2000 })
      .catch(() => false);
    if (!berhasilBerubah) {
      console.log(`⚠ Filter Pencarian: opsi "NIK" sudah diklik tapi belum terverifikasi berubah (label awal "${label}").`);
      continue;
    }

    console.log(`✓ Filter Pencarian dipilih: NIK (label awal "${label}").`);
    return true;
  }

  // 3) Fallback terakhir: select/combobox generik (kasus lawas yang masih valid).
  console.log('↷ Filter Pencarian: fallback ke select/combobox.');
  const controls = page.locator('select, [role="combobox"]');
  const count = await controls.count().catch(() => 0);
  if (count < 1) {
    console.log('❌ Dropdown filter pencarian NIK belum muncul.');
    return false;
  }
  return pilihDropdownKe(page, count - 1, 'NIK', 'Filter Pencarian');
}

async function isiNikCari(page, nik) {
  const plain = String(nik).replace(/\D/g, '');
  const inputs = page.locator('input[type="text"], input:not([type])');
  const count = await inputs.count().catch(() => 0);
  let target = null;
  for (let i = count - 1; i >= 0; i--) {
    const inp = inputs.nth(i);
    if (!(await inp.isVisible({ timeout: 200 }).catch(() => false))) continue;
    const ph = String(await inp.getAttribute('placeholder').catch(() => '') || '');
    if (/NIK|nomor tiket|nama|masukkan/i.test(ph)) { target = inp; break; }
  }
  if (!target) {
    console.log('❌ Input pencarian NIK tidak ditemukan.');
    return false;
  }
  await target.fill(plain);
  await target.press('Enter');
  await page.waitForTimeout(900);
  console.log(`✓ NIK dicari: ${maskNik(plain)}`);
  return true;
}

// SATUSEHAT merender pesan "tidak ada data" sebagai satu <tr> normal berisi
// ikon + teks, bukan sebagai tabel yang benar-benar kosong. Baris ini BUKAN
// pasien dan tidak boleh pernah dihitung sebagai kandidat — termasuk tidak
// boleh dipakai lewat fallback "kalau cuma ada 1 baris, pakai itu saja".
const POLA_TEKS_KOSONG = /cek data di status pemeriksaan lain|silakan cek di tab (belum|sedang|selesai) pemeriksaan|data tidak ditemukan|tidak ada data|belum ada data/i;

async function isBarisKosong(row) {
  const adaIkonKosong = await row
    .locator('img[src*="icon-empty" i], img[alt*="icon-empty" i]')
    .count()
    .then(c => c > 0)
    .catch(() => false);
  if (adaIkonKosong) return true;

  const txt = String(await row.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  return POLA_TEKS_KOSONG.test(txt);
}

// Setelah pindah tab, SPA butuh waktu untuk memuat ulang isi tabel. Tunggu
// sampai jumlah baris berhenti berubah (stabil) alih-alih memakai satu jeda
// tetap yang bisa terlalu cepat/lambat.
async function tungguTabelStabil(page, opts = {}) {
  const { percobaan = 6, jedaMs = 350 } = opts;
  let terakhir = -1;
  for (let i = 0; i < percobaan; i++) {
    const count = await page.locator('tbody tr').count().catch(() => 0);
    if (count === terakhir) return count;
    terakhir = count;
    await page.waitForTimeout(jedaMs);
  }
  return terakhir;
}

// Beberapa implementasi tab di SATUSEHAT mereset input pencarian ketika
// berpindah tab. Deteksi ini dengan mengecek apakah input yang tadi diisi
// NIK masih memuat nilai yang sama.
async function inputNikMasihTerisi(page, nikPlain) {
  const inputs = page.locator('input[type="text"], input:not([type])');
  const count = await inputs.count().catch(() => 0);
  for (let i = count - 1; i >= 0; i--) {
    const inp = inputs.nth(i);
    if (!(await inp.isVisible({ timeout: 200 }).catch(() => false))) continue;
    const val = String(await inp.inputValue().catch(() => ''));
    if (val && val.replace(/\D/g, '') === nikPlain) return true;
  }
  return false;
}

// Cari elemen tab dengan beberapa strategi berlapis. Kode lama memakai
// getByText(..., {exact:true}) yang mengharuskan TEKS PENUH elemen persis
// sama dengan nama tab — ini gagal kalau badge jumlah pasien (mis. "0")
// digabung dalam satu text node yang sama dengan labelnya (jadi teks
// sebenarnya "Belum Pemeriksaan0", bukan "Belum Pemeriksaan" murni),
// PADAHAL tab itu benar-benar ada & terlihat di layar. Karena itu di sini
// TIDAK dipaksakan exact match — cukup mengandung nama tab.
async function cariTabLocator(page, namaTab, opts = {}) {
  const { timeout = 2500 } = opts;
  const namaEsc = namaTab.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const polaLonggar = new RegExp(namaEsc, 'i');

  const kandidat = [
    () => page.getByRole('tab', { name: polaLonggar }).first(),
    () => page.getByRole('button', { name: polaLonggar }).first(),
    () => page.getByText(polaLonggar).first()
  ];

  for (const buat of kandidat) {
    const loc = buat();
    const siap = await loc
      .waitFor({ state: 'visible', timeout })
      .then(() => true)
      .catch(() => false);
    if (siap) return loc;
  }
  return null;
}

// Bantuan diagnosa kalau ketiga strategi di atas tetap gagal menemukan tab —
// supaya kalau ini terulang, log langsung menunjukkan elemen apa saja di
// halaman yang mengandung kata "Pemeriksaan", tanpa perlu screenshot manual.
async function debugKandidatTab(page) {
  try {
    const semua = page.getByText(/Pemeriksaan/i);
    const n = await semua.count().catch(() => 0);
    console.log(`   (debug) Elemen mengandung teks "Pemeriksaan": ${n}`);
    for (let i = 0; i < Math.min(n, 8); i++) {
      const el = semua.nth(i);
      const vis = await el.isVisible().catch(() => false);
      const txt = String(await el.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 60);
      console.log(`   (debug) [${i}] visible=${vis} text="${txt}"`);
    }
  } catch (_) {
    // Diagnosa opsional — jangan sampai gagal di sini menghentikan bot.
  }
}

async function cariDiTab(page, namaTab, pasien) {
  const tab = await cariTabLocator(page, namaTab);
  if (!tab) {
    console.log(`❌ Tab "${namaTab}" tidak ditemukan/tidak terlihat.`);
    await debugKandidatTab(page);
    return null;
  }
  await tab.click({ force: true });
  await page.waitForTimeout(500);
  await tungguTabelStabil(page);

  // Terapkan ulang filter NIK jika ternyata tidak otomatis ikut ke tab baru.
  const nikPlain = String(pasien.nik || '').replace(/\D/g, '');
  if (nikPlain && !(await inputNikMasihTerisi(page, nikPlain))) {
    console.log(`↷ Tab "${namaTab}": filter/pencarian NIK tidak ikut pindah tab, menerapkan ulang.`);
    await pilihFilterNik(page);
    await isiNikCari(page, pasien.nik);
    await tungguTabelStabil(page);
  }

  const rows = page.locator('tbody tr');
  const count = await rows.count().catch(() => 0);
  const namaNorm = String(pasien.nama || '').trim();

  const kandidat = [];
  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);
    if (!(await row.isVisible({ timeout: 300 }).catch(() => false))) continue;

    if (await isBarisKosong(row)) {
      console.log(`↷ Tab "${namaTab}": baris empty-state diabaikan.`);
      continue;
    }

    const txt = String(await row.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    if (!txt) continue;
    if (namaNorm && !new RegExp(namaNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(txt)) continue;

    // Baris pasien harus memiliki aksi nyata DI DALAM row itu sendiri. Ini
    // mencegah header/placeholder tabel dianggap pasien, dan memastikan
    // tombol "Mulai" yang nanti diklik memang milik baris pasien yang benar
    // (bukan dicari di seluruh halaman).
    let adaAksi = await row
      .getByRole('button', { name: /Mulai|Lihat|Input Data/i })
      .first()
      .isVisible({ timeout: 600 })
      .catch(() => false);
    if (!adaAksi) {
      adaAksi = await row
        .getByText(/^(Mulai|Lihat|Input Data)$/i, { exact: true })
        .first()
        .isVisible({ timeout: 400 })
        .catch(() => false);
    }
    if (!adaAksi) {
      console.log(`↷ Tab "${namaTab}": baris tanpa aksi diabaikan.`);
      continue;
    }

    kandidat.push(row);
  }

  console.log(`Tab "${namaTab}": ${kandidat.length} pasien`);

  // Tidak ada fallback count===1. Baris kosong sudah dibuang sebelum sampai
  // sini, jadi apa pun yang lolos ke `kandidat` sudah pasti baris pasien asli
  // dari tab yang sedang aktif.
  return kandidat[0] || null;
}

async function bukaPasienDariStatus(page, pasien) {
  // Urutan wajib: Belum → Sedang → Selesai. Baru dilaporkan "tidak
  // ditemukan" kalau ketiga tab sudah diperiksa dan tidak ada satu pun yang
  // cocok (setelah baris empty-state dibuang).
  const urutan = ['Belum Pemeriksaan', 'Sedang Pemeriksaan', 'Selesai Pemeriksaan'];
  for (let idx = 0; idx < urutan.length; idx++) {
    const tab = urutan[idx];
    const row = await cariDiTab(page, tab, pasien);
    if (!row) {
      const berikutnya = urutan[idx + 1];
      if (berikutnya) console.log(`↷ lanjut ke tab ${berikutnya}`);
      continue;
    }

    console.log(`✓ Pasien ditemukan di tab: ${tab}`);
    if (/Selesai/i.test(tab)) {
      // Pasien sudah selesai pemeriksaan: laporkan saja, JANGAN klik Mulai
      // dan JANGAN diteruskan ke Mandiri/Nakes (tidak diinput ulang).
      console.log('✓ Pasien sudah selesai → SKIP.');
      return { ok: true, status: 'SELESAI', page };
    }

    const ok = await klikAksiDiRow(page, row, 'Mulai');
    if (!ok) return { ok: false, status: 'GAGAL_KLIK_MULAI', page };
    console.log('✓ Aksi "Mulai" berhasil diklik.');
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(900);
    if (!/detail-pemeriksaan/i.test(page.url())) {
      console.log(`⚠ Setelah klik Mulai URL belum detail: ${page.url()}`);
    }
    return { ok: true, status: tab.toUpperCase().replace(/\s+/g, '_'), page };
  }

  return { ok: false, status: 'PASIEN_TIDAK_DITEMUKAN', page };
}

async function masukKeDetailPelayanan(page, pasien) {
  if (!(await bukaPelayananSekolah(page))) return { ok: false, status: 'BUKA_PELAYANAN_GAGAL' };
  if (!(await pilihSekolahKelas(page, pasien.sekolah, pasien.kelas))) return { ok: false, status: 'FILTER_SEKOLAH_KELAS_GAGAL' };
  if (!(await pilihFilterNik(page))) return { ok: false, status: 'FILTER_NIK_GAGAL' };
  if (!(await isiNikCari(page, pasien.nik))) return { ok: false, status: 'CARI_NIK_GAGAL' };
  return bukaPasienDariStatus(page, pasien);
}

module.exports = { masukKeDetailPelayanan, bukaPelayananSekolah };

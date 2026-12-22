const fs = require('fs');
const path = require('path');

const { verifikasiKehadiranViaPelayanan } = require('./verifikasi_pelayanan');

const {
  isiTanggalLahir,
  pilihTanggalPemeriksaanTepat,
  teksTanggal
} = require('./pendaftaran_tanggal');

const {
  ambilKomponenAlamat,
  buatDetailAlamat,
  pilihAlamatHierarkis,
  modalAktif,
  norm
} = require('./pendaftaran_alamat');

function escRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// v0.2.1: pola whitespace/comment-node Vue (mis. "Kelas 9 <!---->") sudah
// terbukti berulang menyebabkan regex exact-match ^...$ gagal total di
// banyak modal SATUSEHAT berbeda (dikonfirmasi di bot Sekolah). Helper
// ini menambahkan toleransi \s* di kedua ujung supaya semua pemanggil
// yang butuh exact-match tidak rentan terhadap pola ini.
function rxExactToleran(text) {
  return new RegExp(`^\\s*${escRe(text)}\\s*$`, 'i');
}

function hanyaAngka(value) {
  return String(value ?? '').replace(/\D/g, '');
}

function normTeks(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function maskNik(nik) {
  const v = hanyaAngka(nik);
  if (v.length < 8) return '********';
  return `${v.slice(0, 4)}********${v.slice(-4)}`;
}

function normalizeGender(value) {
  const v = normTeks(value);
  if (/perempuan|wanita|female|^p$/.test(v)) return 'Perempuan';
  if (/laki|pria|male|^l$/.test(v)) return 'Laki-laki';
  return '';
}

function normalizeMarriage(value) {
  const v = normTeks(value);
  if (!v) return '';
  if (/belum.*menikah|belum.*kawin|tidak.*menikah|single/.test(v)) return 'Belum Menikah';
  if (/cerai.*hidup/.test(v)) return 'Cerai Hidup';
  if (/cerai.*mati|ditinggal.*mati|janda.*mati|duda.*mati/.test(v)) return 'Cerai Mati';
  if (/menikah|kawin/.test(v)) return 'Menikah';
  return String(value).trim();
}

function normalizeDisability(value) {
  const v = normTeks(value);
  if (!v || /tidak|tanpa|none|normal/.test(v)) return 'Tidak memiliki disabilitas';
  if (/ya|memiliki|disabilitas|difabel/.test(v)) return 'Memiliki disabilitas';
  return String(value).trim();
}

function normalizeWaInput(value) {
  let d = hanyaAngka(value);
  if (d.startsWith('62')) d = d.slice(2);
  if (d.startsWith('0')) d = d.slice(1);
  return d;
}

function splitAlternatif(value) {
  return String(value ?? '')
    .split(/\s*\/\s*|\s*;\s*|\s*\|\s*/)
    .map(v => v.trim())
    .filter(Boolean);
}

// v0.2.5: kamus alias untuk istilah Pekerjaan dari data PUSAKA yang terbukti
// TIDAK PERNAH cocok di dropdown resmi SATUSEHAT — bahkan dengan fallback
// pencarian longgar (lihat pilihPekerjaan). "BELUM BEKERJA" tercatat gagal
// berulang di beberapa run nyata, artinya opsi resminya memang memakai kata
// lain, bukan sekadar isu render/timing. Tambahkan padanan di sini kalau ada
// istilah lain yang juga gagal; verifikasi dulu opsi resmi lewat dump HTML di
// debug-dropdown-pencarian-dewasa/pekerjaan-opsi-tidak-ada-*.html sebelum
// mengganti nilai alias di bawah.
//
// v0.2.13: dikoreksi langsung oleh pengguna (yang mengoperasikan sistem
// sungguhan) — istilah resmi di SATUSEHAT untuk kategori ini memang
// "Belum Bekerja", BUKAN "Lainnya". "Lainnya" tetap disimpan sebagai
// cadangan terakhir kalau suatu saat "Belum Bekerja" juga tidak ketemu
// (mis. karena isu render/timing yang tidak ada hubungannya dengan istilah).
const PEKERJAAN_ALIAS = {
  'BELUM BEKERJA': ['Belum Bekerja', 'Lainnya'],
  'TIDAK BEKERJA': ['Belum Bekerja', 'Lainnya'],
  'TIDAK/BELUM BEKERJA': ['Belum Bekerja', 'Lainnya'],
  'TIDAK KERJA': ['Belum Bekerja', 'Lainnya']
};

function perluasAlternatifPekerjaan(alternatif) {
  const hasil = [...alternatif];
  for (const opsi of alternatif) {
    const kunci = Object.keys(PEKERJAAN_ALIAS).find(k => normTeks(k) === normTeks(opsi));
    if (kunci) {
      for (const pengganti of PEKERJAAN_ALIAS[kunci]) {
        if (!hasil.some(h => normTeks(h) === normTeks(pengganti))) hasil.push(pengganti);
      }
    }
  }
  return hasil;
}

async function locatorVisible(locators, timeout = 700) {
  for (const loc of locators) {
    try {
      if ((await loc.count()) > 0 && await loc.first().isVisible({ timeout })) return loc.first();
    } catch (_) {}
  }
  return null;
}

async function klikClickableDariTeks(page, regex, options = {}) {
  const scope = options.scope || page;
  const exact = options.exact !== false;
  const timeout = options.timeout || 1000;
  const namaRegex = typeof regex === 'string'
    ? new RegExp(`^${escRe(regex)}$`, 'i')
    : regex;

  // v0.2.3: prioritaskan getByRole('button') dulu — ini pola yang sudah
  // terbukti di bot Sekolah v0.6 (clickText()) untuk menekan tombol asli
  // seperti "Gunakan Data"/"Cek NIK". getByText + ancestor-walk di bawah
  // tetap dipertahankan sebagai fallback kalau elemennya bukan <button>
  // asli (mis. div/span yang berperilaku seperti tombol).
  const tombolPeran = scope.getByRole('button', { name: namaRegex }).first();
  if (await tombolPeran.isVisible({ timeout: 250 }).catch(() => false)) {
    try {
      await tombolPeran.scrollIntoViewIfNeeded().catch(() => {});
      await tombolPeran.click({ force: true, timeout });
      return true;
    } catch (_) {}
  }

  const textLocator = typeof regex === 'string'
    ? scope.getByText(regex, { exact })
    : scope.getByText(regex);

  const count = await textLocator.count().catch(() => 0);
  for (let i = count - 1; i >= 0; i--) {
    const t = textLocator.nth(i);
    if (!(await t.isVisible({ timeout: 120 }).catch(() => false))) continue;

    const candidates = [
      t.locator('xpath=ancestor-or-self::button[1]'),
      t.locator('xpath=ancestor-or-self::*[@role="button"][1]'),
      t.locator('xpath=ancestor-or-self::a[1]'),
      t.locator('xpath=ancestor-or-self::*[contains(@class,"cursor-pointer")][1]'),
      t
    ];

    for (const c of candidates) {
      if ((await c.count().catch(() => 0)) < 1) continue;
      if (!(await c.first().isVisible({ timeout: 120 }).catch(() => false))) continue;
      try {
        await c.first().scrollIntoViewIfNeeded().catch(() => {});
        await c.first().click({ force: true, timeout });
        return true;
      } catch (_) {}
    }
  }
  return false;
}

async function setInputFramework(locator, value) {
  const str = String(value ?? '');
  try {
    await locator.scrollIntoViewIfNeeded().catch(() => {});
    await locator.evaluate((el, next) => {
      const proto = el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && desc.set) desc.set.call(el, next);
      else el.value = next;
      for (const name of ['input', 'change', 'blur']) {
        el.dispatchEvent(new Event(name, { bubbles: true }));
      }
    }, str);
    const actual = await locator.inputValue().catch(() => '');
    if (String(actual) === str) return true;
  } catch (_) {}

  try {
    await locator.fill('');
    await locator.fill(str);
    await locator.dispatchEvent('input').catch(() => {});
    await locator.dispatchEvent('change').catch(() => {});
    return (await locator.inputValue().catch(() => '')) === str;
  } catch (_) {
    return false;
  }
}

async function cariInputSearchUtama(page) {
  const inputs = page.locator('input');
  const count = await inputs.count().catch(() => 0);
  const kandidat = [];

  for (let i = 0; i < count; i++) {
    const el = inputs.nth(i);
    try {
      if (!(await el.isVisible({ timeout: 80 }))) continue;
      const type = ((await el.getAttribute('type')) || 'text').toLowerCase();
      if (!['text', 'search', ''].includes(type)) continue;
      const ph = ((await el.getAttribute('placeholder')) || '').trim();
      if (/tanggal|lahir|whatsapp|nama lengkap/i.test(ph)) continue;
      const box = await el.boundingBox();
      if (!box) continue;
      kandidat.push({ el, y: box.y, ph });
    } catch (_) {}
  }

  // Halaman Cari/Daftarkan Individu memiliki field pencarian di bagian atas.
  kandidat.sort((a, b) => a.y - b.y);
  const preferred = kandidat.find(x => /nik|tiket|nama|cari|masukkan/i.test(x.ph));
  return preferred ? preferred.el : (kandidat[0] ? kandidat[0].el : null);
}

const DEBUG_DIR_DROPDOWN = path.join(process.cwd(), 'debug-dropdown-pencarian-dewasa');

// v0.2.42: bukti nyata — simpanDebugDropdownPencarian() mengambil dump lewat
// el.outerHTML, yang untuk <input>/<textarea> HANYA menyerialisasi atribut
// HTML value="" (nilai AWAL dari markup), BUKAN properti .value (nilai yang
// sedang diketik user/script). Browser tidak pernah menulis balik .value ke
// atribut itu. Efeknya: SEMUA dump HTML SELANJUTNYA_IDENTITAS_GAGAL yang
// pernah dihasilkan bot ini (termasuk kasus RAYYAN HAFID ALHAMID & RAYYANA
// SYAUQI ALHABSYI) selalu menunjukkan setiap <input> "kosong" — padahal
// screenshot di titik yang SAMA PERSIS membuktikan field-field itu terisi.
// Dump HTML lama TIDAK PERNAH bisa membuktikan field mana yang benar-benar
// kosong/invalid saat tombol disabled. Fungsi ini membaca .value/.checked
// yang SESUNGGUHNYA lewat page.evaluate (bukan markup statis) untuk setiap
// input/select/textarea yang terlihat, supaya kegagalan berikutnya punya
// bukti asli, bukan tebakan dari struktur DOM semata.
// v0.2.43: bukti nyata (run 10 pasien, dump JSON nyata) — dumpNilaiFormSaatIni
// v0.2.42 di atas HANYA query 'input, select, textarea'. Ternyata Tanggal
// Lahir & Jenis Kelamin (baik Peserta MAUPUN Wali) BUKAN elemen native itu —
// keduanya komponen custom (date-picker & dropdown berbasis <div>, lihat
// pilihJenisKelamin/isiTanggalLahirWali yang mengklik elemen <div>, bukan
// mengisi <input>). Akibatnya SEMUA dump nyata yang sudah didapat (SAGGARA,
// SAHLA, SANIA, SELINA x2, SHAKA — semua kasus dengan Data Wali) HANYA
// merekam 8 field (NIK/Nama/WA Peserta, NIK/Nama Wali, checkbox) dan semuanya
// terisi benar — tapi 4 field wajib lain (Tanggal Lahir & Jenis Kelamin,
// Peserta maupun Wali) tidak pernah terekam sama sekali, padahal salah satu
// dari situ kemungkinan besar biang keladi disabled-nya tombol (riwayat
// panjang bug .last()/.first() salah kena kontainer Wali untuk Jenis Kelamin,
// lihat catatan v0.2.20/v0.2.28/v0.2.21 di atas). Tambahkan penangkapan teks
// tampilan (innerText) untuk KEDUA kemunculan "Tanggal Lahir" dan KEDUA
// kemunculan "Jenis Kelamin" di halaman — innerText merekam apa yang BENAR-
// BENAR dirender di layar (bukan atribut statis), jadi ini bukti asli untuk
// komponen custom yang tidak bisa dibaca lewat .value.
async function dumpNilaiFormSaatIni(page, label) {
  try {
    const data = await page.evaluate(() => {
      const hasil = { inputNative: [], tanggalLahirCustom: [], jenisKelaminCustom: [] };
      document.querySelectorAll('input, select, textarea').forEach(el => {
        if (el.offsetParent === null) return; // lewati yang tersembunyi/tidak dirender
        const isCheckable = el.type === 'checkbox' || el.type === 'radio';
        hasil.inputNative.push({
          tag: el.tagName,
          id: el.id || '',
          name: el.name || '',
          type: el.type || '',
          placeholder: el.placeholder || '',
          nilaiProperti: isCheckable ? undefined : el.value,
          tercentang: isCheckable ? el.checked : undefined,
          disabled: !!el.disabled
        });
      });
      // Tanggal Lahir: komponen custom, wadahnya <div id="Tanggal Lahir">
      // (muncul DUA kali kalau seksi Wali ada — Peserta lalu Wali, urutan DOM).
      document.querySelectorAll('#Tanggal\\ Lahir, [id="Tanggal Lahir"]').forEach(el => {
        if (el.offsetParent === null) return;
        hasil.tanggalLahirCustom.push((el.innerText || '').trim().replace(/\s+/g, ' '));
      });
      // Jenis Kelamin: dropdown custom, cari lewat teks label persis "Jenis
      // Kelamin" lalu ambil innerText kontainer terdekat yang mengandung
      // trigger/nilai pilihannya, kecualikan header tabel (<th>/<table>).
      document.querySelectorAll('*').forEach(el => {
        if (el.children.length > 0) return; // hanya node teks daun, hindari duplikat dari nesting
        const teks = (el.textContent || '').trim();
        if (!/^Jenis Kelamin\s*\*?$/.test(teks)) return;
        if (el.closest('table, thead, tr, th')) return;
        // naik ke kontainer field (biasanya 1-2 level parent) lalu ambil innerText-nya
        let kontainer = el.parentElement;
        for (let i = 0; i < 3 && kontainer; i++) {
          if (kontainer.querySelector('select, .cursor-pointer, [role="button"]')) break;
          kontainer = kontainer.parentElement;
        }
        if (kontainer && kontainer.offsetParent !== null) {
          hasil.jenisKelaminCustom.push((kontainer.innerText || '').trim().replace(/\s+/g, ' | '));
        }
      });
      return hasil;
    });
    const modalText = await page.locator('body').innerText().catch(() => '');
    data.modalTextMentah = modalText.slice(0, 3000);
    console.log(`  [DUMP NILAI FORM: ${label}]`, JSON.stringify(data));
    fs.mkdirSync(DEBUG_DIR_DROPDOWN, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filePath = path.join(DEBUG_DIR_DROPDOWN, `nilai-form-${label}-${stamp}.json`);
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
    console.log(`  Dump nilai form (properti .value + custom dropdown/date-picker asli): ${filePath}`);
  } catch (err) {
    console.log(`  ⚠ Gagal dump nilai form: ${err && err.message}`);
  }
}

async function simpanDebugDropdownPencarian(page, label, mode) {
  try {
    fs.mkdirSync(DEBUG_DIR_DROPDOWN, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const base = `${label}-${mode}-${stamp}`;

    const shotPath = path.join(DEBUG_DIR_DROPDOWN, `${base}.png`);
    await page.screenshot({ path: shotPath, fullPage: false }).catch(() => {});
    console.log(`  Screenshot debug dropdown: ${shotPath}`);

    const html = await page.locator('body').evaluate(el => el.outerHTML).catch(() => '');
    const htmlPath = path.join(DEBUG_DIR_DROPDOWN, `${base}.html`);
    fs.writeFileSync(htmlPath, html || '(HTML kosong / gagal diambil)');
    console.log(`  Dump HTML debug dropdown: ${htmlPath}`);
  } catch (_) {}
}

async function pilihModePencarian(page, mode) {
  console.log(`Pencarian berdasarkan: ${mode}`);

  // Buka dropdown dari nilai yang sedang tampil. Prioritaskan kontrol di bagian atas.
  const currentLabels = ['Nomor Tiket', 'NIK', 'Nama'];
  let control = null;

  for (const label of currentLabels) {
    const matches = page.getByText(new RegExp(`^${escRe(label)}$`, 'i'));
    const count = await matches.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const el = matches.nth(i);
      if (!(await el.isVisible({ timeout: 100 }).catch(() => false))) continue;
      const box = await el.boundingBox().catch(() => null);
      if (!box || box.y > 450) continue;
      // v0.2.4: "NIK" juga muncul sebagai HEADER KOLOM di tabel hasil
      // pencarian, yang posisinya bisa saja ikut di atas y<450 pada layar
      // yang lebih pendek. Header kolom itu tidak pernah membuka dropdown
      // kalau diklik — lewati kalau elemen ini berada di dalam tabel.
      const diTabel = await el.locator(
        'xpath=ancestor::table[1] | ancestor::thead[1] | ancestor::tr[1] | ancestor::th[1]'
      ).count().catch(() => 0);
      if (diTabel > 0) continue;
      control = el;
      break;
    }
    if (control) break;
  }

  if (!control) {
    console.log('❌ Kontrol jenis pencarian tidak ditemukan.');
    return false;
  }

  // v0.2.5: pola wadah/trigger/panel — reuse dari bukaCombobox() +
  // pilihOpsiDiPanel() di bot Sekolah (school_registration.js), yang
  // terbukti untuk komponen dropdown custom SATUSEHAT yang sama:
  //   wadah (div class≈"relative ...") > trigger (div.cursor-pointer) > span nilai
  //   dropdown dianggap benar-benar terbuka HANYA kalau panel (div.absolute)
  //   benar-benar muncul — bukan cuma menebak dari teks opsi terlihat di
  //   halaman (yang bisa salah kena teks lain, mis. di tabel hasil).
  const wadah = control.locator('xpath=ancestor::div[contains(@class,"relative")][1]').first();
  const wadahAda = (await wadah.count().catch(() => 0)) > 0;
  const trigger = wadahAda ? wadah.locator('div.cursor-pointer').first() : control;
  const triggerAda = wadahAda && (await trigger.count().catch(() => 0)) > 0;
  const panel = wadahAda ? wadah.locator('div.absolute').first() : null;

  let opened = false;
  let scopeOpsi = page;

  for (let percobaan = 0; percobaan < 3 && !opened; percobaan++) {
    const elKlik = triggerAda ? trigger : control;
    await elKlik.scrollIntoViewIfNeeded().catch(() => {});
    await elKlik.click({ force: true, timeout: 1200 }).catch(() => {});
    await page.waitForTimeout(300);

    if (panel && await panel.isVisible({ timeout: 900 }).catch(() => false)) {
      opened = true;
      scopeOpsi = panel;
      break;
    }
    if (!panel) {
      const opsiCek = page.getByText(new RegExp(`^${escRe(mode)}$`, 'i')).last();
      if (await opsiCek.isVisible({ timeout: 500 }).catch(() => false)) {
        opened = true;
        break;
      }
    }
  }

  if (opened) {
    if (await klikClickableDariTeks(page, new RegExp(`^${escRe(mode)}$`, 'i'), { timeout: 1200, scope: scopeOpsi })) {
      await page.waitForTimeout(250);
      return true;
    }
  }

  const parentCandidates = [
    control.locator('xpath=ancestor-or-self::*[@role="button"][1]'),
    control.locator('xpath=ancestor-or-self::button[1]'),
    control.locator('xpath=ancestor-or-self::div[contains(@class,"cursor-pointer")][1]'),
    control.locator('xpath=ancestor-or-self::div[1]'),
    control
  ];

  opened = false;
  for (const p of parentCandidates) {
    if ((await p.count().catch(() => 0)) < 1) continue;
    try {
      await p.first().click({ force: true, timeout: 1200 });
      await page.waitForTimeout(250);
      const option = page.getByText(new RegExp(`^${escRe(mode)}$`, 'i')).last();
      if (await option.isVisible({ timeout: 500 }).catch(() => false)) {
        opened = true;
        break;
      }
    } catch (_) {}
  }

  if (!opened) {
    // Kalau nilai saat ini sudah sama dengan target, tidak perlu membuka dropdown.
    const txt = normTeks(await control.innerText().catch(() => ''));
    if (txt === normTeks(mode)) return true;

    // v0.2.9: bukti nyata — kegagalan ini pernah terjadi 15+ pasien
    // BERUNTUN tanpa ada satupun reload halaman di antaranya (karena
    // "Daftar Baru" juga ikut gagal, jadi tidak ada modal tersisa yang
    // memicu reload pembersih biasa). Begitu ada reload (dipicu sebab
    // lain), masalahnya langsung hilang total untuk sisa antrean. Ini
    // pola klasik SPA yang state-nya "menumpuk"/stale setelah banyak
    // interaksi tanpa refresh — bukan soal selector dropdown yang salah
    // (selector sudah dicoba lewat banyak jalur di atas). Percobaan
    // terakhir: reload penuh, lalu ulangi SEKALI lagi dari awal.
    if (!page.__pilihModePencarianReloadDicoba) {
      page.__pilihModePencarianReloadDicoba = true;
      console.log('  ⚠ Dropdown jenis pencarian tidak terbuka — mencoba reload halaman penuh sebagai pemulihan terakhir...');
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(1500).catch(() => {});
      const hasil = await pilihModePencarian(page, mode);
      page.__pilihModePencarianReloadDicoba = false;
      return hasil;
    }

    console.log('❌ Dropdown jenis pencarian tidak terbuka.');
    await simpanDebugDropdownPencarian(page, 'dropdown-tidak-terbuka', mode);
    return false;
  }

  if (!(await klikClickableDariTeks(page, new RegExp(`^${escRe(mode)}$`, 'i'), { timeout: 1200 }))) {
    console.log(`❌ Opsi pencarian ${mode} gagal dipilih.`);
    return false;
  }
  await page.waitForTimeout(250);
  return true;
}

async function cariBarisHasil(page, mode, value, patient) {
  // v0.2.49: percobaan pemangkasan jeda tetap (permintaan pengguna: fase
  // pencarian NIK/Nama terasa 10-15 detik per pasien). Dipangkas moderat
  // dari 700ms -> 450ms, TERISOLASI hanya di dua angka ini (di sini &
  // setelah Enter di cariPesertaTerdaftar), tanpa menyentuh bagian lain
  // yang sudah stabil. Kalau ternyata memicu salah-baca tabel yang belum
  // selesai render, kembalikan ke 700ms.
  await page.waitForTimeout(450);
  const rows = page.locator('tbody tr');
  const count = await rows.count().catch(() => 0);
  const nik = hanyaAngka(patient.nik);
  const targetName = normTeks(patient.namaLengkap);
  const targetTicket = normTeks(value);

  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);
    if (!(await row.isVisible({ timeout: 80 }).catch(() => false))) continue;
    const text = norm(await row.innerText().catch(() => ''));
    if (!text) continue;
    const digits = hanyaAngka(text);
    const normalized = normTeks(text);

    let match = false;
    if (mode === 'NIK') match = nik.length === 16 && digits.includes(nik);
    else if (mode === 'Nomor Tiket') match = targetTicket && normalized.includes(targetTicket);
    else if (mode === 'Nama') match = targetName && normalized.includes(targetName);

    if (match) return { row, text };
  }
  return null;
}

async function cariPesertaTerdaftar(page, patient) {
  const attempts = [];
  if (patient.nomorTiket) attempts.push(['Nomor Tiket', patient.nomorTiket]);
  attempts.push(['NIK', patient.nik]);
  if (patient.namaLengkap) attempts.push(['Nama', patient.namaLengkap]);

  for (const [mode, value] of attempts) {
    if (!(await pilihModePencarian(page, mode))) continue;
    const input = await cariInputSearchUtama(page);
    if (!input) {
      console.log('❌ Field pencarian tidak ditemukan.');
      continue;
    }

    await setInputFramework(input, value);
    await input.press('Enter').catch(() => {});
    // v0.2.49: sama seperti di cariBarisHasil di atas — dipangkas dari
    // 1100ms -> 700ms sebagai eksperimen terisolasi.
    await page.waitForTimeout(700);

    const found = await cariBarisHasil(page, mode, value, patient);
    if (found) {
      console.log(`✓ Peserta ditemukan menggunakan ${mode}.`);
      const t = normTeks(found.text);
      if (/sudah hadir/.test(t)) return { status: 'SUDAH_HADIR', row: found.row };
      if (/konfirmasi hadir/.test(t)) return { status: 'BELUM_HADIR', row: found.row };
      return { status: 'TERDAFTAR', row: found.row };
    }

    console.log(`↷ Tidak ditemukan menggunakan ${mode}, mencoba metode berikutnya.`);
  }

  return { status: 'TIDAK_DITEMUKAN', row: null };
}

async function klikDaftarBaru(page) {
  // v0.2.50: bukti nyata (run bot gabungan Sekolah+Dewasa PARALEL 2 tab —
  // 1 sesi login) — DAFTAR_BARU_GAGAL jadi kode gagal TERBANYAK (7/8),
  // padahal di run standalone Dewasa sebelumnya kasus ini jarang/tidak
  // pernah dominan. Kemungkinan besar render modal jadi lebih lambat
  // karena beban ganda (2 tab jalan bersamaan berbagi 1 browser/CPU),
  // sementara klikDaftarBaru() sebelumnya HANYA 1x percobaan dengan
  // anggaran waktu ketat (~2.8 detik total: 600ms tunggu awal + 2200ms
  // cek visible). Tambahkan retry: kalau percobaan pertama gagal, klik
  // ulang "Daftar Baru" (idempoten — modal yang sudah terbuka tidak akan
  // rusak oleh klik ulang) dengan anggaran waktu lebih longgar sebelum
  // benar-benar menyerah & menyimpan dump.
  for (let percobaan = 1; percobaan <= 3; percobaan++) {
    const loc = await locatorVisible([
      page.getByRole('button', { name: /Daftar Baru/i }),
      page.getByText(/^\+?\s*Daftar Baru$/i),
      page.locator('button, [role="button"], a, div').filter({ hasText: /^\+?\s*Daftar Baru$/i })
    ], 900);

    if (!loc) {
      console.log(`❌ Tombol Daftar Baru tidak ditemukan (percobaan ${percobaan}).`);
      if (percobaan < 3) { await page.waitForTimeout(500 * percobaan); continue; }
      return false;
    }
    await loc.click({ force: true }).catch(() => {});
    await page.waitForTimeout(600 + percobaan * 400);
    const ready = await page.getByText(/Formulir Pendaftaran|Isi identitas/i).first()
      .isVisible({ timeout: 2200 + percobaan * 1000 }).catch(() => false);
    if (ready) return true;

    if (percobaan < 3) {
      console.log(`⚠ Form pendaftaran belum terverifikasi setelah klik Daftar Baru (percobaan ${percobaan}) — mencoba lagi...`);
      await page.waitForTimeout(400);
      continue;
    }
    // v0.2.27: bukti nyata (run 46 pasien) — kegagalan ini SEBELUMNYA tidak
    // menyimpan dump sama sekali, jadi tidak bisa didiagnosis. Tambahkan
    // sekarang supaya kejadian berikutnya punya bukti.
    console.log('⚠ Form pendaftaran belum terverifikasi setelah klik Daftar Baru.');
    await simpanDebugDropdownPencarian(page, 'daftar-baru-form-tidak-terverifikasi', 'identitas');
    return false;
  }
  return false;
}

async function inputDalamForm(page, placeholderRegex, fallbackNameRegex = null) {
  const candidates = [page.getByPlaceholder(placeholderRegex).last()];
  if (fallbackNameRegex) {
    candidates.push(page.locator(`input[name*="${fallbackNameRegex}" i]`).last());
  }
  return locatorVisible(candidates, 700);
}

// v0.2.38: bukti nyata (screenshot popup "Data Peserta ditemukan" +
// laporan pengguna) — kasus MUHAMAD FAIZ F: NIK di data PUSAKA ternyata,
// setelah Cek NIK ke Dukcapil, adalah milik orang LAIN sama sekali
// ("SUSANTI", perempuan, lahir 1993) — bukan sekadar beda ejaan/format,
// tapi NIK yang salah input atau tertukar di sumber data. Sebelumnya bot
// tetap klik "Gunakan Data" tanpa membandingkan, lalu gagal belakangan
// dengan kode yang membingungkan (JENIS_KELAMIN_GAGAL, dst) karena field
// terkunci dari Dukcapil (data Susanti) kontradiksi dengan data PUSAKA
// (Muhamad Faiz F). Sekarang: begitu popup ini muncul, ekstrak nama yang
// ditampilkan dan bandingkan dulu dengan nama PUSAKA sebelum klik apa pun.
function ambilNamaDariPopupDitemukan(bodyText) {
  const idxNama = bodyText.search(/Nama lengkap/i);
  if (idxNama < 0) return '';
  const sisaSetelahNama = bodyText.slice(idxNama + 'Nama lengkap'.length);
  const idxTanggal = sisaSetelahNama.search(/Tanggal lahir/i);
  const segmen = idxTanggal >= 0 ? sisaSetelahNama.slice(0, idxTanggal) : sisaSetelahNama.slice(0, 120);
  return segmen.replace(/^[\s:]+/, '').replace(/\s+/g, ' ').trim();
}

// Bandingkan longgar: dua nama dianggap orang yang sama kalau berbagi
// setidaknya satu kata bermakna (>=3 huruf) — cukup toleran untuk beda
// gelar/singkatan/kapitalisasi ("M. Irham" vs "Irham Maulana"), tapi tetap
// menangkap kasus yang BENAR-BENAR beda orang ("Muhamad Faiz F" vs
// "Susanti", nol kata yang sama).
function namaCocokLonggar(namaA, namaB) {
  const normKata = (s) => String(s || '').toUpperCase().replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter(w => w.length >= 3);
  const kataA = new Set(normKata(namaA));
  const kataB = normKata(namaB);
  if (!kataA.size || !kataB.length) return true; // data tidak cukup untuk dibandingkan — jangan blokir
  return kataB.some(w => kataA.has(w));
}

async function isiNikFormDanCek(page, patient) {
  const nik = hanyaAngka(patient.nik);
  const input = await inputDalamForm(page, /Masukkan NIK/i);
  if (!input) return { status: 'ERROR', code: 'FIELD_NIK_FORM_TIDAK_DITEMUKAN' };
  if (!(await setInputFramework(input, nik))) return { status: 'ERROR', code: 'ISI_NIK_FORM_GAGAL' };

  if (!(await klikClickableDariTeks(page, /^Cek NIK$/i, { timeout: 1200 }))) {
    return { status: 'ERROR', code: 'TOMBOL_CEK_NIK_TIDAK_DITEMUKAN' };
  }
  console.log(`✓ Cek NIK dikirim: ${maskNik(nik)}`);

  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const body = await page.locator('body').innerText().catch(() => '');
    if (/Data Peserta ditemukan/i.test(body)) {
      const namaDitemukan = ambilNamaDariPopupDitemukan(body);
      if (namaDitemukan && patient.namaLengkap && !namaCocokLonggar(patient.namaLengkap, namaDitemukan)) {
        await klikClickableDariTeks(page, /^Isi Manual$/i, { timeout: 1200 }).catch(() => {});
        console.log(`❌ NIK cocok di Dukcapil, tapi nama ("${namaDitemukan}") sama sekali berbeda dari data PUSAKA ("${patient.namaLengkap}") — kemungkinan NIK salah input/tertukar di sumber data.`);
        return {
          status: 'ERROR',
          code: 'NIK_TERTUKAR_ORANG_LAIN',
          keterangan: `NIK di PUSAKA (atas nama "${patient.namaLengkap}") ternyata terdaftar di Dukcapil atas nama "${namaDitemukan}" — kemungkinan NIK salah input/tertukar di sumber data PUSAKA. Perlu dicek manual, jangan didaftarkan begitu saja.`
        };
      }
      if (!(await klikClickableDariTeks(page, /^Gunakan Data$/i, { timeout: 1500 }))) {
        return { status: 'ERROR', code: 'GUNAKAN_DATA_GAGAL' };
      }
      await page.waitForTimeout(500);
      console.log('✓ Data Dukcapil ditemukan dan Gunakan Data diklik.');
      return { status: 'DITEMUKAN' };
    }
    if (/Data Tidak Ditemukan|tidak pernah terdaftar|isi secara manual/i.test(body)) {
      console.log('ℹ NIK tidak ditemukan pada Cek NIK → lanjut isi identitas manual.');
      return { status: 'TIDAK_DITEMUKAN' };
    }
    // v0.2.59: bukti nyata (screenshot LANGSUNG dari pengguna — modal
    // "Terjadi kesalahan"/"Gagal memproses data. Silakan coba lagi." muncul
    // persis di layar ini, tepat setelah Cek NIK dikirim) — sebelum ini
    // fungsi ini TIDAK PERNAH mengecek popup error sama sekali, cuma
    // menunggu "Data Peserta ditemukan"/"Data Tidak Ditemukan" sampai 8
    // detik lalu menyerah dengan HASIL_CEK_NIK_TIMEOUT yang menyesatkan —
    // kode gagal TERBANYAK di semua run sejauh ini. Sekarang dicek lewat
    // fungsi bersama yang sama dipakai di deteksiHasilIdentitas().
    const popupErrorGenerik = await tanganiPopupErrorGenerikSatuSehat(page, body);
    if (popupErrorGenerik) return popupErrorGenerik;
    await page.waitForTimeout(300);
  }
  return { status: 'ERROR', code: 'HASIL_CEK_NIK_TIMEOUT' };
}

async function isiNamaManual(page, patient) {
  // v0.2.1: race condition — persis pola yang sudah terbukti di bot
  // Sekolah (fillManual v0.32). Begitu "Data Tidak Ditemukan" muncul,
  // seksi form manual masih bisa dalam transisi render sesaat; kode
  // lama langsung mencoba isi TANPA JEDA dan hanya 1x percobaan
  // (inputDalamForm cuma menunggu 700ms), sehingga sering gagal
  // menemukan field yang sebenarnya sebentar lagi siap. Sekarang beri
  // jeda awal + retry beberapa kali dengan verifikasi nilai benar2
  // masuk sebelum menyerah.
  await page.waitForTimeout(500);
  const target = String(patient.namaLengkap || '').trim();

  // v0.2.33: bukti nyata (dump HTML) — begitu seksi Isi Data Wali sudah
  // ikut dirender (kasus umum saat isi manual), halaman punya DUA input
  // "Nama Lengkap" dengan id YANG SAMA PERSIS (id="Nama Lengkap" untuk
  // keduanya, markup tidak unik) — Peserta: name="Nama", placeholder
  // "Masukkan nama lengkap"; Wali: name="Nama Lengkap Wali", placeholder
  // "Masukkan Nama Lengkap". inputDalamForm() generik pakai
  // getByPlaceholder(...).last() dengan regex /i (case-insensitive),
  // jadi SELALU salah kena field WALI begitu seksi itu ada di DOM —
  // Nama Lengkap PESERTA jadi tidak pernah terisi sama sekali, padahal
  // tidak ada error yang terlihat (input Wali berhasil diisi, sehingga
  // fungsi ini terlihat "berhasil"). Ini yang menyebabkan tombol
  // Selanjutnya tetap disabled tanpa penyebab yang jelas di titik itu.
  // Kunci ke field Peserta secara presisi lewat name="Nama" (bukan
  // urutan render) — fallback ke placeholder huruf kecil PERSIS
  // (case-sensitive, tanpa /i) yang cuma cocok versi Peserta.
  const cariInputNamaPeserta = async () => {
    const kandidat = [
      page.locator('input[name="Nama"]').first(),
      page.getByPlaceholder(/^Masukkan nama lengkap$/).first()
    ];
    return locatorVisible(kandidat, 700);
  };

  for (let percobaan = 1; percobaan <= 4; percobaan++) {
    const input = await cariInputNamaPeserta();
    if (!input) {
      await page.waitForTimeout(500);
      continue;
    }
    const sudahAda = (await input.inputValue().catch(() => '')).trim();
    if (sudahAda) return true;

    await setInputFramework(input, target);
    await page.waitForTimeout(250 + percobaan * 100);
    const terisi = (await input.inputValue().catch(() => '')).trim();
    if (terisi && terisi.toLowerCase() === target.toLowerCase()) return true;

    await page.waitForTimeout(400);
  }
  return false;
}

async function pilihJenisKelamin(page, value) {
  const jk = normalizeGender(value);
  if (!jk) return false;

  const pemicu = page.locator('div, span').filter({ hasText: /Pilih jenis kelamin/i }).last();
  if (!(await pemicu.isVisible({ timeout: 1800 }).catch(() => false))) {
    // v0.2.28: bukti nyata (dump HTML) — untuk jalur "Gunakan Data"
    // (Dukcapil ditemukan), seksi Isi Data Wali langsung tampil
    // BERSAMAAN dengan Data Peserta (bukan belakangan), jadi field
    // Jenis Kelamin Peserta bisa TERKUNCI (bg-disabled) di saat yang
    // SAMA dengan Jenis Kelamin Wali yang juga terkunci. Kode lama di
    // sini pakai fieldContainerDariLabel(...) yang scoped .last() —
    // dengan DUA "Jenis Kelamin" tampil bersamaan, .last() salah kena
    // kontainer WALI, bukan Peserta (target jk="Laki-laki" tidak
    // ditemukan di teks "Perempuan" milik Wali → dilaporkan gagal
    // padahal Peserta sendiri sudah benar). Perbaikan: cari label
    // "Jenis Kelamin" PERTAMA di halaman (posisi Peserta, selalu di
    // atas seksi Wali), kecualikan elemen di dalam <table>/<th> — pola
    // yang sama seperti pilihJenisKelaminPesertaSetelahWali di bawah.
    const labelPertama = async () => {
      const matches = page.getByText(/^Jenis Kelamin/i);
      const jumlah = await matches.count().catch(() => 0);
      for (let i = 0; i < jumlah; i++) {
        const el = matches.nth(i);
        if (!(await el.isVisible({ timeout: 150 }).catch(() => false))) continue;
        const diTabel = await el.locator(
          'xpath=ancestor::table[1] | ancestor::thead[1] | ancestor::tr[1] | ancestor::th[1]'
        ).count().catch(() => 0);
        if (diTabel) continue;
        return el;
      }
      return null;
    };
    const label = await labelPertama();
    let container = null;
    if (label) {
      for (const xp of [
        'xpath=ancestor::div[.//select][1]',
        'xpath=ancestor::div[.//*[@role="button"]][1]',
        'xpath=ancestor::div[contains(@class,"form")][1]',
        'xpath=ancestor::div[1]',
        'xpath=ancestor::div[2]'
      ]) {
        const c = label.locator(xp).first();
        if ((await c.count().catch(() => 0)) && await c.isVisible({ timeout: 100 }).catch(() => false)) { container = c; break; }
      }
      if (!container) container = label.locator('xpath=..');
    }
    const nilai = container ? normTeks(await container.innerText().catch(() => '')) : '';
    return nilai.includes(normTeks(jk));
  }

  // v0.2.5: bukti nyata (kasus OMAN, dump HTML) — pencocokan opsi versi
  // lama pakai page.getByText(...) TANPA scope, bisa salah kena teks
  // "Laki-laki"/"Perempuan" di TEMPAT LAIN di halaman (mis. tabel
  // "Data Individu Terdaftar" di belakang layar yang juga punya kolom
  // Jenis Kelamin), sehingga fungsi ini melaporkan BERHASIL padahal
  // field Jenis Kelamin di form sebenarnya TETAP KOSONG — akibatnya
  // "Selanjutnya" jadi disabled (bg-disabled/cursor-not-allowed) dan
  // gagal diklik belakangan (SELANJUTNYA_IDENTITAS_GAGAL), jauh dari
  // titik penyebab sebenarnya. Perbaikan: scope pencarian opsi ke
  // panel dropdown yang baru terbuka (pola sama seperti
  // pilihModePencarian), dan verifikasi field BENAR2 berubah sebelum
  // melaporkan sukses — bukan cuma asumsi klik berhasil.
  const wadah = pemicu.locator('xpath=ancestor::div[contains(@class,"relative")][1]').first();
  const panel = (await wadah.count().catch(() => 0)) ? wadah.locator('div.absolute').first() : null;

  // v0.2.11: bukti nyata — pasien yang gagal di sini SELALU didahului
  // "Modal masih terbuka ... reload halaman penuh" (reload pemulihan
  // dari pasien sebelumnya). Pola sama seperti bug datepicker-setelah-
  // reload yang sudah pernah diperbaiki: widget dropdown custom butuh
  // sedikit waktu ekstra untuk benar2 interaktif tepat setelah reload.
  // Fungsi ini sebelumnya 1x percobaan tanpa retry sama sekali.
  let berhasil = false;
  for (let percobaan = 1; percobaan <= 3 && !berhasil; percobaan++) {
    await pemicu.click({ force: true }).catch(() => {});
    await page.waitForTimeout(300 + percobaan * 200);

    let scope = page;
    if (panel && await panel.isVisible({ timeout: 900 }).catch(() => false)) {
      scope = panel;
    }

    const opt = scope.getByText(rxExactToleran(jk)).last();
    if (await opt.isVisible({ timeout: 1000 }).catch(() => false)) {
      await opt.click({ force: true }).catch(() => {});
      await page.waitForTimeout(300);
    }

    const containerSesudah = await fieldContainerDariLabel(page, /^Jenis Kelamin/i);
    const nilaiSesudah = containerSesudah ? normTeks(await containerSesudah.innerText().catch(() => '')) : '';
    berhasil = nilaiSesudah.includes(normTeks(jk));
    if (!berhasil && percobaan < 3) await page.waitForTimeout(400 * percobaan);
  }
  return berhasil;
}

// v0.2.19: dump HTML nyata (kasus M. Zayyan Syakir) membuktikan dropdown
// Jenis Kelamin WALI bisa SUDAH menunjukkan nilai ("Laki-laki") alih-alih
// placeholder "Pilih Jenis Kelamin" — beda dari Peserta yang assumsi
// pilihJenisKelamin() di atas selalu mulai kosong. Karena teks placeholder
// itu memang sudah tidak ada di DOM, pemicu di pilihJenisKelamin() tidak
// pernah ketemu, jalur fallback-nya cuma MEMVERIFIKASI nilai yang ada
// (bukan mengklik untuk MENGUBAHNYA) — makanya field itu tetap salah
// ("Laki-laki") walau data PUSAKA sebenarnya "Perempuan". Fungsi ini
// TIDAK menyentuh pilihJenisKelamin() (jalur Peserta yang sudah terbukti
// jalan) — sebagai gantinya langsung cari KONTAINER field lewat labelnya
// (scoped ke Wali lewat .last(), sama seperti fieldContainerDariLabel),
// lalu klik div ".cursor-pointer" di dalamnya. Ini bekerja baik untuk
// kondisi placeholder MAUPUN sudah terisi nilai (bahkan nilai yang salah).
async function pilihJenisKelaminWali(page, value) {
  const jk = normalizeGender(value);
  if (!jk) return false;

  let berhasil = false;
  for (let percobaan = 1; percobaan <= 3 && !berhasil; percobaan++) {
    const container = await fieldContainerDariLabel(page, /^Jenis Kelamin/i);
    if (!container) { await page.waitForTimeout(400); continue; }

    // v0.2.44: bukti nyata (run 20 pasien berturut-turut, SEMUA berbagi Wali
    // yang SAMA PERSIS — Elin Marlina Nurhasanah, Perempuan — dan SEMUANYA
    // gagal SELANJUTNYA_IDENTITAS_GAGAL walau dump nilai form membuktikan
    // SEMUA field, termasuk Jenis Kelamin Wali, sudah menampilkan teks yang
    // benar). Baris early-return v0.2.19 di sini ("kalau teks sudah cocok,
    // langsung return true TANPA klik apapun") adalah biang keladinya:
    // karena Wali selalu sama antar pasien, dropdown ini kemungkinan besar
    // membawa SISA nilai dari pasien SEBELUMNYA (komponen tidak ter-reset
    // penuh antar pasien — pola sama seperti "Modal Formulir Pendaftaran
    // tersisa dari pasien sebelumnya" yang sudah terbukti butuh reload
    // paksa di modul lain) — teks-nya kebetulan cocok, tapi TIDAK PERNAH
    // ada event pemilihan sungguhan yang terkirim ke Vue untuk pasien SAAT
    // INI, sehingga validitas form tidak pernah ter-update dan tombol
    // Selanjutnya permanen disabled. Perbaikan: JANGAN early-return dari
    // cocok-teks saja — selalu lakukan klik-buka-pilih yang sungguhan
    // (percobaan 1), baru early-return pada percobaan berikutnya kalau itu
    // sudah pernah benar2 diklik pada percobaan sebelumnya di pemanggilan
    // yang SAMA. Mengklik ulang nilai yang sudah benar aman (no-op secara
    // visual) — yang penting event klik sungguhan terkirim minimal sekali.
    const nilaiSekarang = normTeks(await container.innerText().catch(() => ''));
    if (percobaan > 1 && nilaiSekarang.includes(normTeks(jk))) { berhasil = true; break; }
    if (percobaan === 1) {
      console.log(`  [DIAGNOSTIK JK WALI] nilai saat dibaca pertama kali: "${nilaiSekarang}" (target: "${jk}") — memaksa klik sungguhan...`);
    }

    const trigger = container.locator('.cursor-pointer').first();
    if (await trigger.isVisible({ timeout: 500 }).catch(() => false)) {
      await trigger.click({ force: true }).catch(() => {});
    } else {
      await container.click({ force: true }).catch(() => {});
    }
    await page.waitForTimeout(300 + percobaan * 200);

    // v0.2.47: bukti nyata (PENGLIHATAN LANGSUNG saat run — kursor sampai
    // mengklik tanggal "30" di kalender Tanggal Pemeriksaan berkali-kali
    // sampai muncul popup "tidak valid" 2x dan pendaftaran gagal total).
    // Ini BAHAYA NYATA, bukan cuma tidak efektif: scope panel v0.2.46 di
    // bawah (`wadahWali` → `div.absolute` pertama) ternyata bisa salah
    // menangkap KALENDER Tanggal Pemeriksaan sebagai "panel dropdown",
    // bukan daftar opsi Jenis Kelamin — kemungkinan besar karena ancestor
    // `.relative` yang diambil terlalu lebar (mencakup area kalender juga)
    // pada seksi Wali yang posisinya berdekatan dengan kalender di layout
    // halaman. Karena klik opsi sebelumnya pakai force:true, klik itu TETAP
    // TEMBUS ke sel kalender walau bukan target yang benar — mengubah
    // Tanggal Pemeriksaan yang sudah benar jadi tanggal lain secara diam2.
    // Perbaikan RANGKAP: (1) tolak panel yang ternyata berisi elemen
    // kalender/datepicker sebelum dipakai sebagai scope; (2) verifikasi
    // ulang target opt BUKAN bagian dari kalender persis sebelum diklik;
    // (3) lepas force:true khusus di klik opsi ini — klik asli Playwright
    // akan menolak sendiri kalau targetnya tidak benar2 bisa diklik/tidak
    // terlihat, jadi tidak akan "tembus paksa" ke elemen yang salah lagi.
    const bukanKalender = async (loc) => {
      try {
        return await loc.evaluate(el => !el.closest(
          '.mx-calendar-panel, .mx-datepicker, .mx-datepicker-popup, .mx-datepicker-main, [class*="calendar" i]'
        ));
      } catch (_) { return false; }
    };

    const wadahWali = container.locator('xpath=ancestor::div[contains(@class,"relative")][1]').first();
    let panelWali = (await wadahWali.count().catch(() => 0)) ? wadahWali.locator('div.absolute').first() : null;
    if (panelWali && (await panelWali.isVisible({ timeout: 900 }).catch(() => false))) {
      if (!(await bukanKalender(panelWali))) {
        console.log('  ⚠ [DIAGNOSTIK JK WALI] panel dropdown yang ditemukan ternyata bagian dari kalender — dibatalkan, pakai fallback aman.');
        panelWali = null;
      }
    } else {
      panelWali = null;
    }

    let scopeWali = panelWali || page;
    let opt = scopeWali.getByText(rxExactToleran(jk)).last();
    if (!(await opt.isVisible({ timeout: 700 }).catch(() => false)) && scopeWali !== page) {
      opt = page.getByText(rxExactToleran(jk)).last();
    }
    if (await opt.isVisible({ timeout: 1000 }).catch(() => false) && await bukanKalender(opt)) {
      await opt.click().catch(() => {});
      await page.waitForTimeout(300);
    } else {
      console.log('  ⚠ [DIAGNOSTIK JK WALI] target opsi tidak aman diklik (kosong atau kena kalender) — dilewati percobaan ini.');
    }

    const containerSesudah = await fieldContainerDariLabel(page, /^Jenis Kelamin/i);
    const nilaiSesudah = containerSesudah ? normTeks(await containerSesudah.innerText().catch(() => '')) : '';
    berhasil = nilaiSesudah.includes(normTeks(jk));
    if (!berhasil && percobaan < 3) await page.waitForTimeout(400 * percobaan);
  }
  return berhasil;
}

// v0.2.21: dump HTML nyata (kasus M. Zayyan Syakir) membuktikan ada TIGA
// kemunculan teks "Jenis Kelamin" di halaman, bukan dua — yang PERTAMA
// di DOM ternyata header kolom tabel "Data Individu Terdaftar" di latar
// belakang (<th>...Jenis Kelamin...</th>), BUKAN field form. .first() di
// v0.2.20 kemarin kena header tabel itu, bukan field Peserta — karena itu
// bukan field asli, pembacaan nilainya selalu gagal ("Laki-laki" tak
// pernah ketemu di situ) sehingga kode terus mencoba klik-klik padahal
// field Peserta sesungguhnya sudah benar. Perbaikan: kecualikan elemen
// di dalam <table>/<th>/<thead>/<tr> — pola yang sama persis yang sudah
// terbukti dipakai di pilihModePencarian() untuk masalah serupa di
// halaman ini.
async function pilihJenisKelaminPesertaSetelahWali(page, value) {
  const jk = normalizeGender(value);
  if (!jk) return false;

  const labelFormPertama = async () => {
    const matches = page.getByText(/^Jenis Kelamin/i);
    const jumlah = await matches.count().catch(() => 0);
    for (let i = 0; i < jumlah; i++) {
      const el = matches.nth(i);
      if (!(await el.isVisible({ timeout: 150 }).catch(() => false))) continue;
      const diTabel = await el.locator(
        'xpath=ancestor::table[1] | ancestor::thead[1] | ancestor::tr[1] | ancestor::th[1]'
      ).count().catch(() => 0);
      if (diTabel) continue;
      return el;
    }
    return null;
  };

  const containerPertama = async () => {
    const label = await labelFormPertama();
    if (!label) return null;
    for (const xp of [
      'xpath=ancestor::div[.//select][1]',
      'xpath=ancestor::div[.//*[@role="button"]][1]',
      'xpath=ancestor::div[contains(@class,"form")][1]',
      'xpath=ancestor::div[1]',
      'xpath=ancestor::div[2]'
    ]) {
      const c = label.locator(xp).first();
      if ((await c.count().catch(() => 0)) && await c.isVisible({ timeout: 100 }).catch(() => false)) return c;
    }
    return label.locator('xpath=..');
  };

  let berhasil = false;
  for (let percobaan = 1; percobaan <= 3 && !berhasil; percobaan++) {
    const container = await containerPertama();
    if (!container) { await page.waitForTimeout(400); continue; }

    const nilaiSekarang = normTeks(await container.innerText().catch(() => ''));
    if (nilaiSekarang.includes(normTeks(jk))) return true;

    const trigger = container.locator('.cursor-pointer').first();
    if (await trigger.isVisible({ timeout: 500 }).catch(() => false)) {
      await trigger.click({ force: true }).catch(() => {});
    } else {
      await container.click({ force: true }).catch(() => {});
    }
    await page.waitForTimeout(300 + percobaan * 200);

    const opt = page.getByText(rxExactToleran(jk)).first();
    if (await opt.isVisible({ timeout: 1000 }).catch(() => false)) {
      await opt.click({ force: true }).catch(() => {});
      await page.waitForTimeout(300);
    }

    const containerSesudah = await containerPertama();
    const nilaiSesudah = containerSesudah ? normTeks(await containerSesudah.innerText().catch(() => '')) : '';
    berhasil = nilaiSesudah.includes(normTeks(jk));
    if (!berhasil && percobaan < 3) await page.waitForTimeout(400 * percobaan);
  }
  return berhasil;
}

// v0.2.8: bukti nyata (dump HTML) — setelah "Gunakan Data" dipakai, field
// WhatsApp bisa berubah jadi tampilan TERKUNCI (bukan <input> lagi, tapi
// <div class="... bg-disabled ...">+62 89668027448</div>) yang SUDAH
// otomatis terisi nomor valid dari Dukcapil. inputDalamForm() wajar tidak
// menemukan <input>-nya (memang sudah tidak ada), tapi ini BUKAN
// kegagalan — nomornya sudah terisi & valid, cuma tidak bisa diedit lagi.
async function cekWhatsappTerkunciTerisi(page) {
  const label = page.getByText(/No\.?\s*Whatsapp Aktif/i).last();
  if (!(await label.isVisible({ timeout: 500 }).catch(() => false))) return null;
  const container = label.locator('xpath=ancestor::label[1]').first();
  const text = await (await container.count().catch(() => 0) ? container : label.locator('xpath=..')).innerText().catch(() => '');
  let digits = text.replace(/\D/g, '');
  if (digits.startsWith('62')) digits = digits.slice(2);
  return digits.length >= 8 ? digits : null;
}

// v0.2.19: bukti kuat (kasus M. Zayyan Syakir — WA Peserta kosong lagi
// tepat setelah Data Wali berhasil diisi) — field WA WALI punya
// placeholder "Masukkan nomor whatsapp" YANG SAMA PERSIS dengan WA
// Peserta. inputDalamForm() mencari lewat placeholder itu pakai
// .last() — begitu seksi Isi Data Wali tampil di halaman, ini AMBIGU:
// bisa saja mengenai field WA Wali, bukan WA Peserta, sehingga
// isiWhatsapp() memverifikasi/mengisi field yang SALAH sementara field
// Peserta yang sebenarnya tetap kosong (baru ketahuan belakangan saat
// "Selanjutnya" tetap disabled). Perbaikan: cari <input> lewat label
// "No. Whatsapp Aktif" yang UNIK milik Peserta (pola sama seperti
// cekWhatsappTerkunciTerisi di atas, yang sudah terbukti scoped benar),
// dipakai LEBIH DULU sebelum jatuh ke pencarian placeholder generik.
async function inputWhatsappPeserta(page) {
  const label = page.getByText(/No\.?\s*Whatsapp Aktif/i).last();
  if (!(await label.isVisible({ timeout: 500 }).catch(() => false))) return null;
  const container = label.locator('xpath=ancestor::label[1]').first();
  const scope = (await container.count().catch(() => 0)) ? container : label.locator('xpath=..');
  const input = scope.locator('input').first();
  if ((await input.count().catch(() => 0)) && await input.isVisible({ timeout: 300 }).catch(() => false)) return input;
  return null;
}

async function isiWhatsapp(page, patient) {
  const target = normalizeWaInput(patient.noWhatsapp || patient.rawRow && patient.rawRow['No. WhatsApp Aktif']);
  if (!target) {
    console.log('  ❌ WhatsApp: data nomor WA dari PUSAKA kosong/tidak valid.');
    return false;
  }

  // v0.2.7: bukti nyata — sejak "Gunakan Data" bisa diklik ulang di tengah
  // form (lihat tanganiDataPesertaDitemukanUlang), form ini beberapa kali
  // re-render setelah itu. Sebelumnya fungsi ini cuma 1x percobaan; kalau
  // 'input' yang didapat di awal sudah stale (elemen lama sebelum
  // re-render), pengisian gagal walau field yang BENAR (baru) sebenarnya
  // ada. Sekarang: ambil ulang elemen input SEGAR di setiap percobaan.
  for (let percobaan = 1; percobaan <= 3; percobaan++) {
    const input = (await inputWhatsappPeserta(page)) || (await inputDalamForm(page, /Masukkan nomor whatsapp/i));
    if (!input) {
      const terkunci = await cekWhatsappTerkunciTerisi(page);
      if (terkunci) {
        console.log(`  ✓ WhatsApp sudah terisi otomatis (terkunci dari Dukcapil, tidak bisa diedit): ${terkunci}`);
        return true;
      }
      if (percobaan < 3) { await page.waitForTimeout(500 * percobaan); continue; }
      console.log('  ❌ WhatsApp: field input tidak ditemukan di form (dan tidak ada tampilan terkunci berisi nomor).');
      await simpanDebugDropdownPencarian(page, 'whatsapp-field-tidak-ditemukan', 'identitas');
      return false;
    }

    const current = hanyaAngka(await input.inputValue().catch(() => ''));
    if (current === target) return true;

    const ok = await setInputFramework(input, target);
    if (ok) {
      // Verifikasi ulang lewat locator segar (bukan yang lama yang
      // mungkin sudah stale) — jaga2 kalau ada re-render form lanjutan.
      const inputSegar = (await inputWhatsappPeserta(page)) || (await inputDalamForm(page, /Masukkan nomor whatsapp/i));
      const nilaiSegar = hanyaAngka(await (inputSegar || input).inputValue().catch(() => ''));
      if (nilaiSegar === target) return true;
    }

    if (percobaan < 3) await page.waitForTimeout(500 * percobaan);
  }

  console.log('  ❌ WhatsApp: gagal mengisi nomor setelah beberapa percobaan.');
  await simpanDebugDropdownPencarian(page, 'whatsapp-isi-gagal', 'identitas');
  return false;
}

async function cekDataPesertaDitemukanUlang(page) {
  return page.getByText(/Data Peserta ditemukan/i).first().isVisible({ timeout: 300 }).catch(() => false);
}

// v0.2.6: PERBAIKAN LOGIKA (permintaan eksplisit) — popup "Data Peserta
// ditemukan" adalah hasil pencocokan identitas DUKCAPIL (NIK/Nama/Tanggal
// lahir/Jenis kelamin), BUKAN riwayat kehadiran CKG. Ia bisa muncul lagi
// secara asinkron di tengah isi manual walau peserta belum pernah
// diperiksa sama sekali, atau pernah diperiksa TAHUN LALU (bukan untuk
// jadwal hari ini). Sebelumnya kode ini menyimpulkan "sudah terdaftar &
// hadir" lalu skip total begitu popup ini terlihat lagi — itu keliru dan
// berisiko melewatkan peserta yang sebenarnya perlu didaftarkan untuk
// pemeriksaan HARI INI. Status "sudah hadir/sudah diperiksa" yang BENAR
// tetap datang dari deteksiHasilIdentitas() lewat popup "Individu sudah
// menerima layanan" (yang menyertakan tanggal riwayat asli) setelah klik
// Selanjutnya — bukan dari sini. Jadi sekarang: kalau popup Dukcapil ini
// muncul lagi, klik "Gunakan Data" lagi (sama seperti kemunculan pertama)
// dan LANJUTKAN proses pendaftaran untuk tanggal hari ini.
async function tanganiDataPesertaDitemukanUlang(page, patient) {
  const body = await page.locator('body').innerText().catch(() => '');
  const namaDitemukan = ambilNamaDariPopupDitemukan(body);
  if (namaDitemukan && patient && patient.namaLengkap && !namaCocokLonggar(patient.namaLengkap, namaDitemukan)) {
    await klikClickableDariTeks(page, /^Isi Manual$/i, { timeout: 1200 }).catch(() => {});
    console.log(`❌ NIK cocok di Dukcapil, tapi nama ("${namaDitemukan}") sama sekali berbeda dari data PUSAKA ("${patient.namaLengkap}") — kemungkinan NIK salah input/tertukar di sumber data.`);
    return {
      ok: false,
      code: 'NIK_TERTUKAR_ORANG_LAIN',
      keterangan: `NIK di PUSAKA (atas nama "${patient.namaLengkap}") ternyata terdaftar di Dukcapil atas nama "${namaDitemukan}" — kemungkinan NIK salah input/tertukar di sumber data PUSAKA. Perlu dicek manual, jangan didaftarkan begitu saja.`
    };
  }
  if (!(await klikClickableDariTeks(page, /^Gunakan Data$/i, { timeout: 1500 }))) return { ok: false, code: 'GUNAKAN_DATA_ULANG_GAGAL' };
  await page.waitForTimeout(1000);
  console.log('ℹ Popup "Data Peserta ditemukan" muncul lagi saat isi manual — klik Gunakan Data lagi dan lanjutkan (tidak otomatis dianggap sudah hadir).');
  return { ok: true };
}

// ============================================================
// PENGISIAN OTOMATIS FIELD "ISI DATA WALI" (v0.2.15)
// ------------------------------------------------------------
// Dibuat dari 7 tangkapan layar form SATUSEHAT sungguhan (bukan dari
// HTML asli, karena kode ini tidak punya akses langsung ke DOM). Alur
// yang terbukti dari tangkapan layar:
//   1) Klik input "Pilih Tanggal Lahir" (Wali) -> popup kalender.
//   2) Klik angka TAHUN di header popup -> pindah ke grid DEKADE.
//   3) Klik tahun target di grid dekade (geser « / » kalau perlu)
//      -> pindah ke grid BULAN.
//   4) Klik singkatan bulan target (Jan/Feb/.../Des) -> grid HARI.
//   5) Klik angka hari target -> field terisi "DD Mon YYYY".
// Setiap langkah diverifikasi ulang; kalau ada yang meleset, fungsi
// berhenti dan menyimpan debug (bukan melanjutkan dengan data yang
// belum pasti benar). Karena ini belum pernah diuji ke situs
// sungguhan, DISARANKAN uji dulu ke 1 peserta balita/tanpa-NIK nyata
// sebelum batch besar — kalau gagal, dump HTML+screenshot otomatis
// tersimpan di debug-dropdown-pencarian-dewasa/tanggal-wali-*.
// ============================================================
// v0.2.18: Diganti total. Dump HTML pertama membuktikan field
// "Tanggal Lahir" (Peserta maupun Wali) BUKAN <input> dengan
// placeholder — itu komponen Vue "mx-datepicker" (vue2-datepicker),
// dan keduanya berbagi wrapper id="Tanggal Lahir" YANG SAMA (HTML
// tidak valid tapi nyata) — punya Wali selalu yang TERAKHIR di DOM.
// Selector popup v0.2.17 sebelumnya (.mx-btn.mx-btn-text, .mx-table-
// year td, dll) adalah TEBAKAN dari nama class umum library dan
// TERBUKTI SALAH (bot diam/macet, dan click({force:true}) yang
// menyasar elemen keliru diduga kuat yang mengosongkan kembali field
// No. WhatsApp Aktif Peserta). Sekarang diganti dengan logika ASLI
// dari pendaftaran_tanggal.js::isiTanggalLahir() — fungsi yang SUDAH
// TERBUKTI berhasil mengisi Tanggal Lahir Peserta di setiap log,
// termasuk penanganan race condition setelah reload halaman
// (v0.2.1/v0.2.2/v0.2.5 di file itu). Selector asli yang terverifikasi:
// button.mx-btn-current-year (tombol buka grid tahun — BUKAN
// .mx-btn-text), td.cell[data-year="YYYY"] (sel tahun via atribut
// asli, bukan cari teks), .mx-table-month td.cell (sel bulan),
// td.cell:not(.not-current-month):not(.disabled) (sel hari, otomatis
// menghindari sel pudar bulan lain). Selector kalender ini GLOBAL di
// halaman (popup mx-datepicker cuma 1 instance aktif kapan pun), jadi
// disalin apa adanya tanpa perlu "panel" terpisah — hanya trigger
// pembukanya (wrapper+.mx-input-wrapper) yang perlu dibedakan
// Peserta/Wali lewat .first()/.last().
// ============================================================
const BULAN_SINGKAT_WALI = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des'];

function teksTanggalWali(date) {
  const dd = String(date.getDate()).padStart(2, '0');
  return `${dd} ${BULAN_SINGKAT_WALI[date.getMonth()]} ${date.getFullYear()}`;
}

async function isiTanggalLahirWali(page, tanggalDate) {
  if (!(tanggalDate instanceof Date) || Number.isNaN(tanggalDate.getTime())) return false;

  const targetDay = String(tanggalDate.getDate());
  const targetYear = String(tanggalDate.getFullYear());
  const targetBulan = BULAN_SINGKAT_WALI[tanggalDate.getMonth()];

  // Ada 2 elemen id="Tanggal Lahir" (Peserta + Wali) — punya Wali
  // selalu yang TERAKHIR di DOM (lihat catatan v0.2.18 di atas).
  const wrapperStabil = page.locator('[id="Tanggal Lahir"]').last();
  if (!(await wrapperStabil.isVisible({ timeout: 3000 }).catch(() => false))) {
    console.log('  \u274c Field Tanggal Lahir Wali tidak ditemukan.');
    return false;
  }
  const pemicu = wrapperStabil.locator('.mx-input-wrapper').first();
  if (!(await pemicu.isVisible({ timeout: 1500 }).catch(() => false))) {
    console.log('  \u274c Field Tanggal Lahir Wali tidak ditemukan.');
    return false;
  }

  const nilaiAwal = ((await pemicu.innerText().catch(() => '')) || '').trim();
  if (!/Pilih Tanggal Lahir/i.test(nilaiAwal) && nilaiAwal.includes(targetYear) && new RegExp(`\\b0?${targetDay}\\b`).test(nilaiAwal)) {
    return true;
  }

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
    console.log('  \u274c Popup Tanggal Lahir Wali gagal terbuka.');
    await simpanDebugDropdownPencarian(page, 'tanggal-wali-popup-tidak-terbuka', 'wali');
    return false;
  }

  const tombolTahun = page.locator('button.mx-btn-current-year').first();
  if (!(await tombolTahun.isVisible({ timeout: 1500 }).catch(() => false))) {
    console.log('  \u274c Tombol tahun Tanggal Lahir Wali tidak ditemukan.');
    await simpanDebugDropdownPencarian(page, 'tanggal-wali-tombol-tahun-tidak-ada', 'wali');
    return false;
  }
  await tombolTahun.click({ force: true });
  await page.waitForTimeout(300);

  let tahunOk = (await page.locator(`td.cell[data-year="${targetYear}"]`).count().catch(() => 0)) > 0
    && await page.locator(`td.cell[data-year="${targetYear}"]`).first().isVisible({ timeout: 700 }).catch(() => false);

  for (let i = 0; i < 24 && !tahunOk; i++) {
    const tombolMundur = page.locator('button.mx-btn-icon-double-left, .mx-calendar-header button:has-text("\u00ab")').first();
    const tombolMaju = page.locator('button.mx-btn-icon-double-right, .mx-calendar-header button:has-text("\u00bb")').first();

    const tahunTerlihat = await page.locator('.mx-calendar-year-panel td, .mx-calendar-year-panel .cell').allTextContents().catch(() => []);
    const angka = tahunTerlihat.map(v => Number(String(v).trim())).filter(v => Number.isInteger(v) && v > 1900 && v < 2200);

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
    tahunOk = await page.locator(`td.cell[data-year="${targetYear}"]`).first().isVisible({ timeout: 400 }).catch(() => false);
  }

  if (!tahunOk) {
    console.log(`  \u274c Tahun ${targetYear} tidak ditemukan (Tanggal Lahir Wali).`);
    await simpanDebugDropdownPencarian(page, 'tanggal-wali-tahun-tidak-ketemu', 'wali');
    return false;
  }

  let panelBerpindah = false;
  for (let percobaan = 1; percobaan <= 3 && !panelBerpindah; percobaan++) {
    const selTahun = page.locator(`td.cell[data-year="${targetYear}"]`).first();
    await selTahun.click({ force: true }).catch(() => {});
    await page.waitForTimeout(350 + percobaan * 150);
    const masihDiTahun = await page.locator('.mx-calendar-panel-year').first().isVisible({ timeout: 300 }).catch(() => false);
    panelBerpindah = !masihDiTahun;
  }
  if (!panelBerpindah) {
    console.log(`  \u274c Panel tidak berpindah ke bulan setelah klik tahun ${targetYear} (Tanggal Lahir Wali).`);
    await simpanDebugDropdownPencarian(page, 'tanggal-wali-panel-tidak-pindah-bulan', 'wali');
    return false;
  }

  let opsiBulan = page.locator('.mx-table-month td.cell, .mx-calendar-content td.cell').filter({ hasText: rxExactToleran(targetBulan) }).first();
  let bulanOk = await opsiBulan.isVisible({ timeout: 1500 }).catch(() => false);
  for (let percobaan = 1; percobaan <= 3 && !bulanOk; percobaan++) {
    await page.waitForTimeout(400);
    opsiBulan = page.locator('.mx-table-month td.cell, .mx-calendar-content td.cell').filter({ hasText: rxExactToleran(targetBulan) }).first();
    bulanOk = await opsiBulan.isVisible({ timeout: 900 }).catch(() => false);
  }
  if (!bulanOk) {
    console.log(`  \u274c Bulan ${targetBulan} tidak ditemukan (Tanggal Lahir Wali).`);
    await simpanDebugDropdownPencarian(page, 'tanggal-wali-bulan-tidak-ketemu', 'wali');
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
    console.log(`  \u274c Tanggal ${targetDay} tidak berhasil diklik (Tanggal Lahir Wali).`);
    await simpanDebugDropdownPencarian(page, 'tanggal-wali-hari-tidak-ketemu', 'wali');
    return false;
  }

  await page.waitForTimeout(450);
  const teksSesudah = ((await pemicu.innerText().catch(() => '')) || '').trim();
  const sesuai = !/Pilih Tanggal Lahir/i.test(teksSesudah) &&
    teksSesudah.includes(targetYear) &&
    new RegExp(`\\b0?${targetDay}\\b`).test(teksSesudah);

  if (!sesuai) {
    console.log(`  \u274c Verifikasi Tanggal Lahir Wali gagal. Nilai sekarang: ${teksSesudah || '(kosong)'}`);
    await simpanDebugDropdownPencarian(page, 'tanggal-wali-verifikasi-gagal', 'wali');
    return false;
  }

  console.log(`  \u2713 Tanggal Lahir Wali terverifikasi: ${teksSesudah}`);
  return true;
}

async function isiNikNamaWali(page, patient) {
  const nikTarget = hanyaAngka(patient && (patient.waliNik || (patient.rawRow && patient.rawRow['NIK Wali'])));
  const namaTarget = String((patient && (patient.waliNama || (patient.rawRow && patient.rawRow['Nama Wali']))) || '').trim();
  if (!nikTarget || !namaTarget) return false;

  const nikInput = await inputDalamForm(page, /Masukkan NIK Wali/i);
  if (!nikInput) return false;
  if (!(await setInputFramework(nikInput, nikTarget))) return false;

  const namaInput = await inputDalamForm(page, /Masukkan Nama Lengkap/i);
  if (!namaInput) return false;
  // FIX: form ASIK otomatis mengubah nama ke Title Case ("ELIN MARLINA" ->
  // "Elin Marlina"), sehingga perbandingan ketat di setInputFramework()
  // selalu false untuk nama wali berhuruf kapital dari PUSAKA. Hasil
  // pengisian di sini diabaikan; verifikasi sebenarnya (case-insensitive)
  // dilakukan di bawah.
  await setInputFramework(namaInput, namaTarget);
  await page.waitForTimeout(200);

  const nikTerisi = hanyaAngka(await nikInput.inputValue().catch(() => ''));
  const namaTerisi = (await namaInput.inputValue().catch(() => '')).trim();
  return nikTerisi === nikTarget && namaTerisi.toLowerCase() === namaTarget.toLowerCase();
}

// Checkbox "Nomor sama dengan peserta" pada No. WhatsApp Wali — pola
// identik dengan checkbox "Daftarkan tanpa data wali" di bawah, yang
// sudah terbukti bekerja untuk jenis kontrol yang sama (checkbox+label).
async function pastikanNomorWaliSamaPeserta(page) {
  const label = page.getByText(/Nomor sama dengan peserta/i).last();
  if (!(await label.isVisible({ timeout: 1500 }).catch(() => false))) return false;

  const cekStatus = async () => {
    const kandidat = [
      label.locator('xpath=preceding::input[@type="checkbox"][1]'),
      label.locator('xpath=ancestor::label[1]//input[@type="checkbox"]'),
      label.locator('xpath=preceding-sibling::*[1]//input[@type="checkbox"]')
    ];
    for (const k of kandidat) {
      const ada = await k.first().count().catch(() => 0);
      if (ada) {
        const dicentang = await k.first().isChecked().catch(() => null);
        if (dicentang !== null) return dicentang;
      }
    }
    return null;
  };

  let status = await cekStatus();
  if (status === true) return true;

  const targetKlik = [
    label,
    label.locator('xpath=preceding::input[@type="checkbox"][1]').first(),
    label.locator('xpath=preceding-sibling::*[1]').first()
  ];
  for (const target of targetKlik) {
    try {
      if (await target.isVisible({ timeout: 500 }).catch(() => false)) {
        await target.click({ force: true }).catch(async () => {
          await target.evaluate(el => el.click()).catch(() => {});
        });
        await page.waitForTimeout(300);
        status = await cekStatus();
        if (status === true) return true;
      }
    } catch (_) {}
  }
  return status === true;
}

// ============================================================================
// v0.2.71 — LOGIKA PENDAFTARAN LANSIA
//
//  1. NIK valid (belum/sudah tercatat di SatuSehat)
//       -> isi/gunakan data peserta, centang "Daftarkan tanpa data wali",
//          pilih tanggal, klik Selanjutnya.
//  2. NIK tidak valid + data wali ADA
//       -> alur seperti Balita ("Tidak punya NIK" + isi Data Wali).
//  3. NIK tidak valid + data wali TIDAK ADA
//       -> status DATA_TIDAK_VALID (kategori tidak valid, TIDAK masuk antrean lagi).
//  Kegagalan lain pada Lansia (kasus 1-3 dengan wali) -> status GAGAL, dan
//  main_pendaftaran_dewasa.js menaruhnya lagi di antrean PALING BELAKANG.
// ============================================================================
function adalahLansia(patient) {
  if (!patient) return false;
  if (typeof patient.lansia === 'boolean') return patient.lansia;
  const lahir = patient.tanggalLahir;
  if (!(lahir instanceof Date) || Number.isNaN(lahir.getTime())) return false;
  const ref = patient.tanggalPemeriksaan instanceof Date ? patient.tanggalPemeriksaan : new Date();
  let usia = ref.getFullYear() - lahir.getFullYear();
  if (ref.getMonth() < lahir.getMonth() || (ref.getMonth() === lahir.getMonth() && ref.getDate() < lahir.getDate())) usia -= 1;
  const batas = Number(process.env.PUSAKA_CKG_USIA_LANSIA || 60) || 60;
  return usia >= batas;
}

function adaDataWaliPusaka(patient) {
  if (!patient) return false;
  const raw = patient.rawRow || {};
  const nik = hanyaAngka(patient.waliNik || raw['NIK Wali'] || raw['NIK Orang Tua'] || raw['NIK Ortu']);
  const nama = String(patient.waliNama || raw['Nama Wali'] || raw['Nama Lengkap Wali'] || raw['Nama Orang Tua'] || '').trim();
  return nik.length === 16 && !!nama;
}

// Membaca/mengubah checkbox "Daftarkan tanpa data wali". Mengembalikan true bila
// keadaan akhir sama dengan `harusDicentang`.
async function aturCheckboxTanpaWali(page, harusDicentang) {
  const label = page.getByText(/Daftarkan tanpa data wali/i).last();
  if (!(await label.isVisible({ timeout: 1200 }).catch(() => false))) return false;
  const baca = async () => {
    const kandidat = [
      label.locator('xpath=preceding::input[@type="checkbox"][1]'),
      label.locator('xpath=ancestor::label[1]//input[@type="checkbox"]'),
      label.locator('xpath=preceding-sibling::*[1]//input[@type="checkbox"]')
    ];
    for (const k of kandidat) {
      if (await k.first().count().catch(() => 0)) {
        const v = await k.first().isChecked().catch(() => null);
        if (v !== null) return v;
      }
    }
    return null;
  };
  let status = await baca();
  if (status === harusDicentang) return true;
  const targetKlik = [
    label,
    label.locator('xpath=preceding::input[@type="checkbox"][1]').first(),
    label.locator('xpath=preceding-sibling::*[1]').first()
  ];
  for (const target of targetKlik) {
    try {
      if (await target.isVisible({ timeout: 500 }).catch(() => false)) {
        await target.click({ force: true }).catch(async () => { await target.evaluate(el => el.click()).catch(() => {}); });
        await page.waitForTimeout(300);
        status = await baca();
        if (status === harusDicentang) return true;
      }
    } catch (_) {}
  }
  return status === harusDicentang;
}

// Pemulihan Lansia bila NIK dinyatakan tidak valid & data wali tersedia:
// Periksa Kembali -> centang "Tidak punya NIK" -> BATALKAN centang "Daftarkan
// tanpa data wali" (kalau tidak, seksi Data Wali tersembunyi) -> isi Data Wali
// (sama persis seperti Balita) -> tanggal pemeriksaan -> Selanjutnya.
async function pulihkanLansiaTanpaNikDenganWali(page, patient) {
  console.log('  ⚠ [LANSIA] NIK tidak valid & data wali tersedia — beralih ke alur Balita (Tidak punya NIK + Data Wali)...');
  if (!(await klikPeriksaKembali(page))) {
    console.log('  ℹ Tombol "Periksa Kembali" tidak ada (kemungkinan sudah kembali ke form) — lanjut.');
  }
  if (!(await pastikanTidakPunyaNik(page))) {
    await simpanDebugDropdownPencarian(page, 'lansia-tidak-punya-nik-gagal', 'identitas');
    return { ok: false, code: 'LANSIA_TIDAK_PUNYA_NIK_GAGAL', keterangan: 'Lansia: checkbox "Tidak punya NIK" gagal dicentang.' };
  }
  patient.__lansiaIsiWali = true; // pastikanDaftarTanpaWali() dipaksa ke mode isi Data Wali
  await aturCheckboxTanpaWali(page, false).catch(() => false);

  const wali = await pastikanDaftarTanpaWali(page, patient);
  if (!wali.ok) return { ok: false, code: wali.code || 'LANSIA_DATA_WALI_GAGAL', keterangan: wali.keterangan || 'Lansia: Data Wali gagal diisi.' };

  if (!(await pilihJenisKelaminPesertaSetelahWali(page, patient.jenisKelamin))) {
    return { ok: false, code: 'JENIS_KELAMIN_GAGAL', keterangan: 'Lansia: Jenis Kelamin peserta gagal dipastikan setelah Data Wali diisi.' };
  }
  if (!(await isiWhatsapp(page, patient))) {
    return { ok: false, code: 'WHATSAPP_GAGAL', keterangan: 'Lansia: WhatsApp peserta gagal dipastikan setelah Data Wali diisi.' };
  }
  const tanggal = await pilihTanggalPemeriksaanTepat(page, patient.tanggalPemeriksaan);
  if (!tanggal.ok) return { ok: false, code: tanggal.code || 'TANGGAL_PEMERIKSAAN_GAGAL', keterangan: 'Lansia: tanggal pemeriksaan gagal dipilih ulang.' };

  if (!(await klikSelanjutnya(page, patient))) {
    await simpanDebugDropdownPencarian(page, 'lansia-selanjutnya-setelah-wali-gagal', 'identitas');
    return { ok: false, code: 'LANSIA_SELANJUTNYA_SETELAH_WALI_GAGAL', keterangan: 'Lansia: tombol Selanjutnya gagal setelah Data Wali diisi.' };
  }
  console.log('  ✓ [LANSIA] Data Wali terisi & Selanjutnya diklik — validasi ulang.');
  return { ok: true };
}

// v0.2.8: user menemukan celah besar — form manual (baik Sekolah
// maupun Dewasa) punya seksi "Data Wali" dengan checkbox "Daftarkan
// tanpa data wali" yang WAJIB dicentang sebelum tombol "Selanjutnya"
// bisa aktif (persis pola yang sudah ditangani di bot Sekolah lewat
// ensureCheckboxByText). Kode Dewasa TIDAK PERNAH menyentuh seksi ini
// sama sekali — inilah penyebab asli SELANJUTNYA_IDENTITAS_GAGAL yang
// terjadi berulang di berbagai pasien berbeda (bukan soal Jenis
// Kelamin/WhatsApp seperti dugaan sebelumnya).
async function pastikanDaftarTanpaWali(page, patient) {
  // [DEBUG WALI] — log sementara diminta untuk membuktikan apakah data Wali
  // sudah hilang sejak queue reader (core/pusaka_queue_pendaftaran.js) atau
  // baru hilang di sini. Dicetak SEBELUM logika apa pun di bawah dijalankan,
  // untuk SETIAP pasien yang masuk jalur "TIDAK_DITEMUKAN" (baru/manual),
  // supaya kelihatan juga untuk pasien yang ternyata TIDAK butuh Data Wali
  // sama sekali (checkbox bypass tersedia).
  console.log('[DEBUG WALI]', {
    nama: patient && patient.namaLengkap,
    waliNik: patient && patient.waliNik,
    waliNama: patient && patient.waliNama,
    waliTanggalLahir: patient && patient.waliTglLahir,
    waliJenisKelamin: patient && patient.waliJenisKelamin,
    waliWhatsapp: patient && patient.waliWhatsapp,
    rawRowNikWali: patient && patient.rawRow && patient.rawRow['NIK Wali'],
    rawRowNamaWali: patient && patient.rawRow && patient.rawRow['Nama Wali'],
    rawRowJenisKelaminWali: patient && patient.rawRow && patient.rawRow['Jenis Kelamin Wali']
  });

  const label = page.getByText(/Daftarkan tanpa data wali/i).last();
  // v0.2.71: Lansia dengan NIK tidak valid -> checkbox HARUS tidak dicentang
  // dan Data Wali diisi (lihat pulihkanLansiaTanpaNikDenganWali).
  const paksaIsiWali = !!(patient && patient.__lansiaIsiWali);
  if (paksaIsiWali) await aturCheckboxTanpaWali(page, false).catch(() => false);
  if (paksaIsiWali || !(await label.isVisible({ timeout: 1500 }).catch(() => false))) {
    // v0.2.8: bukti nyata (HTML dump) — kalau checkbox bypass ini TIDAK
    // ADA sama sekali, itu BUKAN berarti seksi Data Wali "tidak relevan"
    // seperti asumsi lama. Untuk peserta BALITA (dan yang tidak punya
    // NIK), seksi "Isi Data Wali" WAJIB diisi (NIK/Nama/Tanggal
    // Lahir/Jenis Kelamin/No. WA Wali, semua bertanda *) TANPA ada opsi
    // lewati sama sekali. Ini penyebab pasti SELANJUTNYA_IDENTITAS_GAGAL
    // yang berulang di setiap run untuk pasien anak-anak — tombol
    // Selanjutnya memang PERMANEN disabled (bukan soal timing/retry)
    // selama field wajib itu kosong.
    const judulWali = page.getByText(/Isi Data Wali/i).last();
    const waliWajib = await judulWali.isVisible({ timeout: 1500 }).catch(() => false);
    if (!waliWajib) return { ok: true }; // seksi Data Wali memang tidak ada — tidak relevan

    // v0.2.25: bukti nyata (dump HTML, kasus ALIF MUHAMMAD FIKRI FAUZAN
    // via jalur "Gunakan Data") — SELURUH seksi Isi Data Wali bisa
    // ditampilkan TERKUNCI (bg-disabled, bukan <input> sama sekali)
    // dengan data WALI ASLI DARI DUKCAPIL/KK — yang BISA BERBEDA dari
    // data wali di PUSAKA (NIK/nama/tanggal lahir/jenis kelamin
    // berbeda sama sekali, mis. "Entis" vs "Elin Marlina Nurhasanah").
    // Ini sama seperti WhatsApp Peserta yang bisa terkunci dari
    // Dukcapil (cekWhatsappTerkunciTerisi) — data itu SAH dan memang
    // tidak bisa/tidak perlu ditimpa dengan data PUSAKA. Sebelumnya
    // kode ini langsung mencoba isiNikNamaWali() yang mencari <input>
    // yang memang tidak ada di kondisi ini, sehingga selalu gagal
    // (DATA_WALI_ISI_NIK_NAMA_GAGAL) walau datanya sebenarnya sudah
    // valid & lengkap di layar.
    const nikWaliTerkunci = page.locator('label[for="nik wali"] .bg-disabled, label[for="nik wali"] div.bg-disabled').first();
    if (await nikWaliTerkunci.isVisible({ timeout: 800 }).catch(() => false)) {
      const nilaiTerkunci = (await nikWaliTerkunci.innerText().catch(() => '')).trim();
      if (nilaiTerkunci) {
        console.log(`  ✓ Data Wali sudah terkunci dari Dukcapil/KK (NIK Wali: ${nilaiTerkunci}) — tidak perlu diisi, dianggap valid.`);
        return { ok: true };
      }
    }

    const rawRow = (patient && patient.rawRow) || {};
    const cariAlias = (aliases) => {
      for (const a of aliases) {
        const v = rawRow[a];
        if (v && String(v).trim()) return String(v).trim();
      }
      return '';
    };
    const nikWali = cariAlias(['NIK Wali', 'NIK Orang Tua', 'NIK Ortu']);
    const namaWali = cariAlias(['Nama Wali', 'Nama Lengkap Wali', 'Nama Orang Tua']);

    if (!nikWali || !namaWali) {
      // Data PUSAKA saat ini memang belum punya kolom NIK/Nama Wali sama
      // sekali — bukan bug bot, tapi kolom sumber data yang belum ada.
      console.log('  ❌ Peserta ini balita/tanpa NIK — WAJIB isi Data Wali, tapi data PUSAKA tidak menyediakan NIK/Nama Wali (kolom "NIK Wali"/"Nama Wali" belum ada di sumber data).');
      await simpanDebugDropdownPencarian(page, 'data-wali-wajib-tidak-tersedia', 'identitas');
      return {
        ok: false,
        code: 'DATA_WALI_TIDAK_TERSEDIA_DI_PUSAKA',
        keterangan: 'Peserta balita/tanpa NIK memerlukan Data Wali (NIK+Nama) yang belum tersedia di data PUSAKA — tambahkan kolom NIK Wali/Nama Wali di sumber data untuk pasien ini.'
      };
    }

    // Data NIK & Nama Wali SUDAH tersedia (lihat [DEBUG WALI] di atas) —
    // isi field Data Wali secara otomatis: NIK, Nama, Tanggal Lahir
    // (date-picker tahun->bulan->hari), Jenis Kelamin, lalu centang
    // "Nomor sama dengan peserta" untuk No. WhatsApp Wali. Setiap langkah
    // diverifikasi; kalau ada yang gagal, berhenti di situ (bukan
    // menebak/melanjutkan) dan simpan debug.
    if (!(await isiNikNamaWali(page, patient))) {
      console.log('  ❌ Gagal mengisi NIK/Nama Wali ke form (field tidak ditemukan atau verifikasi nilai gagal).');
      await simpanDebugDropdownPencarian(page, 'data-wali-isi-nik-nama-gagal', 'identitas');
      return {
        ok: false,
        code: 'DATA_WALI_ISI_NIK_NAMA_GAGAL',
        keterangan: 'Data Wali tersedia di PUSAKA tetapi gagal diisi otomatis ke form (NIK/Nama Wali).'
      };
    }

    if (!(await isiTanggalLahirWali(page, patient && patient.waliTanggalLahir))) {
      console.log('  ❌ Gagal mengisi Tanggal Lahir Wali lewat date-picker.');
      return {
        ok: false,
        code: 'DATA_WALI_TANGGAL_LAHIR_GAGAL',
        keterangan: 'Data Wali tersedia di PUSAKA tetapi Tanggal Lahir Wali gagal diisi otomatis (date-picker).'
      };
    }

    // Kolom "Jenis Kelamin Wali" belum ada di data PUSAKA saat ini
    // (lihat pusaka_queue_pendaftaran.js) — kalau memang belum diisi,
    // berhenti dengan pesan jelas, jangan menebak jenis kelamin wali.
    // v0.2.80: JK Wali diambil dari NIK Wali (kode tanggal lahir > 40 = Perempuan) — pasti sama
    // dengan data resmi. SATUSEHAT menolak bila JK/tgl lahir wali tidak cocok dengan registri
    // ("tanggal lahir atau jenis kelamin wali tidak cocok dengan data yang sudah terdaftar").
    // Kolom Excel hanya dipakai bila NIK Wali tidak bisa dibaca.
    const jkDariNikWali = (() => {
      const d = String(nikWali || '').replace(/\D+/g, '');
      if (d.length !== 16) return '';
      const h = parseInt(d.substr(6, 2), 10);
      if (!(h >= 1 && h <= 71) || (h > 31 && h < 41)) return '';
      return h > 40 ? 'Perempuan' : 'Laki-laki';
    })();
    const waliJkExcel = cariAlias(['Jenis Kelamin Wali', 'JK Wali']) || (patient && patient.waliJenisKelamin) || '';
    if (jkDariNikWali && waliJkExcel && normalizeGender(waliJkExcel) !== normalizeGender(jkDariNikWali)) {
      console.log(`  ℹ JK Wali di Excel ("${waliJkExcel}") berbeda dari NIK Wali — memakai "${jkDariNikWali}" (dari NIK).`);
    }
    const waliJk = jkDariNikWali || waliJkExcel;
    if (!(await pilihJenisKelaminWali(page, waliJk))) {
      console.log('  ❌ Jenis Kelamin Wali gagal diisi — kemungkinan besar kolom "Jenis Kelamin Wali" belum ada di data PUSAKA.');
      await simpanDebugDropdownPencarian(page, 'data-wali-jenis-kelamin-gagal', 'identitas');
      return {
        ok: false,
        code: 'DATA_WALI_JENIS_KELAMIN_TIDAK_TERSEDIA',
        keterangan: 'Data Wali (NIK/Nama/Tanggal Lahir) sudah terisi, tetapi Jenis Kelamin Wali belum tersedia di data PUSAKA — tambahkan kolom "Jenis Kelamin Wali" di sumber data.'
      };
    }

    if (!(await pastikanNomorWaliSamaPeserta(page))) {
      console.log('  ❌ Checkbox "Nomor sama dengan peserta" (No. WhatsApp Wali) gagal dipastikan tercentang.');
      await simpanDebugDropdownPencarian(page, 'data-wali-nomor-sama-peserta-gagal', 'identitas');
      return {
        ok: false,
        code: 'DATA_WALI_WHATSAPP_GAGAL',
        keterangan: 'Data Wali (NIK/Nama/Tanggal Lahir/Jenis Kelamin) sudah terisi, tetapi checkbox "Nomor sama dengan peserta" gagal dipastikan tercentang.'
      };
    }

    console.log('  ✓ Data Wali (NIK, Nama, Tanggal Lahir, Jenis Kelamin, No. WhatsApp) berhasil diisi otomatis.');
    return { ok: true };
  }

  const cekStatus = async () => {
    const kandidat = [
      label.locator('xpath=preceding::input[@type="checkbox"][1]'),
      label.locator('xpath=ancestor::label[1]//input[@type="checkbox"]'),
      label.locator('xpath=preceding-sibling::*[1]//input[@type="checkbox"]')
    ];
    for (const k of kandidat) {
      const ada = await k.first().count().catch(() => 0);
      if (ada) {
        const dicentang = await k.first().isChecked().catch(() => null);
        if (dicentang !== null) return dicentang;
      }
    }
    return null;
  };

  let status = await cekStatus();
  if (status === true) return { ok: true };

  const targetKlik = [
    label,
    label.locator('xpath=preceding::input[@type="checkbox"][1]').first(),
    label.locator('xpath=preceding-sibling::*[1]').first(),
    label.locator('xpath=ancestor::div[contains(@class,"flex")][1]').first()
  ];

  for (const target of targetKlik) {
    try {
      if (await target.isVisible({ timeout: 500 }).catch(() => false)) {
        await target.click({ force: true }).catch(async () => {
          await target.evaluate(el => el.click()).catch(() => {});
        });
        await page.waitForTimeout(300);
        status = await cekStatus();
        if (status === true) return { ok: true };
      }
    } catch (_) {}
  }

  if (status !== true) {
    console.log('  ⚠ Checkbox "Daftarkan tanpa data wali" tidak bisa dipastikan tercentang.');
    await simpanDebugDropdownPencarian(page, 'checkbox-tanpa-wali-gagal', 'identitas');
  }
  return status === true
    ? { ok: true }
    : { ok: false, code: 'CHECKBOX_TANPA_WALI_GAGAL', keterangan: 'Checkbox "Daftarkan tanpa data wali" tidak bisa dipastikan tercentang.' };
}

async function lengkapiIdentitasForm(page, patient, hasilCekNik) {
  if (hasilCekNik.status === 'TIDAK_DITEMUKAN') {
    if (!patient.namaLengkap || !patient.tanggalLahir || !patient.jenisKelamin || !patient.noWhatsapp) {
      return { ok: false, code: 'DATA_IDENTITAS_MANUAL_TIDAK_LENGKAP' };
    }

    // v0.2.6: dulu titik-titik cek di bawah ini langsung menyimpulkan
    // SUDAH_HADIR dan skip kalau popup "Data Peserta ditemukan" muncul
    // lagi. Sekarang: pakai data Dukcapil (klik Gunakan Data lagi) dan
    // LEWATI sisa langkah isi manual (nama/tanggal lahir/jenis kelamin
    // sudah otomatis terisi oleh Gunakan Data), lalu lanjut ke WhatsApp.
    let dataDukcapilDipakai = false;

    if (await cekDataPesertaDitemukanUlang(page)) {
      const hasilUlang = await tanganiDataPesertaDitemukanUlang(page, patient);
      if (!hasilUlang.ok) return { ok: false, code: hasilUlang.code, keterangan: hasilUlang.keterangan };
      dataDukcapilDipakai = true;
    }

    if (!dataDukcapilDipakai) {
      if (!(await isiNamaManual(page, patient))) return { ok: false, code: 'NAMA_MANUAL_GAGAL' };

      if (await cekDataPesertaDitemukanUlang(page)) {
        const hasilUlang = await tanganiDataPesertaDitemukanUlang(page, patient);
        if (!hasilUlang.ok) return { ok: false, code: hasilUlang.code, keterangan: hasilUlang.keterangan };
        dataDukcapilDipakai = true;
      }
    }

    if (!dataDukcapilDipakai) {
      if (!(await isiTanggalLahir(page, patient.tanggalLahir))) {
        // Kalau tanggal lahir gagal, cek dulu apakah penyebabnya popup ini
        // (bukan kalendernya sendiri) sebelum melaporkan gagal biasa.
        if (await cekDataPesertaDitemukanUlang(page)) {
          const hasilUlang = await tanganiDataPesertaDitemukanUlang(page, patient);
          if (!hasilUlang.ok) return { ok: false, code: hasilUlang.code, keterangan: hasilUlang.keterangan };
          dataDukcapilDipakai = true;
        } else {
          return { ok: false, code: 'TANGGAL_LAHIR_GAGAL' };
        }
      }
    }

    if (!dataDukcapilDipakai) {
      if (!(await pilihJenisKelamin(page, patient.jenisKelamin))) {
        await simpanDebugDropdownPencarian(page, 'jenis-kelamin-gagal', 'identitas');
        return { ok: false, code: 'JENIS_KELAMIN_GAGAL' };
      }
    }

    if (dataDukcapilDipakai) {
      // v0.2.12: bukti nyata — SEMUA kejadian BARIS_LIST_DATA_INDIVIDU_
      // TIDAK_COCOK ("NIK cocok tetapi nama berbeda") di beberapa run
      // terakhir 100% didahului "Gunakan Data". Begitu Gunakan Data
      // dipakai, Nama Lengkap terisi versi RESMI dari Dukcapil, yang
      // bisa beda format/ejaan dari nama di data PUSAKA (transkripsi
      // desa) — padahal NIK-nya (unik per orang) sudah pasti benar.
      // Tandai di sini supaya pilihDataIndividu() nanti tahu untuk lebih
      // toleran soal kecocokan nama untuk pasien ini.
      patient.__dataDukcapilDipakai = true;
    }
  }

  // WA tetap dipastikan dari PUSAKA: data Dukcapil tidak selalu mengisinya.
  if (!(await isiWhatsapp(page, patient))) return { ok: false, code: 'WHATSAPP_GAGAL' };
  return { ok: true };
}

async function klikSelanjutnya(page, patient = null) {
  // v0.2.6: sebelumnya HANYA 1x percobaan (locator timeout 900ms) tanpa
  // retry sama sekali — beda pola dari hampir semua fungsi klik lain di
  // file ini. Bukti nyata: SELANJUTNYA_IDENTITAS_GAGAL terjadi berulang
  // untuk pasien yang datanya berbeda-beda (bukan soal data spesifik),
  // konsisten dengan tombol yang butuh waktu sedikit lebih lama untuk
  // aktif (mis. menunggu validasi async field Jenis Kelamin/WhatsApp
  // selesai) daripada 900ms sekali coba.
  //
  // v0.2.11: bukti nyata (screenshot UCUP & Ao abdurahman, lansia) —
  // tombol Selanjutnya ternyata memang DISABLED terus karena field "No.
  // Whatsapp Aktif" KOSONG LAGI tepat di titik ini, walau isiWhatsapp()
  // di panggilan SEBELUM loop ini sempat melaporkan berhasil (checkbox
  // "Daftarkan tanpa data wali" sendiri sudah benar tercentang, itu
  // bukan penyebabnya). Berarti nilainya sempat ke-reset lagi SETELAH
  // verifikasi awal tapi SEBELUM tombol ini dicek/diklik. Sebelumnya
  // retry di sini cuma menunggu tombol aktif sendiri tanpa pernah
  // mengisi ulang field yang kosong itu — percuma diulang berkali-kali
  // kalau akar masalahnya tidak pernah disentuh. Sekarang: kalau
  // tombolnya disabled, cek & isi ulang WhatsApp (dan Jenis Kelamin)
  // dulu sebelum mencoba lagi.
  //
  // v0.2.34: bukti nyata (dump HTML, kasus EDEL WAIS PUTRI HELMINA) —
  // field "Nama Lengkap" Peserta (input name="Nama") bisa KOSONG di
  // titik ini walau bukan kasus field Wali yang salah kena (sudah
  // ditambal v0.2.33). Penyebabnya: popup "Data Peserta ditemukan"
  // muncul lagi di tengah isi manual → kode mengklik "Gunakan Data" dan
  // MENGANGGAP semua field Peserta (termasuk Nama Lengkap) otomatis
  // terisi dari Dukcapil, lalu MELEWATI isiNamaManual() sama sekali
  // (lihat lengkapiIdentitasForm). Asumsi itu ternyata tidak selalu
  // benar — kadang "Gunakan Data" tidak mengisi Nama Lengkap sama
  // sekali, dan field itu tetap <input> kosong yang bisa diedit (bukan
  // div terkunci). Tambahkan pengecekan & isi ulang Nama Lengkap juga
  // di sini sebagai jaring pengaman — aman untuk kasus field benar2
  // terkunci (locator tidak ketemu, di-skip).
  const cekIsiNamaPesertaJikaKosong = async () => {
    if (!patient) return;
    const input = await locatorVisible([page.locator('input[name="Nama"]').first()], 500);
    if (!input) return; // terkunci dari Dukcapil (bukan <input> biasa) — aman diabaikan
    const nilai = (await input.inputValue().catch(() => '')).trim();
    if (nilai) return; // sudah terisi
    const target = String(patient.namaLengkap || '').trim();
    if (!target) return;
    console.log('  ⚠ Nama Lengkap Peserta kosong — mengisi ulang sebelum coba lagi...');
    await setInputFramework(input, target).catch(() => {});
    // v0.2.39: bukti nyata (dump HTML, kasus M. ELZAN ABDIMANAF) — jaring
    // pengaman v0.2.34 di atas TERNYATA TIDAK BEKERJA: field masih kosong
    // di dump akhir walau logika ini seharusnya sudah jalan. Belum jelas
    // apakah setInputFramework gagal SEKETIKA (event Vue tidak terpasang
    // dengan benar untuk field ini) atau sempat berhasil lalu ke-reset
    // lagi belakangan (pola sama seperti field lain di file ini). Log
    // diagnostik ini HANYA untuk memastikan yang mana sebelum menambal —
    // jangan dihapus sampai penyebabnya benar-benar terkonfirmasi dari
    // run berikutnya.
    const nilaiSetelahIsi = (await input.inputValue().catch(() => '')).trim();
    console.log(`  [DIAGNOSTIK NAMA] setelah isi ulang, nilai field = "${nilaiSetelahIsi}" (target: "${target}")`);
  };

  for (let percobaan = 1; percobaan <= 4; percobaan++) {
    // v0.2.45: bukti nyata (run 20+ pasien, dump nilai form membuktikan
    // SEMUA field — termasuk Jenis Kelamin Wali via klik sungguhan v0.2.44
    // — sudah benar) — tombol tetap disabled walau tidak ada satupun field
    // yang terbukti salah lagi. Hipotesis tersisa: ada elemen (kemungkinan
    // besar dropdown Jenis Kelamin Wali yang baru saja diklik) yang belum
    // "ter-commit" — fokus/state-nya masih menggantung sehingga validasi
    // form Vue belum sempat mengevaluasi ulang. Percobaan murah sebelum
    // menyerah: paksa blur elemen aktif & klik area netral (judul modal)
    // supaya event blur/click-outside sungguhan terkirim.
    await page.evaluate(() => {
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
    }).catch(() => {});
    await page.waitForTimeout(200);

    const loc = await locatorVisible([
      // v0.2.40: bukti nyata (markup mentah dump HTML) — tombol
      // sebenarnya berisi "Selanjutnya <!---->" (ADA SPASI setelah kata
      // sebelum komentar Vue). Regex lama /^Selanjutnya$/i (pas persis,
      // tanpa toleransi spasi) kemungkinan besar TIDAK PERNAH cocok
      // karena itu — menjelaskan kenapa locator gagal ditemukan di
      // SEMUA 4 percobaan pada SEMUA kejadian SELANJUTNYA_IDENTITAS_GAGAL
      // (baris diagnostik di dalam blok "if (loc)" tidak pernah tercetak
      // sama sekali, di berapa pun run yang sudah dicoba — locator-nya
      // sendiri yang gagal, bukan isi ulang field). Longgarkan toleransi
      // spasi di depan/belakang — ini cuma memperluas kecocokan, tidak
      // mungkin salah arah ke elemen lain.
      page.getByRole('button', { name: /^\s*Selanjutnya\s*$/i }).last(),
      page.getByText(/^\s*Selanjutnya\s*$/i).last(),
      page.locator('button, [role="button"], div, span').filter({ hasText: /^\s*Selanjutnya\s*$/i }).last()
    ], 900);
    if (loc) {
      // v0.2.40: bukti nyata — elemen tombol ini adalah <div>, bukan
      // <button>/<input>, jadi loc.isEnabled() Playwright SELALU
      // mengembalikan true (isEnabled() cuma berlaku untuk kontrol form
      // native) — "disabled" di sini murni gaya CSS (class
      // "bg-disabled cursor-not-allowed"), tidak pernah terdeteksi lewat
      // isEnabled(). Ini membuat kode LANGSUNG klik di percobaan
      // pertama tanpa pernah menjalankan isi-ulang, bahkan saat tombol
      // jelas-jelas masih abu-abu/disabled secara visual. Cek class
      // attribute-nya langsung sebagai gantinya.
      const cls = (await loc.getAttribute('class').catch(() => '')) || '';
      const enabled = !/bg-disabled|cursor-not-allowed/i.test(cls);
      if (enabled) {
        await loc.click({ force: true });
        await page.waitForTimeout(500);
        return true;
      }
      if (patient && percobaan < 4) {
        console.log(`  ⚠ Tombol Selanjutnya masih disabled (percobaan ${percobaan}) — mengisi ulang Nama Lengkap/Jenis Kelamin/WhatsApp sebelum coba lagi...`);
        await cekIsiNamaPesertaJikaKosong();
        await pilihJenisKelamin(page, patient.jenisKelamin).catch(() => {});
        await isiWhatsapp(page, patient).catch(() => {});

        // v0.2.41: bukti nyata (run 50 pasien, 2026-09-17) — retry di atas
        // HANYA mengisi ulang field milik PESERTA. Untuk pasien yang punya
        // seksi "Isi Data Wali" (balita/tanpa NIK), pastikanDaftarTanpaWali()
        // yang mengisi NIK/Nama/Tanggal Lahir/Jenis Kelamin/WA Wali HANYA
        // dipanggil SEKALI di prosesPendaftaranBaru(), SEBELUM loop retry ini
        // — padahal file ini sendiri sudah berkali-kali membuktikan (lihat
        // catatan v0.2.7 & v0.2.34 & v0.2.39) bahwa field bisa TER-RESET
        // ASYNC tepat sebelum Selanjutnya diklik. Semua pasien dengan Data
        // Wali yang gagal SELANJUTNYA_IDENTITAS_GAGAL di run tsb SUDAH
        // dilaporkan "✓ Data Wali ... berhasil diisi otomatis" sebelumnya —
        // artinya kemungkinan besar salah satu field Wali ikut ter-reset
        // dan tidak pernah diisi ulang oleh retry ini. Tambal: kalau data
        // Wali memang ada di PUSAKA untuk pasien ini, panggil ulang
        // pastikanDaftarTanpaWali() juga di sini — setiap fungsi isi-nya
        // sudah memeriksa nilai yang sudah benar lebih dulu (idempoten),
        // jadi aman dipanggil berulang tanpa mengubah field yang sudah OK.
        const adaDataWaliUntukDicoba = patient && (patient.waliNik || (patient.rawRow && (patient.rawRow['NIK Wali'] || patient.rawRow['NIK Orang Tua'] || patient.rawRow['NIK Ortu'])));
        if (adaDataWaliUntukDicoba) {
          const waliUlang = await pastikanDaftarTanpaWali(page, patient).catch(() => null);
          if (!waliUlang || !waliUlang.ok) {
            console.log(`  ⚠ [DIAGNOSTIK WALI] pengisian ulang Data Wali saat retry gagal/tidak lengkap (code: ${waliUlang && waliUlang.code || '(tidak diketahui)'}).`);
          }
        }
      }
    } else if (percobaan === 1) {
      // v0.2.40: jaring bukti — kalau perbaikan regex di atas TERNYATA
      // belum cukup, baris ini akan tercetak dan memastikan penyebabnya
      // memang locator gagal ditemukan (bukan hal lain), supaya langkah
      // berikutnya tidak menebak lagi.
      console.log('  ⚠ [DIAGNOSTIK SELANJUTNYA] Tombol "Selanjutnya" tidak ditemukan sama sekali oleh locator manapun (percobaan 1).');
    }
    if (percobaan < 4) await page.waitForTimeout(500 * percobaan);
  }
  // v0.2.42: bukti asli sebelum menyerah — lihat komentar dumpNilaiFormSaatIni
  // di atas. Dump ini yang akan menjawab persis field mana yang masih
  // kosong/salah, bukan dump HTML lama yang selalu buta terhadap .value.
  await dumpNilaiFormSaatIni(page, 'selanjutnya-gagal-final');
  return false;
}

function parseRiwayatLayanan(text) {
  const clean = String(text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  const puskesmas = clean.match(/Puskesmas pemeriksa:\s*([^\n]+?)(?:\n|Tanggal pemeriksaan:)/i);
  const tanggal = clean.match(/Tanggal pemeriksaan:\s*([^\n]+?)(?:\n|Layanan:)/i);
  const layanan = clean.match(/Layanan:\s*([^\n]+)/i);
  return {
    puskesmas: puskesmas ? puskesmas[1].trim() : '',
    tanggal: tanggal ? tanggal[1].trim() : '',
    layanan: layanan ? layanan[1].trim() : ''
  };
}

// v0.2.59: bukti nyata (screenshot LANGSUNG dari pengguna — modal "Terjadi
// kesalahan" / "Gagal memproses data. Silakan coba lagi." muncul tepat di
// layar Isi Identitas setelah Cek NIK dikirim) — SEMUA popup error generik
// SATUSEHAT (server sesaat, cuma tombol "Ok") disatukan ke SATU fungsi di
// sini, supaya bisa dipakai juga di isiNikFormDanCek() — yang SEBELUM ini
// SAMA SEKALI tidak mendeteksi popup error apa pun, cuma polling "Data
// Peserta ditemukan"/"Data Tidak Ditemukan" sampai 8 detik lalu menyerah
// dengan HASIL_CEK_NIK_TIMEOUT yang menyesatkan. HASIL_CEK_NIK_TIMEOUT
// adalah kode gagal TERBANYAK di semua run sejauh ini (hampir separuh
// pasien) — kemungkinan besar sebagian besar sebenarnya popup generik ini
// yang tidak pernah dikenali, sama seperti pola MODAL_VALIDASI_TIDAK_MUNCUL
// yang sudah terbukti berulang kali sebelumnya. Variannya sampai sekarang
// (masing-masing sudah dibuktikan lewat kejadian nyata terpisah):
//  - "Terjadi kesalahan" + "permintaan anda tidak dapat kami penuhi" (v0.2.52)
//  - "Internal Server Error" + "Belum bisa memproses data" (v0.2.58)
//  - "Terjadi kesalahan" + "Gagal memproses data" (v0.2.59, screenshot Cek NIK)
async function tanganiPopupErrorGenerikSatuSehat(page, body) {
  let code = null;
  let keterangan = null;
  if (/Terjadi kesalahan/i.test(body) && /permintaan anda tidak dapat kami penuhi/i.test(body)) {
    code = 'PERMINTAAN_TIDAK_DAPAT_DIPENUHI';
    keterangan = 'SATUSEHAT menolak permintaan dengan pesan generik "permintaan anda tidak dapat kami penuhi, silahkan cek kembali data permintaan anda" — penyebab pasti belum diketahui, kemungkinan ada format data yang ditolak backend.';
  } else if (/Internal Server Error/i.test(body) && /Belum bisa memproses data/i.test(body)) {
    code = 'INTERNAL_SERVER_ERROR_SATUSEHAT';
    keterangan = 'SATUSEHAT menampilkan popup "Internal Server Error — Belum bisa memproses data. Silakan coba lagi." — kemungkinan besar transient, kemungkinan berhasil kalau diulang di run berikutnya.';
  } else if (/Terjadi kesalahan/i.test(body) && /Gagal memproses data/i.test(body)) {
    code = 'GAGAL_MEMPROSES_DATA_SATUSEHAT';
    keterangan = 'SATUSEHAT menampilkan popup "Terjadi kesalahan — Gagal memproses data. Silakan coba lagi." — kemungkinan besar transient (server sesaat), kemungkinan berhasil kalau diulang di run berikutnya.';
  } else if (/Terjadi kesalahan/i.test(body) && /tidak dapat mengolah data anda/i.test(body)) {
    // v0.2.71: bukti nyata (screenshot pengguna langsung, 2026-09-24) —
    // varian KEEMPAT popup error generik SATUSEHAT: "Terjadi kesalahan —
    // kami tidak dapat mengolah data anda. info lebih lanjut, silahkan
    // hubungi helpdesk". Beda dari varian "permintaan anda tidak dapat
    // kami penuhi" (PERMINTAAN_TIDAK_DAPAT_DIPENUHI) maupun "Gagal
    // memproses data" (GAGAL_MEMPROSES_DATA_SATUSEHAT) di atas — pesannya
    // beda persis, jadi diberi kode terpisah supaya gampang dibedakan di
    // laporan CSV. Pengguna mengonfirmasi ini murni masalah server
    // SATUSEHAT saat itu (bukan data pasien), konsisten dengan pola
    // popup generik lain yang sudah ditangani sebelumnya.
    code = 'TIDAK_DAPAT_MENGOLAH_DATA_SATUSEHAT';
    keterangan = 'SATUSEHAT menampilkan popup "Terjadi kesalahan — kami tidak dapat mengolah data anda. info lebih lanjut, silahkan hubungi helpdesk." — dikonfirmasi pengguna sebagai masalah server SATUSEHAT sesaat, kemungkinan berhasil kalau diulang di run berikutnya.';
  }
  if (!code) return null;
  const tombolOk = page.getByRole('button', { name: /^Ok$/i }).last();
  await tombolOk.click({ force: true, timeout: 1500 }).catch(() => {});
  await page.waitForTimeout(400);
  return { status: 'ERROR', code, keterangan };
}

async function deteksiHasilIdentitas(page) {
  // v0.2.53: bukti nyata (run bot gabungan 2 tab — MODAL_VALIDASI_TIDAK_MUNCUL
  // jadi kode gagal yang sangat sering, mis. 2/5 pasien pertama di satu run)
  // — pola yang SAMA persis dengan DAFTAR_BARU_GAGAL yang sudah ditambal
  // (v0.2.50): environment gabungan ini konsisten lebih lambat merender
  // daripada run standalone Dewasa sebelumnya. Batas waktu 7 detik di sini
  // kemungkinan besar sudah tidak cukup lagi. Dinaikkan ke 12 detik —
  // longgar tapi tidak berlebihan, konsisten dengan batas waktu verifikasi
  // Pelayanan cadangan yang sudah dipakai di modul lain (~12 detik).
  let deadline = Date.now() + 12000;
  let deadlineDiperpanjang = false;
  while (Date.now() < deadline) {
    const body = await page.locator('body').innerText().catch(() => '');
    // v0.2.36: bukti nyata (DUA dump identik) — apa yang sebelumnya
    // dilaporkan sebagai MODAL_VALIDASI_TIDAK_MUNCUL ternyata BUKAN
    // modal validasi sama sekali, melainkan halaman "Terjadi Kesalahan
    // — Silahkan lakukan login ulang": sesi SATUSEHAT habis DI TENGAH
    // pasien ini. runner_pendaftaran_dewasa.js SUDAH punya pemulihan
    // untuk sesi habis (bukaCariIndividu gagal → deteksi URL
    // /auth/login → cobaLoginUlangDiTengahAntrean, pause untuk CAPTCHA
    // manual, lanjut pasien yang sama) — itu jalan di AWAL pasien
    // BERIKUTNYA, bukan di titik ini. Jadi di sini cukup laporkan
    // status yang akurat untuk pasien ini SAJA (bukan lempar exception
    // yang bisa mengganggu pemulihan otomatis itu) — biarkan loop
    // lanjut normal ke pasien berikutnya seperti biasa.
    if (/Terjadi Kesalahan/i.test(body) && /lakukan login ulang/i.test(body)) {
      return { status: 'SESI_KEDALUWARSA', code: 'SESI_KEDALUWARSA', keterangan: 'Sesi SATUSEHAT habis di tengah proses pasien ini — perlu login ulang manual (CAPTCHA). Bot akan mencoba pulih otomatis di pasien berikutnya.' };
    }
    // v0.2.59: tiga varian popup error generik SATUSEHAT (v0.2.52, v0.2.58,
    // v0.2.59 — lihat catatan lengkap di tanganiPopupErrorGenerikSatuSehat
    // di atas fungsi ini) sekarang dicek lewat satu fungsi bersama, supaya
    // varian baru yang ditambahkan di sana otomatis ikut dikenali di sini.
    const popupErrorGenerik = await tanganiPopupErrorGenerikSatuSehat(page, body);
    if (popupErrorGenerik) return popupErrorGenerik;
    // v0.2.22: bukti nyata (screenshot) — SATUSEHAT punya modal TERPISAH
    // khusus saat kombinasi Peserta+Wali tidak lolos validasi silang:
    // "Data peserta ATAU WALI tidak valid" (bukan cuma "Data peserta
    // tidak valid" seperti di bawah) — teks "atau wali" di tengah bikin
    // regex lama tidak pernah cocok, selalu jatuh ke timeout 7 detik
    // (MODAL_VALIDASI_TIDAK_MUNCUL). Dicek LEBIH DULU supaya tidak
    // pernah ketiban regex generik di bawahnya.
    // v0.2.80: bukti nyata (screenshot run #68) — modal "tanggal lahir atau jenis kelamin wali
    // tidak cocok dengan data yang sudah terdaftar di sistem". Sebelumnya TIDAK dikenali sehingga
    // dilaporkan MODAL_VALIDASI_TIDAK_MUNCUL. Ini kegagalan DATA (bukan transient).
    if (/tanggal lahir atau jenis kelamin wali\s+tidak cocok/i.test(body)) {
      return { status: 'WALI_TIDAK_COCOK', code: 'WALI_TIDAK_COCOK', keterangan: 'SATUSEHAT: tanggal lahir atau jenis kelamin Wali tidak cocok dengan data terdaftar — periksa NIK/Tgl Lahir Wali di Excel.' };
    }
    if (/Data peserta atau wali tidak valid/i.test(body)) {
      return { status: 'PESERTA_WALI_TIDAK_VALID' };
    }
    if (/Data peserta tidak valid/i.test(body)) {
      return { status: 'DATA_TIDAK_VALID', keterangan: 'SATUSEHAT menyatakan data peserta tidak valid.' };
    }
    if (/Individu sudah menerima layanan/i.test(body)) {
      const riwayat = parseRiwayatLayanan(body);
      const own = /pagerageung/i.test(riwayat.puskesmas);
      return {
        status: own ? 'SUDAH_DIPERIKSA_PAGERAGEUNG' : 'SUDAH_DIPERIKSA_PUSKESMAS_LAIN',
        riwayat,
        keterangan: riwayat.puskesmas
          ? `Sudah menerima layanan di ${riwayat.puskesmas}${riwayat.tanggal ? `, ${riwayat.tanggal}` : ''}.`
          : 'Individu sudah menerima layanan sebelumnya.'
      };
    }
    // v0.2.55: bukti nyata (PENGLIHATAN LANGSUNG pengguna + korelasi 100%
    // di log — SETIAP kejadian MODAL_VALIDASI_TIDAK_MUNCUL selama ini
    // TERNYATA selalu tepat setelah jalur "Tidak punya NIK" berhasil
    // dijalankan) — popup validasi KEDUA (setelah centang "Tidak punya
    // NIK" lalu klik Selanjutnya lagi) memakai kalimat BERBEDA: "Data
    // Wali valid" — bukan "Data peserta valid" seperti popup pertama.
    // Regex lama tidak pernah cocok dengan variasi ini, jadi bot selalu
    // menunggu penuh sampai timeout tanpa pernah mengenali popup yang
    // sebenarnya SUDAH muncul di layar. Ini kemungkinan besar penyebab
    // ASLI dari hampir semua MODAL_VALIDASI_TIDAK_MUNCUL yang terjadi
    // berulang-ulang selama ini — BUKAN soal batas waktu (v0.2.53 kemarin
    // menaikkan timeout tidak akan pernah menolong kasus ini, karena
    // masalahnya bukan waktu, tapi teks yang tidak dikenali).
    if (/Data (peserta|wali) valid/i.test(body)) {
      return { status: 'VALID' };
    }
    // v0.2.56: bukti nyata (dump HTML modal-validasi-tidak-muncul &
    // validasi-gagal-status-ERROR, 2026-09-22T23-35-41 — pasien M.IKRAM
    // MUKAROM, balita+wali — KEDUA dump, termasuk yang diambil ~600ms
    // SETELAH deadline 12 detik lewat, masih menunjukkan spinner "Proses
    // validasi data.." di DOM) — BUKAN soal teks modal yang tidak
    // dikenali (semua varian yang diketahui sudah dicek di atas), tapi
    // server SATUSEHAT sungguh belum selesai memproses validasi saat
    // deadline tercapai. Pola sama seperti toast "Memproses data.." di
    // klikDaftarkanTanpaNik (~baris 2496) yang terbukti kadang butuh
    // sampai ~30 detik saat mode gabungan (2 tab paralel) berbeban —
    // kemungkinan diperparah di sini karena validasi silang peserta+wali
    // sekaligus. Perpanjang SEKALI ke ±30 detik total HANYA kalau
    // spinner ini masih benar-benar terlihat tepat saat deadline awal
    // mau habis — supaya kasus modal yang memang tidak pernah muncul
    // sama sekali (mis. popup generik yang belum dikenali) tidak ikut
    // menunggu lebih lama tanpa alasan.
    if (!deadlineDiperpanjang && Date.now() > deadline - 400 && /Proses validasi data/i.test(body)) {
      console.log('  ⏳ Modal validasi belum muncul & spinner "Proses validasi data.." masih tampil — server tampak lambat, perpanjang tunggu ke ±30 detik...');
      deadline = Date.now() + 18000;
      deadlineDiperpanjang = true;
    }
    await page.waitForTimeout(300);
  }
  console.log('❌ Modal validasi ("Data peserta valid/tidak valid"/"Individu sudah menerima layanan") tidak muncul setelah Selanjutnya.');
  await simpanDebugDropdownPencarian(page, 'modal-validasi-tidak-muncul', 'identitas');
  return { status: 'ERROR', code: 'MODAL_VALIDASI_TIDAK_MUNCUL' };
}

// v0.2.22: pemulihan yang diminta user setelah modal "Data peserta atau
// wali tidak valid" muncul — alur yang sudah dikonfirmasi lewat
// screenshot: klik "Periksa Kembali" (menutup modal, kembali ke form
// identitas) -> centang "Tidak punya NIK" (peserta didaftarkan tanpa
// verifikasi Dukcapil berbasis NIK sama sekali) -> klik Selanjutnya
// lagi -> validasi ulang. Data Wali yang sudah terisi TIDAK ikut
// terhapus oleh langkah ini (dikonfirmasi dari screenshot), jadi tidak
// perlu diisi ulang.
async function klikPeriksaKembali(page) {
  const kandidat = [
    page.getByRole('button', { name: /^Periksa Kembali$/i }).last(),
    page.getByText(/^Periksa Kembali$/i).last()
  ];
  for (const btn of kandidat) {
    if (await btn.isVisible({ timeout: 1200 }).catch(() => false)) {
      await btn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(600);
      return true;
    }
  }
  return false;
}

async function pastikanTidakPunyaNik(page) {
  const label = page.getByText(/Tidak punya NIK/i).first();
  if (!(await label.isVisible({ timeout: 1500 }).catch(() => false))) return false;

  const cekStatus = async () => {
    const kandidat = [
      label.locator('xpath=preceding::input[@type="checkbox"][1]'),
      label.locator('xpath=ancestor::label[1]//input[@type="checkbox"]'),
      label.locator('xpath=preceding-sibling::*[1]//input[@type="checkbox"]')
    ];
    for (const k of kandidat) {
      const ada = await k.first().count().catch(() => 0);
      if (ada) {
        const dicentang = await k.first().isChecked().catch(() => null);
        if (dicentang !== null) return dicentang;
      }
    }
    return null;
  };

  let status = await cekStatus();
  if (status === true) return true;

  const targetKlik = [
    label,
    label.locator('xpath=preceding::input[@type="checkbox"][1]').first(),
    label.locator('xpath=preceding-sibling::*[1]').first()
  ];
  for (const target of targetKlik) {
    try {
      if (await target.isVisible({ timeout: 500 }).catch(() => false)) {
        await target.click({ force: true }).catch(async () => {
          await target.evaluate(el => el.click()).catch(() => {});
        });
        await page.waitForTimeout(300);
        status = await cekStatus();
        if (status === true) return true;
      }
    } catch (_) {}
  }
  return status === true;
}

async function pulihkanTanpaNikSetelahWaliTidakValid(page, patient) {
  console.log('  ⚠ Data peserta+wali tidak valid — beralih ke jalur "Tidak punya NIK" (sesuai instruksi pemulihan)...');
  // v0.2.54: bukti nyata — tombol "Periksa Kembali" cuma ada di modal
  // hasil "Data peserta (atau wali) tidak valid" (layar terpisah). Untuk
  // popup generik "Terjadi kesalahan" (v0.2.52), "Ok" SUDAH menutup popup
  // itu dan mengembalikan ke form identitas LANGSUNG — tidak pernah ada
  // "Periksa Kembali" untuk kasus ini. Kalau tombolnya memang tidak ada,
  // anggap sudah berada di form (bukan kegagalan) & lanjut ke centang
  // "Tidak punya NIK" — jangan menyerah di langkah ini.
  const periksaKembaliAda = await klikPeriksaKembali(page);
  if (!periksaKembaliAda) {
    console.log('  ℹ Tombol "Periksa Kembali" tidak ada (kemungkinan sudah kembali ke form) — lanjut coba centang "Tidak punya NIK" langsung.');
  }
  if (!(await pastikanTidakPunyaNik(page))) {
    console.log('  ❌ Checkbox "Tidak punya NIK" gagal dipastikan tercentang.');
    await simpanDebugDropdownPencarian(page, 'tidak-punya-nik-gagal', 'identitas');
    return false;
  }
  if (!(await klikSelanjutnya(page, patient))) {
    console.log('  ❌ Tombol Selanjutnya (setelah centang "Tidak punya NIK") gagal diklik.');
    await simpanDebugDropdownPencarian(page, 'selanjutnya-setelah-tanpa-nik-gagal', 'identitas');
    return false;
  }
  console.log('  ✓ Beralih ke jalur "Tidak punya NIK" — mencoba validasi ulang.');
  return true;
}

async function lanjutkanDataValid(page) {
  // v0.2.55: sama seperti di deteksiHasilIdentitas — modal "Lanjutkan"
  // setelah jalur "Tidak punya NIK" bisa berjudul "Data Wali valid",
  // bukan cuma "Data peserta valid". scope yang tidak ketemu modalnya
  // bikin klikClickableDariTeks tidak pernah mencoba klik "Lanjutkan"
  // sama sekali — persis "bot diam" yang dilaporkan.
  const scope = await modalAktif(page, /Data (peserta|wali) valid/i);
  if (!(await klikClickableDariTeks(page, /^Lanjutkan$/i, { scope, timeout: 1400 }))) return false;
  await page.waitForTimeout(600);
  return page.getByText(/Data Pendukung/i).first().isVisible({ timeout: 2500 }).catch(() => true);
}

async function fieldContainerDariLabel(page, labelRegex) {
  const label = page.getByText(labelRegex).last();
  if (!(await label.isVisible({ timeout: 1200 }).catch(() => false))) return null;
  for (const xp of [
    'xpath=ancestor::div[.//select][1]',
    'xpath=ancestor::div[.//*[@role="button"]][1]',
    'xpath=ancestor::div[contains(@class,"form")][1]',
    'xpath=ancestor::div[1]',
    'xpath=ancestor::div[2]'
  ]) {
    const c = label.locator(xp).first();
    if ((await c.count().catch(() => 0)) && await c.isVisible({ timeout: 100 }).catch(() => false)) return c;
  }
  return label.locator('xpath=..');
}

async function pilihDropdownLabel(page, labelRegex, pilihan) {
  if (!pilihan) return false;
  const container = await fieldContainerDariLabel(page, labelRegex);
  if (!container) return false;

  const native = container.locator('select').first();
  if ((await native.count().catch(() => 0)) && await native.isVisible({ timeout: 200 }).catch(() => false)) {
    try {
      await native.selectOption({ label: pilihan });
      return true;
    } catch (_) {}
  }

  const currentText = normTeks(await container.innerText().catch(() => ''));
  if (currentText.includes(normTeks(pilihan))) return true;

  const clickTargets = [
    container.locator('[role="button"]').last(),
    container.locator('.cursor-pointer').last(),
    container.locator('div').last(),
    container
  ];
  let opened = false;
  for (const c of clickTargets) {
    if ((await c.count().catch(() => 0)) < 1) continue;
    if (!(await c.isVisible({ timeout: 100 }).catch(() => false))) continue;
    await c.click({ force: true }).catch(() => {});
    await page.waitForTimeout(220);
    const opt = page.getByText(new RegExp(`^${escRe(pilihan)}$`, 'i')).last();
    if (await opt.isVisible({ timeout: 500 }).catch(() => false)) {
      opened = true;
      await opt.click({ force: true });
      await page.waitForTimeout(250);
      break;
    }
  }
  return opened;
}

async function pilihPekerjaan(page, value, patient = null) {
  const alternatifAsli = splitAlternatif(value);
  if (!alternatifAsli.length) return false;
  const alternatif = perluasAlternatifPekerjaan(alternatifAsli);
  if (alternatif.length > alternatifAsli.length) {
    console.log(`ℹ Data pekerjaan "${value}" tidak biasanya ada di opsi resmi — mencoba alias: ${alternatif.slice(alternatifAsli.length).join(', ')}`);
  }

  const container = await fieldContainerDariLabel(page, /^Pekerjaan\s*\*?$/i);
  if (!container) return false;
  const clickTarget = container.locator('[role="button"], .cursor-pointer, input, div').last();

  // v0.2.1: retry buka modal (pola sama seperti bug modal Jenjang
  // Pendidikan di bot Sekolah) — kadang klik pertama belum sempat
  // membuka modal.
  const title = page.getByText(/Pilih Pekerjaan/i).last();
  let modalTerbuka = false;
  for (let percobaan = 1; percobaan <= 3 && !modalTerbuka; percobaan++) {
    await clickTarget.click({ force: true }).catch(async () => { await container.click({ force: true }).catch(() => {}); });
    await page.waitForTimeout(300 + percobaan * 150);
    modalTerbuka = await title.isVisible({ timeout: 1200 }).catch(() => false);
  }
  if (!modalTerbuka) {
    await simpanDebugDropdownPencarian(page, 'pekerjaan-modal-tidak-terbuka', alternatif.join('|'));
    return false;
  }
  const scope = await modalAktif(page, /Pilih Pekerjaan/i);

  for (const opsi of alternatif) {
    const inputs = scope.locator('input[type="text"], input[type="search"], input:not([type])');
    const count = await inputs.count().catch(() => 0);
    let search = null;
    for (let i = 0; i < count; i++) {
      const x = inputs.nth(i);
      if (await x.isVisible({ timeout: 100 }).catch(() => false)) { search = x; break; }
    }
    if (search) {
      await setInputFramework(search, opsi);
      await page.waitForTimeout(400);
    }

    // v0.2.4: bukti nyata — modal "Pilih Pekerjaan" kadang masih kosong
    // (hasil pencarian belum sempat termuat) tepat saat exact-match
    // pertama dicek, padahal opsi yang sama terbukti berhasil untuk
    // pasien lain di run lain (murni timing, bukan data mismatch).
    // Retry exact-match beberapa kali dengan jeda sebelum lanjut ke
    // fallback pencarian longgar.
    let ketemu = false;
    let exact = scope.getByText(rxExactToleran(opsi)).last();
    for (let percobaan = 1; percobaan <= 3 && !ketemu; percobaan++) {
      ketemu = await exact.isVisible({ timeout: 700 }).catch(() => false);
      if (!ketemu) {
        await page.waitForTimeout(350);
        exact = scope.getByText(rxExactToleran(opsi)).last();
      }
    }
    if (ketemu) {
      await exact.click({ force: true });
      await page.waitForTimeout(300);
      console.log(`✓ Pekerjaan dipilih: ${opsi}`);
      return true;
    }

    // v0.2.3: bukti nyata (screenshot "BELUM BEKERJA") membuktikan
    // kotak hasil pencarian bisa benar2 KOSONG untuk exact-match —
    // kemungkinan nama opsi resmi di SATUSEHAT sedikit berbeda kata/
    // susunan dari istilah di data PUSAKA. Fallback: cocokkan LONGGAR
    // (semua kata target harus muncul di teks kandidat, bukan harus
    // identik persis) sebelum menyerah total.
    const target = normTeks(opsi);
    const kataTarget = target.split(' ').filter(Boolean);
    if (kataTarget.length) {
      const kandidat = scope.locator('div, span, li, button, [role="option"]');
      const n = await kandidat.count().catch(() => 0);
      for (let i = 0; i < n; i++) {
        const el = kandidat.nth(i);
        if (!(await el.isVisible({ timeout: 80 }).catch(() => false))) continue;
        const txt = normTeks(await el.innerText().catch(() => ''));
        if (!txt || txt.length > 60) continue; // hindari kena container besar
        if (kataTarget.every(w => txt.includes(w))) {
          await el.click({ force: true }).catch(() => {});
          await page.waitForTimeout(300);
          console.log(`✓ Pekerjaan dipilih (cocok longgar untuk "${opsi}"): ${txt}`);
          return true;
        }
      }
    }
  }
  // v0.2.30: cadangan terakhir. Bukti nyata (21 Nov, putaran Gabungan #25): "BURUH HARIAN LEPAS" gagal
  // PEKERJAAN_GAGAL pada 6 dari 15 peserta — pencarian dengan teks penuh tidak menampilkan hasil apa pun.
  // Cari ulang dengan 2 kata pertama lalu 1 kata pertama, ambil opsi pendek dengan kecocokan kata terbanyak
  // (minimal separuh kata target dan memuat kata pertama), supaya pekerjaan yang ejaannya sedikit beda tetap terpilih.
  try {
    const kataT = normTeks(alternatifAsli[0]).split(' ').filter(w => w.length >= 3);
    if (kataT.length) {
      const inputs2 = scope.locator('input[type="text"], input[type="search"], input:not([type])');
      const n2 = await inputs2.count().catch(() => 0);
      let search2 = null;
      for (let i = 0; i < n2; i++) {
        const x = inputs2.nth(i);
        if (await x.isVisible({ timeout: 100 }).catch(() => false)) { search2 = x; break; }
      }
      if (search2) {
        const kunciCari = [...new Set([kataT.slice(0, 2).join(' '), kataT[0]])];
        for (const kunci of kunciCari) {
          await setInputFramework(search2, kunci);
          await page.waitForTimeout(1300);
          const kand = scope.locator('div, span, li, button, [role="option"]');
          const nk = await kand.count().catch(() => 0);
          let terbaik = null;
          const terlihat = [];
          for (let i = 0; i < nk && i < 400; i++) {
            const el = kand.nth(i);
            if (!(await el.isVisible({ timeout: 60 }).catch(() => false))) continue;
            const txt = normTeks(await el.innerText().catch(() => ''));
            if (!txt || txt.length > 60 || /pilih pekerjaan/.test(txt)) continue;
            if (!terlihat.includes(txt)) terlihat.push(txt);
            const kataC = txt.split(' ').filter(Boolean);
            const cocok = kataT.filter(w => kataC.includes(w)).length;
            if (cocok >= Math.max(1, Math.ceil(kataT.length / 2)) && kataC.includes(kataT[0])) {
              if (!terbaik || cocok > terbaik.cocok || (cocok === terbaik.cocok && txt.length < terbaik.txt.length)) terbaik = { el, txt, cocok };
            }
          }
          if (terlihat.length) console.log(`  Opsi Pekerjaan untuk pencarian "${kunci}": ${terlihat.slice(0, 25).join(' | ')}`);
          if (terbaik) {
            await terbaik.el.click({ force: true }).catch(() => {});
            await page.waitForTimeout(300);
            console.log(`✓ Pekerjaan dipilih (cadangan kata kunci "${kunci}"): ${terbaik.txt}`);
            return true;
          }
        }
      }
    }
  } catch (_) {}


  console.log(`❌ Tidak ada opsi Pekerjaan yang cocok dari: ${alternatif.join(', ')}`);
  const semuaOpsiTerlihat = [];
  try {
    const semua = scope.locator('div, span, li, button, [role="option"]');
    const n = await semua.count().catch(() => 0);
    for (let i = 0; i < n && semuaOpsiTerlihat.length < 40; i++) {
      const el = semua.nth(i);
      if (!(await el.isVisible({ timeout: 60 }).catch(() => false))) continue;
      const txt = (await el.innerText().catch(() => '')).trim();
      if (txt && txt.length <= 60 && !semuaOpsiTerlihat.includes(txt)) semuaOpsiTerlihat.push(txt);
    }
  } catch (_) {}
  if (semuaOpsiTerlihat.length) console.log(`  Opsi yang terlihat di modal: ${semuaOpsiTerlihat.join(' | ')}`);
  await simpanDebugDropdownPencarian(page, 'pekerjaan-opsi-tidak-ada', alternatif.join('|'));
  return false;
}

async function bukaAlamatDomisili(page) {
  // v0.2.2: fieldContainerDariLabel(/Alamat Domisili/i) TANPA anchor
  // cocok dengan DUA heading sekaligus: "Alamat Domisili" (pemilih
  // provinsi/kab/kec/desa) DAN "Detail Alamat Domisili" (textarea teks
  // bebas) — keduanya mengandung substring yang sama. Karena
  // fieldContainerDariLabel pakai .last() dan "Detail Alamat Domisili"
  // biasanya dirender SETELAH "Alamat Domisili" di form, .last() salah
  // kena container Detail Alamat Domisili, sehingga trigger "Pilih
  // Provinsi" tidak pernah ditemukan di situ. Perbaikan: anchor regex
  // ke AWAL teks (^) supaya tidak match "Detail Alamat Domisili".
  const container = await fieldContainerDariLabel(page, /^\s*Alamat Domisili/i);
  if (!container) return false;
  const targets = [
    container.locator('[role="button"]').last(),
    container.locator('.cursor-pointer').last(),
    container.locator('div').last(),
    container
  ];
  for (const t of targets) {
    if ((await t.count().catch(() => 0)) < 1) continue;
    if (!(await t.isVisible({ timeout: 100 }).catch(() => false))) continue;
    await t.click({ force: true }).catch(() => {});
    await page.waitForTimeout(300);
    if (await page.getByText(/Pilih Provinsi|Provinsi/i).last().isVisible({ timeout: 600 }).catch(() => false)) return true;
  }
  await simpanDebugDropdownPencarian(page, 'alamat-domisili-tidak-terbuka', 'alamat');
  return false;
}

async function isiDetailAlamat(page, detail) {
  if (!detail) return false;

  const container = await fieldContainerDariLabel(page, /Detail Alamat Domisili|Detail Alamat/i);
  const candidates = [
    page.getByPlaceholder(/Detail alamat|Masukkan.*alamat/i).last(),
    container ? container.locator('textarea').first() : page.locator('textarea').last(),
    container ? container.locator('input[type="text"], input:not([type])').last() : page.locator('input[placeholder*="alamat" i]').last()
  ];

  for (const input of candidates) {
    if (!input) continue;
    if ((await input.count().catch(() => 0)) < 1) continue;
    if (!(await input.isVisible({ timeout: 180 }).catch(() => false))) continue;
    if (await setInputFramework(input, detail)) return true;
  }
  return false;
}

async function isiDataPendukung(page, patient) {
  const marriage = normalizeMarriage(patient.statusPernikahan || patient.rawRow && patient.rawRow['Status Pernikahan']);
  const disability = normalizeDisability(patient.disabilitas || patient.rawRow && patient.rawRow['Penyandang Disabilitas']);
  const pekerjaan = String(patient.pekerjaan || patient.rawRow && patient.rawRow['Pekerjaan'] || '').trim();

  if (!marriage) return { ok: false, code: 'STATUS_PERNIKAHAN_KOSONG' };
  if (!(await pilihDropdownLabel(page, /Status Pernikahan/i, marriage))) {
    // v0.2.27: bukti nyata (run 46 pasien) — kegagalan ini SEBELUMNYA tidak
    // menyimpan dump sama sekali (pilihDropdownLabel tidak punya
    // simpanDebugDropdownPencarian di jalur manapun), jadi tidak bisa
    // didiagnosis dari kejadian sebelumnya. Tambahkan sekarang supaya
    // kejadian berikutnya punya bukti.
    console.log(`❌ Status Pernikahan gagal dipilih (target: "${marriage}").`);
    await simpanDebugDropdownPencarian(page, `status-pernikahan-gagal-${marriage}`, 'identitas');
    return { ok: false, code: 'STATUS_PERNIKAHAN_GAGAL' };
  }
  console.log(`✓ Status Pernikahan: ${marriage}`);

  if (!(await pilihDropdownLabel(page, /Penyandang.*Disabilitas|Disabilitas/i, disability))) return { ok: false, code: 'DISABILITAS_GAGAL' };
  console.log(`✓ Disabilitas: ${disability}`);

  if (!pekerjaan) return { ok: false, code: 'PEKERJAAN_KOSONG' };
  if (!(await pilihPekerjaan(page, pekerjaan, patient))) return { ok: false, code: 'PEKERJAAN_GAGAL' };

  const alamat = ambilKomponenAlamat(patient);
  if (!(await bukaAlamatDomisili(page))) return { ok: false, code: 'ALAMAT_DOMISILI_TIDAK_TERBUKA', alamat };
  const hasilAlamat = await pilihAlamatHierarkis(page, alamat);
  if (!hasilAlamat.ok) return { ...hasilAlamat, alamat };

  const detail = buatDetailAlamat(alamat);
  if (!detail) return { ok: false, code: 'DETAIL_ALAMAT_KOSONG', alamat };
  if (!(await isiDetailAlamat(page, detail))) return { ok: false, code: 'DETAIL_ALAMAT_GAGAL', detail, alamat };
  console.log(`✓ Detail Alamat: ${detail}`);

  // v0.2.50: bukti nyata (run bot gabungan — pasien IBAM EZAZ RAMADHAN,
  // jalur TIDAK_DITEMUKAN+Wali) — layar "Isi data pendukung" untuk pasien
  // ini TERNYATA hanya punya tombol "Kembali"/"Daftarkan" langsung, TANPA
  // tombol "Selanjutnya" di antaranya (beda dari pola yang biasa terlihat
  // di pasien lain, di mana klikSelanjutnya() di sini berhasil diam-diam
  // lalu berlanjut ke layar "List Data Individu"). Situs tampaknya bisa
  // menyajikan salah satu dari dua varian tergantung kasus. Perbaikan:
  // coba klikSelanjutnya() dulu (varian umum); kalau gagal, coba klik
  // tombol "Daftarkan" langsung sebagai varian kedua sebelum menyerah.
  // v0.2.57: bukti nyata (PENGLIHATAN LANGSUNG pengguna — jeda ±5 detik
  // tepat di layar ini) — layar "Isi Data Pendukung" SERING SEKALI tidak
  // punya tombol "Selanjutnya" sama sekali (langsung "Daftarkan", lihat
  // catatan v0.2.50/51 di atas). klikSelanjutnya() dirancang untuk layar
  // IDENTITAS yang tombolnya memang kadang butuh beberapa detik untuk
  // aktif — di sana retry 4x (jeda 500-1500ms tiap percobaan, total ±3
  // detik) itu perlu & aman. Tapi kalau dipanggil di SINI padahal tombol
  // "Selanjutnya"-nya memang tidak pernah ada sama sekali, 4x percobaan
  // itu cuma buang waktu menunggu sesuatu yang pasti tidak akan pernah
  // muncul. Perbaikan: cek keberadaan tombol "Selanjutnya" SEKALI saja
  // (murah, cuma count(), tanpa retry) — kalau memang tidak ada babar
  // blas, langsung lompat ke percobaan tombol "Daftarkan" di bawah tanpa
  // memanggil klikSelanjutnya() sama sekali. Kalau ADA (walau belum
  // aktif), tetap panggil klikSelanjutnya() seperti biasa — perilaku
  // tidak berubah untuk kasus itu.
  const adaTombolSelanjutnya = await page.getByText(/^\s*Selanjutnya\s*$/i).count().catch(() => 0);
  let lanjutOk = adaTombolSelanjutnya > 0 ? await klikSelanjutnya(page) : false;
  let langsungDaftar = false;
  if (!lanjutOk) {
    const tombolDaftarkan = await locatorVisible([
      page.getByRole('button', { name: /^Daftarkan$/i }),
      page.getByText(/^Daftarkan$/i).last()
    ], 900);
    if (tombolDaftarkan) {
      console.log('  ℹ Tombol "Selanjutnya" tidak ada di layar Isi Data Pendukung — memakai tombol "Daftarkan" langsung.');
      await tombolDaftarkan.click({ force: true }).catch(() => {});
      await page.waitForTimeout(700);
      lanjutOk = true;
      langsungDaftar = true;
    }
  }
  if (!lanjutOk) return { ok: false, code: 'SELANJUTNYA_DATA_PENDUKUNG_GAGAL' };
  return { ok: true, detailAlamat: detail, alamat, langsungDaftar };
}

function dateTokens(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return [];
  const d = date.getDate();
  const m = date.getMonth() + 1;
  const y = date.getFullYear();
  return [
    `${d}/${m}/${y}`, `${String(d).padStart(2,'0')}/${String(m).padStart(2,'0')}/${y}`,
    `${d}-${m}-${y}`, `${String(d).padStart(2,'0')}-${String(m).padStart(2,'0')}-${y}`,
    String(y)
  ].map(normTeks);
}

async function pilihDataIndividu(page, patient) {
  const title = page.getByText(/List Data Individu/i).last();
  if (!(await title.isVisible({ timeout: 3000 }).catch(() => false))) {
    return { ok: false, code: 'LIST_DATA_INDIVIDU_TIDAK_MUNCUL' };
  }

  const nik = hanyaAngka(patient.nik);
  const name = normTeks(patient.namaLengkap);
  const gender = normTeks(normalizeGender(patient.jenisKelamin));
  const dates = dateTokens(patient.tanggalLahir);

  // v0.2.5: bukti nyata (kasus Titin fatimah) — 0 baris ketemu sama sekali
  // (bukan "nama beda"), padahal seluruh field sebelumnya (alamat) sukses
  // terisi. Kemungkinan besar tabel belum selesai refresh saat baris ini
  // dicek pertama kali. Ulangi pemindaian tabel beberapa kali dengan jeda
  // singkat sebelum benar-benar menyerah.
  for (let percobaan = 1; percobaan <= 3; percobaan++) {
    const rows = page.locator('tbody tr');
    const count = await rows.count().catch(() => 0);

    for (let i = 0; i < count; i++) {
      const row = rows.nth(i);
      if (!(await row.isVisible({ timeout: 100 }).catch(() => false))) continue;
      const text = norm(await row.innerText().catch(() => ''));
      if (!hanyaAngka(text).includes(nik)) continue;

      const normalized = normTeks(text);
      // v0.2.12: bukti nyata — kalau pasien ini lewat "Gunakan Data"
      // (patient.__dataDukcapilDipakai), Nama Lengkap yang tampil di
      // baris ini adalah versi RESMI Dukcapil, bukan versi PUSAKA yang
      // dipakai untuk `name` di atas — keduanya bisa beda format/ejaan
      // walau org yang sama. NIK sendiri sudah cukup sebagai penentu
      // (unik per orang, dan di Indonesia NIK sudah mengandung tanggal
      // lahir & jenis kelamin), jadi longgarkan kecocokan nama untuk
      // kasus ini saja — TIDAK untuk isi-manual biasa.
      const gunakanDataDipakai = !!patient.__dataDukcapilDipakai;
      if (name && !gunakanDataDipakai && !normalized.includes(name)) {
        console.log('⚠ NIK cocok tetapi nama pada List Data Individu berbeda; baris tidak dipilih.');
        continue;
      }
      if (gender && !gunakanDataDipakai && !normalized.includes(gender)) {
        console.log('⚠ NIK/nama cocok tetapi jenis kelamin berbeda; baris tidak dipilih.');
        continue;
      }
      // Tanggal boleh berformat lokal berbeda; kalau tahun ada maka minimal tahunnya harus cocok.
      if (!gunakanDataDipakai && patient.tanggalLahir && !normalized.includes(String(patient.tanggalLahir.getFullYear()))) continue;

      const pilih = await locatorVisible([
        row.getByRole('button', { name: /^Pilih$/i }),
        row.getByText(/^Pilih$/i),
        row.locator('button, [role="button"], a').filter({ hasText: /^Pilih$/i })
      ], 800);
      if (!pilih) continue;
      await pilih.click({ force: true });
      await page.waitForTimeout(400);
      console.log('✓ Baris List Data Individu terverifikasi dan dipilih.');
      return { ok: true, rowText: text, dates };
    }

    if (percobaan < 3) await page.waitForTimeout(600 * percobaan);
  }
  console.log('⚠ Tidak ada baris List Data Individu yang cocok (NIK/nama/jenis kelamin/tahun lahir).');
  // v0.2.23: bukti nyata (screenshot) — kalau memang tidak ada Data
  // Individu yang cocok di Dukcapil, SATUSEHAT menampilkan "Data
  // Individu Tidak Ditemukan" dan HANYA tombol "Daftarkan tanpa NIK"
  // yang aktif ("Daftarkan dengan NIK" disabled). Ini BUKAN kegagalan
  // bot — ini keadaan yang memang harus ditangani lewat jalur tanpa
  // NIK. Beri sinyal berbeda supaya pemanggil bisa jatuh ke sana,
  // bukan langsung dilaporkan gagal.
  const tanpaNikTersedia = await page.getByRole('button', { name: /Daftarkan tanpa NIK/i }).isVisible({ timeout: 800 }).catch(() => false)
    || await page.getByText(/Daftarkan tanpa NIK/i).last().isVisible({ timeout: 500 }).catch(() => false);
  if (tanpaNikTersedia) {
    console.log('  ℹ️ Data Individu tidak ditemukan di Dukcapil — tombol "Daftarkan tanpa NIK" tersedia, lanjut lewat jalur itu.');
    return { ok: false, code: 'DATA_INDIVIDU_TIDAK_DITEMUKAN', tanpaNikTersedia: true };
  }
  await simpanDebugDropdownPencarian(page, 'baris-list-data-individu-tidak-cocok', nik);
  return { ok: false, code: 'BARIS_LIST_DATA_INDIVIDU_TIDAK_COCOK' };
}

async function klikDaftarkanTanpaNik(page) {
  const loc = await locatorVisible([
    page.getByRole('button', { name: /Daftarkan tanpa NIK/i }),
    page.getByText(/Daftarkan tanpa NIK/i)
  ], 1200);
  if (!loc) return false;

  for (let i = 0; i < 12; i++) {
    if (await loc.isEnabled().catch(() => true)) break;
    await page.waitForTimeout(250);
  }
  if (!(await loc.isEnabled().catch(() => true))) return false;
  await loc.click({ force: true });
  await page.waitForTimeout(500);
  return true;
}

async function klikDaftarkanDenganNik(page) {
  const loc = await locatorVisible([
    page.getByRole('button', { name: /Daftarkan dengan NIK/i }),
    page.getByText(/Daftarkan dengan NIK/i)
  ], 1200);
  if (!loc) return false;

  for (let i = 0; i < 12; i++) {
    if (await loc.isEnabled().catch(() => true)) break;
    await page.waitForTimeout(250);
  }
  if (!(await loc.isEnabled().catch(() => true))) return false;
  await loc.click({ force: true });
  await page.waitForTimeout(500);
  return true;
}

function ambilNomorTiket(text) {
  const s = String(text || '');
  // v0.2.70: bukti nyata (log run 99 pasien, 2026-09-22/23) — beberapa
  // pasien yang JELAS gagal (popup "Pendaftaran Gagal" — "data pendaftaran
  // gagal disimpan, silakan coba beberapa saat lagi") malah tercatat
  // BERHASIL_DAFTAR dengan "No. Tiket: untuk" — bukan nomor tiket asli
  // sama sekali. Akar masalahnya: regex lama pakai flag /i untuk SELURUH
  // pattern TERMASUK capture group ([A-Z0-9][A-Z0-9-]{2,}), sehingga kata
  // biasa berhuruf KECIL seperti "untuk" (yang kebetulan muncul tepat
  // setelah teks "No. Tiket:" di suatu bagian lain halaman — kemungkinan
  // teks bantuan/FAQ statis, bukan tampilan nomor tiket sungguhan) ikut
  // lolos, karena /i membuat [A-Z0-9] otomatis cocok juga dengan a-z.
  // Nomor tiket ASLI dari SATUSEHAT selalu huruf BESAR (contoh format:
  // "ETV-YLB"). Perbaikan: cari posisi label "No. Tiket" case-insensitive
  // dulu (label di halaman bisa saja variasi kapitalisasi), TAPI kode
  // tiket yang di-capture sesudahnya WAJIB case-SENSITIVE huruf besar —
  // supaya kata biasa berhuruf kecil seperti "untuk" tidak akan pernah
  // lolos jadi "nomor tiket" lagi.
  const label = s.match(/No\.?\s*Tiket\s*:?\s*/i);
  if (!label) return '';
  const sisaTeks = s.slice(label.index + label[0].length);
  const m = sisaTeks.match(/^([A-Z0-9][A-Z0-9-]{2,})/);
  return m ? m[1].trim() : '';
}

// v0.2.59: klik ulang tombol "Daftarkan" langsung di layar "Isi Data
// Pendukung" (varian TANPA tombol "Selanjutnya" — lihat catatan v0.2.50/57
// di isiDataPendukung()). Diekstrak jadi fungsi sendiri supaya bisa dipakai
// ULANG oleh jalur retry popup "Pendaftaran Gagal" di bawah (bukan cuma
// sekali dari dalam isiDataPendukung()).
async function klikTombolDaftarkanLangsung(page) {
  const tombolDaftarkan = await locatorVisible([
    page.getByRole('button', { name: /^Daftarkan$/i }),
    page.getByText(/^Daftarkan$/i).last()
  ], 900);
  if (!tombolDaftarkan) return false;
  await tombolDaftarkan.click({ force: true }).catch(() => {});
  await page.waitForTimeout(700);
  return true;
}

// v0.2.59: instruksi EKSPLISIT dari pengguna (screenshot popup nyata) —
// SATUSEHAT kadang menampilkan popup TERPISAH "Pendaftaran Gagal" ("Data
// pendaftaran gagal disimpan. Silakan coba beberapa saat lagi.") setelah
// tombol Daftarkan/Daftarkan tanpa NIK/Daftarkan dengan NIK diklik — beda
// dari modal "Berhasil Daftar" maupun "Individu sudah terdaftar" di atas.
// Popup ini HANYA punya tombol "Tutup". Deteksi lewat judulnya persis.
async function cekPopupPendaftaranGagal(page) {
  const judul = page.getByText(/^Pendaftaran Gagal$/i).last();
  if (!(await judul.isVisible({ timeout: 1200 }).catch(() => false))) return { muncul: false };

  // v0.2.69: bukti nyata (screenshot pengguna) — popup "Pendaftaran Gagal"
  // ternyata punya BEBERAPA varian pesan berbeda di bawah judulnya, bukan
  // cuma "Data pendaftaran gagal disimpan. Silakan coba beberapa saat
  // lagi." (transient). Ada juga varian "data identitas pasien tidak
  // cocok" — kegagalan VALIDASI DATA PERMANEN, bukan transient. Tangkap
  // teks pesannya di sini supaya pemanggil bisa membedakan keduanya.
  let pesan = '';
  try {
    const scope = await modalAktif(page, /Pendaftaran Gagal/i);
    pesan = normTeks(await scope.innerText().catch(() => ''));
  } catch (_) {}

  console.log(`⚠ Popup "Pendaftaran Gagal" muncul${pesan ? ` — pesan: "${pesan}"` : ' (data pendaftaran gagal disimpan)'}.`);
  await klikClickableDariTeks(page, /^Tutup$/i, { timeout: 1500 }).catch(() => {});
  await page.waitForTimeout(400);
  return { muncul: true, pesan };
}

async function tanganiBerhasilDaftar(page) {
  // v0.2.24: bukti nyata (dump HTML+screenshot, kasus AGHNIA setelah
  // "Daftarkan tanpa NIK") — ada toast loading "Memproses data.." dengan
  // spinner yang muncul TEPAT menutupi transisi dari "List Data Individu"
  // ke modal "Berhasil Daftar". Pemeriksaan judul "Berhasil Daftar" di
  // bawah sempat dijalankan SAAT toast ini masih tampil (modal
  // sebenarnya belum sempat berganti), sehingga terdeteksi tidak ada
  // padahal pendaftaran sebenarnya masih diproses. Pola sama persis
  // dengan "Proses pencarian data.." yang sudah ditangani di
  // konfirmasiHadir() — tunggu toast ini hilang dulu sebelum memeriksa.
  const toastMemproses = page.getByText(/Memproses data/i).first();
  if (await toastMemproses.isVisible({ timeout: 800 }).catch(() => false)) {
    // v0.2.68: bukti nyata (dump screenshot pasien ARKA PRAMUDA RUDIYANA,
    // mode gabungan Sekolah+Dewasa PARALEL, 2026-09-22 18:44) — toast
    // "Memproses data.." TERBUKTI MASIH TAMPIL menutupi form "Daftarkan"
    // bahkan SETELAH bot menyerah menunggu modal Berhasil Daftar (kode
    // MODAL_BERHASIL_DAFTAR_TIDAK_MUNCUL). 8 detik jelas tidak cukup —
    // backend SATUSEHAT bisa jauh lebih lambat dari itu, apalagi saat
    // berjalan BERSAMAAN dengan bot Sekolah dalam mode gabungan (beban
    // paralel pada sesi/koneksi yang sama). Perbaikan: polling lebih lama
    // (total ±30 detik, dicek tiap 5 detik) alih-alih satu kali tunggu
    // 8 detik yang keras — supaya bot tidak menyerah padahal server masih
    // sungguh2 memproses permintaan yang sebenarnya akan berhasil.
    let toastMasihTampil = true;
    for (let percobaanToast = 1; percobaanToast <= 6 && toastMasihTampil; percobaanToast++) {
      await toastMemproses.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
      toastMasihTampil = await toastMemproses.isVisible({ timeout: 300 }).catch(() => false);
    }
    if (toastMasihTampil) {
      console.log('  ⚠ Toast "Memproses data.." masih tampil setelah ±30 detik menunggu — server tampak sangat lambat (kemungkinan beban paralel mode gabungan). Tetap lanjut cek popup/modal.');
    }
    await page.waitForTimeout(300);
  }

  // v0.2.59: cek popup "Pendaftaran Gagal" SEBELUM cek modal-modal lain di
  // bawah — popup ini transient (server gagal simpan sesaat) dan hanya
  // punya tombol "Tutup". Penanganan retry-nya (klik ulang tombol
  // Daftarkan* sebanyak MAKSIMAL 1x) ada di tanganiBerhasilDaftarDenganRetryGagal()
  // di bawah, bukan di sini — fungsi ini hanya melapor & menutup popupnya.
  const cekGagal = await cekPopupPendaftaranGagal(page);
  if (cekGagal.muncul) {
    // v0.2.69: instruksi EKSPLISIT pengguna (screenshot popup nyata, pesan
    // "data identitas pasien tidak cocok") — dikonfirmasi pengguna sendiri
    // TERBUKTI gagal identik saat dicoba ulang secara MANUAL. Ini kegagalan
    // VALIDASI DATA PERMANEN (identitas peserta/wali di PUSAKA tidak cocok
    // dengan catatan SATUSEHAT), BUKAN kegagalan transient seperti "Data
    // pendaftaran gagal disimpan. Silakan coba beberapa saat lagi." di
    // atas. Retry-klik "Daftarkan" tidak akan pernah membantu kasus ini —
    // JANGAN retry sama sekali, langsung tandai data tidak valid & lanjut
    // ke pasien berikutnya (kode terpisah dari PENDAFTARAN_GAGAL_POPUP
    // supaya gampang difilter di laporan CSV sebagai "perlu perbaikan data
    // di PUSAKA", bukan "coba jalankan bot lagi").
    if (/tidak\s*cocok/i.test(cekGagal.pesan)) {
      console.log('❌ Popup "Pendaftaran Gagal" menyebut data identitas TIDAK COCOK — kegagalan data permanen (terbukti gagal juga manual). Tidak retry, pasien ditandai data tidak valid.');
      return { ok: false, code: 'DATA_IDENTITAS_TIDAK_COCOK', permanen: true, keterangan: cekGagal.pesan || 'Data identitas pasien tidak cocok — perlu perbaikan data di PUSAKA, bukan diulang otomatis.' };
    }

    // v0.2.67: bukti nyata (CSV run 2026-09-22 18:20 — baris GAGAL/
    // PENDAFTARAN_GAGAL_POPUP untuk AZIZAH RIZKI NAZARA tetap punya Nomor
    // Tiket terisi) membuktikan popup "Pendaftaran Gagal" kadang muncul
    // PADAHAL datanya sudah sempat tersimpan di server (server lambat/
    // gagal kirim balik konfirmasi ke frontend, tapi pendaftarannya sendiri
    // sudah masuk). Sebelum melapor gagal (yang memicu retry-klik
    // "Daftarkan" di tanganiBerhasilDaftarDenganRetryGagal() — retry itu
    // BERISIKO membuat percobaan pendaftaran GANDA kalau yang pertama
    // sebenarnya sudah berhasil), pindai dulu teks halaman untuk nomor
    // tiket cadangan, sama seperti fallback yang sudah dipakai di bawah
    // untuk kasus modal "Berhasil Daftar" yang telat/tidak terdeteksi.
    const bodyTextGagal = await page.locator('body').innerText().catch(() => '');
    const tiketDaruratGagal = ambilNomorTiket(bodyTextGagal);
    if (tiketDaruratGagal) {
      // v0.2.70: simpan dump HTML+screenshot SETIAP kali cabang ini
      // dipakai (bukan cuma saat gagal total) — cabang ini yang dulu
      // salah menganggap kata "untuk" sebagai nomor tiket (lihat catatan
      // v0.2.70 di ambilNomorTiket()). Kalau suatu saat ambilNomorTiket()
      // masih salah tangkap lagi (varian teks halaman lain yang belum
      // kepikiran), dump ini jadi bukti langsung untuk analisa — tidak
      // perlu nebak-nebak dari log CSV saja lagi.
      await simpanDebugDropdownPencarian(page, 'pendaftaran-gagal-tiket-cadangan-ditemukan', 'daftar');
      console.log(`✓ Popup "Pendaftaran Gagal" sempat muncul, tapi nomor tiket ditemukan di halaman: ${tiketDaruratGagal} — dianggap SUDAH berhasil tersimpan, tidak retry.`);
      return { ok: true, nomorTiket: tiketDaruratGagal };
    }
    return { ok: false, code: 'PENDAFTARAN_GAGAL_POPUP' };
  }

  // v0.2.26: bukti nyata (dump HTML) — SELAIN "Berhasil Daftar", SATUSEHAT
  // juga bisa menampilkan modal TERPISAH "Individu sudah terdaftar" (detail
  // Puskesmas/Tanggal Pemeriksaan/Layanan KOSONG — artinya terdaftar tapi
  // BELUM pernah dikonfirmasi hadir) tepat setelah klik "Daftarkan tanpa
  // NIK"/"Daftarkan dengan NIK". Ini BUKTI bahwa sebagian kasus
  // MODAL_BERHASIL_DAFTAR_TIDAK_MUNCUL sebelumnya sebenarnya adalah
  // FALSE NEGATIVE: pendaftaran SUDAH berhasil di percobaan sebelumnya
  // (mungkin karena toast/transisi lain yang belum tertangani), bot
  // salah lapor gagal, lalu di percobaan ulang baru ketemu modal ini
  // karena memang sudah terdaftar duluan. Modal ini BUKAN kegagalan —
  // tutup dan lanjutkan seperti biasa (tanpa nomor tiket baru; pencarian
  // berikutnya otomatis jatuh ke pencarian by Nama, pola yang sudah
  // terbukti jalan).
  const judulSudahTerdaftar = page.getByText(/Individu sudah terdaftar/i).last();
  if (await judulSudahTerdaftar.isVisible({ timeout: 1500 }).catch(() => false)) {
    console.log('ℹ Individu sudah terdaftar sebelumnya (belum pernah Konfirmasi Hadir) — lanjut ke pencarian & Konfirmasi Hadir.');
    await klikClickableDariTeks(page, /^Tutup$/i, { timeout: 1500 }).catch(() => {});
    await page.waitForTimeout(300);
    return { ok: true, nomorTiket: '', sudahTerdaftarSebelumnya: true };
  }

  // v0.2.3: bukti nyata (screenshot debug dropdown pasien berikutnya)
  // membuktikan modal ini SEBENARNYA muncul (dengan No. Tiket valid),
  // hanya terlambat terdeteksi dari batas waktu lama (5000ms) — dan
  // karena gagal terdeteksi, tombol "Tutup" tidak sempat diklik,
  // sehingga modal ini TERTINGGAL TERBUKA dan memblokir pasien
  // berikutnya. Perbaikan: perpanjang timeout + retry re-check, DAN
  // kalau tetap gagal, tetap coba klik "Tutup" sebelum menyerah supaya
  // tidak meninggalkan modal terbuka untuk pasien berikutnya.
  const title = page.getByText(/Berhasil Daftar/i).last();
  let muncul = await title.isVisible({ timeout: 6000 }).catch(() => false);
  for (let percobaan = 1; percobaan <= 2 && !muncul; percobaan++) {
    await page.waitForTimeout(1000);
    muncul = await title.isVisible({ timeout: 2000 }).catch(() => false);
  }
  if (!muncul) {
    // v0.2.12: bukti nyata berulang (5+ kali di satu run 50 pasien) —
    // komentar v0.2.3 di atas sudah benar bahwa modal ini SUNGGUHAN
    // muncul dengan No. Tiket valid, cuma deteksi judulnya kadang telat/
    // meleset. Sebelum benar2 menyerah, coba cari nomor tiket LANGSUNG
    // di seluruh teks halaman (bukan cuma dalam scope modal "Berhasil
    // Daftar") — kalau ketemu, berarti pendaftaran SUNGGUHAN sudah
    // berhasil dan tiket itu tidak boleh dibuang begitu saja.
    const bodyText = await page.locator('body').innerText().catch(() => '');
    const tiketDarurat = ambilNomorTiket(bodyText);
    if (tiketDarurat) {
      console.log(`✓ Berhasil Daftar — No. Tiket: ${tiketDarurat} (judul modal telat terdeteksi, ditemukan lewat pemindaian cadangan).`);
      await klikClickableDariTeks(page, /^Tutup$/i, { timeout: 1500 }).catch(() => {});
      return { ok: true, nomorTiket: tiketDarurat };
    }

    await simpanDebugDropdownPencarian(page, 'modal-berhasil-daftar-tidak-muncul', 'daftar');
    // Jaga-jaga: kalau modal SEBENARNYA ada tapi selektor title di atas
    // meleset, coba tutup lewat tombol "Tutup" langsung sebelum
    // menyerah — supaya tidak tertinggal terbuka untuk pasien berikutnya.
    await klikClickableDariTeks(page, /^Tutup$/i, { timeout: 1500 }).catch(() => {});
    return { ok: false, code: 'MODAL_BERHASIL_DAFTAR_TIDAK_MUNCUL' };
  }
  const scope = await modalAktif(page, /Berhasil Daftar/i);
  const text = await scope.innerText().catch(() => '');
  const nomorTiket = ambilNomorTiket(text) || ambilNomorTiket(await page.locator('body').innerText().catch(() => ''));
  console.log(`✓ Berhasil Daftar${nomorTiket ? ` — No. Tiket: ${nomorTiket}` : ''}.`);

  // Jangan pernah klik "Bantu Isi Skrining Mandiri" pada bot pendaftaran.
  if (!(await klikClickableDariTeks(page, /^Tutup$/i, { scope, timeout: 1400 }))) {
    return { ok: false, code: 'TUTUP_BERHASIL_DAFTAR_GAGAL', nomorTiket };
  }
  await page.waitForTimeout(600);
  return { ok: true, nomorTiket };
}

// v0.2.59: instruksi EKSPLISIT dari pengguna — kalau popup "Pendaftaran
// Gagal" muncul setelah tombol Daftarkan/Daftarkan tanpa NIK/Daftarkan
// dengan NIK diklik: popup itu sudah ditutup ("Tutup") di dalam
// tanganiBerhasilDaftar()/cekPopupPendaftaranGagal() di atas — di sini kita
// klik ULANG tombol yang sama PERSIS (lewat klikTombolFn) lalu cek hasilnya
// lagi. Pengulangan ini dibatasi MAKSIMAL 1 KALI: kalau popup "Pendaftaran
// Gagal" muncul LAGI setelah percobaan ulang itu, JANGAN diulang lagi —
// anggap pasien ini gagal & biarkan alur normal lanjut ke pasien berikutnya
// (supaya bot tidak stuck loop mengulang satu pasien terus-menerus).
async function tanganiBerhasilDaftarDenganRetryGagal(page, klikTombolFn, labelTombol) {
  let hasil = await tanganiBerhasilDaftar(page);
  if (hasil.ok || hasil.code !== 'PENDAFTARAN_GAGAL_POPUP') return hasil;

  console.log(`↻ Mencoba ulang klik "${labelTombol}" setelah popup "Pendaftaran Gagal" (percobaan ke-2, terakhir)...`);
  // v0.2.67: popup "Pendaftaran Gagal" sendiri menyarankan "coba beberapa
  // saat lagi" — jeda 500ms sebelumnya terlalu singkat untuk server yang
  // sedang lambat/overload pulih, dan retry secepat itu berisiko menembak
  // permintaan kedua tepat saat permintaan pertama masih diproses server
  // (berpotensi jadi percobaan pendaftaran ganda). Perpanjang jeda supaya
  // retry lebih mirip jeda alami manusia mengklik ulang.
  await page.waitForTimeout(3000);
  const klikUlangOk = await klikTombolFn();
  if (!klikUlangOk) {
    console.log(`❌ Percobaan ulang klik "${labelTombol}" gagal (tombol tidak ditemukan/tidak aktif) — lewati pasien ini.`);
    return hasil;
  }

  hasil = await tanganiBerhasilDaftar(page);
  if (!hasil.ok && hasil.code === 'PENDAFTARAN_GAGAL_POPUP') {
    console.log('❌ Popup "Pendaftaran Gagal" muncul lagi setelah 1x percobaan ulang — lewati pasien ini, lanjut ke pasien berikutnya.');
    // v0.2.71: instruksi EKSPLISIT pengguna (2026-09-24, kasus nyata HAZEERA
    // AUREA RIZKIANA — gagal identik 2x di NIK berbeda untuk orang yang sama)
    // — popup "Pendaftaran Gagal" ("data pendaftaran gagal disimpan") yang
    // muncul LAGI setelah 1x percobaan ulang dalam run yang sama dianggap
    // PERMANEN, sama seperti DATA_IDENTITAS_TIDAK_COCOK di atas, BUKAN
    // transient lagi. Ditandai permanen=true di sini (dalam SATU run, sudah
    // 2x gagal identik) supaya statusAkhir di prosesPendaftaranBaru() jadi
    // DATA_TIDAK_VALID, bukan GAGAL — sehingga tidak diulang otomatis lagi
    // di run berikutnya, dan angka "Total Gagal" di dashboard PUSAKA benar2
    // mencerminkan pasien yang masih perlu ditindaklanjuti (bukan menumpuk
    // kegagalan yang sama berulang-ulang tanpa akhir).
    hasil = { ...hasil, permanen: true };
  }
  return hasil;
}

async function cariRowNikDiTabel(page, nik) {
  const target = hanyaAngka(nik);
  const rows = page.locator('tbody tr');
  const count = await rows.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);
    if (!(await row.isVisible({ timeout: 80 }).catch(() => false))) continue;
    const text = await row.innerText().catch(() => '');
    if (hanyaAngka(text).includes(target)) return row;
  }
  return null;
}

async function konfirmasiHadir(page, patient, existingRow = null) {
  let row = existingRow || await cariRowNikDiTabel(page, patient.nik);
  if (!row) {
    // v0.2.15: bukti nyata (run gabungan Sekolah+Dewasa, konsisten 100%) —
    // TEPAT setelah "Berhasil Daftar", ketiga mode pencarian (Nomor
    // Tiket/NIK/Nama) SELALU gagal menemukan peserta yang BARU SAJA
    // didaftarkan — padahal beberapa detik kemudian (waktu yang terpakai
    // untuk membuka halaman Pelayanan di verifikasi cadangan) peserta
    // yang SAMA PERSIS sudah ketemu & valid di sana. Ini pola keterlambatan
    // indexing di sisi server (data baru belum langsung bisa dicari),
    // BUKAN soal logika pencocokan kita (yang sudah benar). Sebelumnya
    // fungsi ini cuma 1x percobaan lalu langsung menyerah. Sekarang: coba
    // ulang beberapa kali dengan jeda sebelum benar2 menyerah.
    let found = { status: 'TIDAK_DITEMUKAN', row: null };
    for (let percobaan = 1; percobaan <= 4 && !found.row && found.status !== 'SUDAH_HADIR'; percobaan++) {
      if (percobaan > 1) {
        console.log(`  ⏳ Peserta belum ketemu di pencarian (percobaan ${percobaan - 1}) — kemungkinan server masih memproses data baru, tunggu sebentar & coba lagi...`);
        await page.waitForTimeout(1500 * percobaan);
      }
      found = await cariPesertaTerdaftar(page, patient);
    }
    if (found.status === 'SUDAH_HADIR') return { ok: true, status: 'SUDAH_HADIR' };
    row = found.row;
  }
  if (!row) {
    console.log('❌ Konfirmasi Hadir: baris peserta tidak ditemukan di tabel.');
    await simpanDebugDropdownPencarian(page, 'konfirmasi-hadir-row-tidak-ditemukan', hanyaAngka(patient.nik));
    return { ok: false, code: 'ROW_KONFIRMASI_HADIR_TIDAK_DITEMUKAN' };
  }

  const rowText = normTeks(await row.innerText().catch(() => ''));
  if (/sudah hadir/.test(rowText)) return { ok: true, status: 'SUDAH_HADIR' };

  const btn = await locatorVisible([
    row.getByRole('button', { name: /Konfirmasi Hadir/i }),
    row.getByText(/Konfirmasi Hadir/i),
    row.locator('button, [role="button"], a').filter({ hasText: /Konfirmasi Hadir/i })
  ], 1000);
  if (!btn) {
    console.log('❌ Konfirmasi Hadir: tombol "Konfirmasi Hadir" tidak ditemukan pada baris peserta.');
    await simpanDebugDropdownPencarian(page, 'konfirmasi-hadir-tombol-tidak-ditemukan', hanyaAngka(patient.nik));
    return { ok: false, code: 'TOMBOL_KONFIRMASI_HADIR_TIDAK_DITEMUKAN' };
  }
  await btn.click({ force: true });

  // v0.2.8: bukti nyata (screenshot) — klik "Konfirmasi Hadir" memicu
  // toast async "Proses pencarian data.." SEBELUM modal konfirmasi benar2
  // terbuka. Sebelumnya cuma tunggu 400ms tetap, sering menangkap modal
  // saat toast itu masih tampil sehingga tombol "Hadir" di dalam modal
  // belum ter-render. Sekarang tunggu toast itu hilang dulu (kalau ada).
  const toastProses = page.getByText(/Proses pencarian data/i).first();
  if (await toastProses.isVisible({ timeout: 800 }).catch(() => false)) {
    await toastProses.waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {});
  }
  await page.waitForTimeout(500);

  const scope = await modalAktif(page, /Konfirmasi Hadir|Konfirmasi Kehadiran|Kehadiran/i);
  const checkboxes = scope.locator('input[type="checkbox"]');
  const count = await checkboxes.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const c = checkboxes.nth(i);
    if (!(await c.isVisible({ timeout: 100 }).catch(() => false))) continue;
    const checked = await c.isChecked().catch(() => false);
    if (!checked) {
      await c.check({ force: true }).catch(async () => { await c.click({ force: true }).catch(() => {}); });
      await page.waitForTimeout(200);
    }
  }

  const hadirBtn = await locatorVisible([
    scope.getByRole('button', { name: /^Hadir$/i }),
    scope.getByText(/^Hadir$/i),
    scope.getByRole('button', { name: /^Konfirmasi$/i })
  ], 1200);
  if (!hadirBtn) {
    console.log('❌ Konfirmasi Hadir: tombol "Hadir"/"Konfirmasi" pada modal tidak ditemukan.');
    await simpanDebugDropdownPencarian(page, 'konfirmasi-hadir-tombol-hadir-tidak-ditemukan', hanyaAngka(patient.nik));
    return { ok: false, code: 'TOMBOL_HADIR_TIDAK_DITEMUKAN' };
  }

  for (let i = 0; i < 8; i++) {
    if (await hadirBtn.isEnabled().catch(() => true)) break;
    await page.waitForTimeout(250);
  }
  if (!(await hadirBtn.isEnabled().catch(() => true))) {
    console.log('❌ Konfirmasi Hadir: tombol "Hadir" tidak kunjung aktif (mungkin ada checkbox wajib yang belum tercentang).');
    await simpanDebugDropdownPencarian(page, 'konfirmasi-hadir-tombol-belum-aktif', hanyaAngka(patient.nik));
    return { ok: false, code: 'TOMBOL_HADIR_BELUM_AKTIF' };
  }
  await hadirBtn.click({ force: true });
  await page.waitForTimeout(600);

  // Tutup modal sukses bila ada.
  const tutup = scope.getByRole('button', { name: /^Tutup$/i }).last();
  if (await tutup.isVisible({ timeout: 700 }).catch(() => false)) {
    await tutup.click({ force: true }).catch(() => {});
    await page.waitForTimeout(350);
  } else {
    const globalTutup = page.getByRole('button', { name: /^Tutup$/i }).last();
    if (await globalTutup.isVisible({ timeout: 500 }).catch(() => false)) {
      await globalTutup.click({ force: true }).catch(() => {});
      await page.waitForTimeout(350);
    }
  }

  // v0.2.8: bukti nyata (screenshot) — SETELAH modal ditutup, tabel bisa
  // kembali ke daftar DEFAULT/tidak terfilter (mis. "Abdul Wahab, Abror
  // Rilhaki, Ade Suryana" urut abjad) walau kotak pencarian masih
  // menampilkan nama yang benar. cariRowNikDiTabel() lama cuma men-scan
  // baris yang SEDANG tampil tanpa memicu ulang filter pencarian — jadi
  // hampir selalu "tidak ketemu" padahal peserta sebenarnya sudah
  // berhasil dikonfirmasi. Perbaikan: re-search PROPER (pilih mode +
  // ketik ulang + Enter) lewat cariPesertaTerdaftar, sama seperti
  // pencarian normal, bukan cuma baca DOM apa adanya.
  const verifikasi = await cariPesertaTerdaftar(page, patient);
  if (verifikasi.status === 'SUDAH_HADIR') {
    console.log('✓ Konfirmasi Hadir berhasil — status Sudah Hadir terverifikasi.');
    return { ok: true, status: 'SUDAH_HADIR' };
  }

  // Beberapa versi UI menutup modal sebelum tabel selesai refresh; terima
  // indikator sukses eksplisit, tetapi jangan menebak kalau tidak ada.
  const body = await page.locator('body').innerText().catch(() => '');
  if (/berhasil.*hadir|konfirmasi hadir berhasil/i.test(body)) {
    return { ok: true, status: 'SUDAH_HADIR' };
  }
  console.log('❌ Konfirmasi Hadir: sudah klik "Hadir" tetapi status "Sudah Hadir" tidak terverifikasi ulang di tabel.');
  await simpanDebugDropdownPencarian(page, 'konfirmasi-hadir-verifikasi-gagal', hanyaAngka(patient.nik));
  return { ok: false, code: 'VERIFIKASI_SUDAH_HADIR_GAGAL' };
}

async function prosesPendaftaranBaru(page, patient) {
  if (!(await klikDaftarBaru(page))) return { status: 'GAGAL', tahap: 'DAFTAR_BARU', code: 'DAFTAR_BARU_GAGAL' };

  const hasilCek = await isiNikFormDanCek(page, patient);
  if (hasilCek.status === 'ERROR') return { status: 'GAGAL', tahap: 'CEK_NIK', code: hasilCek.code, keterangan: hasilCek.keterangan };

  const identitas = await lengkapiIdentitasForm(page, patient, hasilCek);
  if (!identitas.ok) return { status: 'GAGAL', tahap: 'IDENTITAS', code: identitas.code, keterangan: identitas.keterangan };

  // v0.2.71: LANSIA (lihat blok penjelasan di atas pastikanDaftarTanpaWali).
  const lansia = adalahLansia(patient);
  if (lansia) console.log(`  ℹ [LANSIA] Peserta berusia ${patient.usia != null ? patient.usia + ' tahun' : '>= batas lansia'} — memakai logika pendaftaran Lansia.`);

  // v0.2.48: bukti nyata (UJI MANUAL LANGSUNG oleh pengguna) — tombol
  // Selanjutnya TIDAK menyala meski SEMUA field (Peserta + Data Wali +
  // checkbox "Nomor sama dengan peserta") sudah benar dan lengkap; ia baru
  // menyala TEPAT SETELAH Tanggal Pemeriksaan diklik/dipilih — sebagai
  // LANGKAH TERAKHIR, bukan langkah pertama. Klik Tanggal Pemeriksaan
  // kemungkinan besar yang memicu evaluasi ulang validitas form secara
  // keseluruhan (bukan sekadar mengisi satu field). Kode SEBELUMNYA
  // memilih Tanggal Pemeriksaan di sini — PALING AWAL, sebelum identitas
  // manual & Data Wali diisi sama sekali — kebalikan persis dari urutan
  // yang terbukti berhasil secara manual. Ini kemungkinan besar akar
  // masalah SELANJUTNYA_IDENTITAS_GAGAL yang sesungguhnya sejak awal,
  // bukan field Jenis Kelamin/Tanggal Lahir Wali manapun yang sudah
  // ditambal sebelumnya (yang tetap benar & tidak dibatalkan). Perbaikan:
  // panggilan pilihTanggalPemeriksaanTepat() DIPINDAH ke akhir — setelah
  // semua identitas & Data Wali (termasuk pengisian ulang defensif)
  // selesai, tepat sebelum klikSelanjutnya().

  // v0.2.7: bukti nyata (dump HTML berulang, pasien BERBEDA-BEDA tiap
  // run) — field Jenis Kelamin & No. WhatsApp bisa TERESET KOSONG lagi
  // tepat sebelum "Selanjutnya" diklik, PADAHAL sudah berhasil diisi
  // sebelumnya di lengkapiIdentitasForm() — sementara Nama & Tanggal
  // Lahir tetap utuh. Kemungkinan besar ada validasi async di
  // belakang layar (pola sama seperti popup "Data Peserta ditemukan"/
  // "Individu sudah menerima layanan" yang juga muncul tanpa terikat
  // waktu tetap) yang me-reset field ini tanpa menampilkan popup sama
  // sekali. Perbaikan defensif: isi ulang & verifikasi KEDUA field ini
  // TEPAT SEBELUM klik Selanjutnya — jangan cuma percaya isian dari
  // langkah sebelumnya.
  if (hasilCek.status === 'TIDAK_DITEMUKAN') {
    if (!(await pilihJenisKelamin(page, patient.jenisKelamin))) {
      await simpanDebugDropdownPencarian(page, 'jenis-kelamin-reset-sebelum-selanjutnya', 'identitas');
      return { status: 'GAGAL', tahap: 'IDENTITAS', code: 'JENIS_KELAMIN_GAGAL' };
    }
    if (!(await isiWhatsapp(page, patient))) {
      await simpanDebugDropdownPencarian(page, 'whatsapp-reset-sebelum-selanjutnya', 'identitas');
      return { status: 'GAGAL', tahap: 'IDENTITAS', code: 'WHATSAPP_GAGAL' };
    }
    const wali = await pastikanDaftarTanpaWali(page, patient);
    if (!wali.ok) {
      // v0.2.71: Lansia yang form-nya mewajibkan Data Wali tetapi PUSAKA tidak
      // punya data wali -> kategori Tidak Valid (tidak diantrikan lagi).
      if (lansia && wali.code === 'DATA_WALI_TIDAK_TERSEDIA_DI_PUSAKA') {
        return {
          status: 'DATA_TIDAK_VALID',
          tahap: 'IDENTITAS',
          code: 'LANSIA_NIK_TIDAK_VALID_TANPA_WALI',
          keterangan: 'Lansia: NIK tidak valid dan data wali tidak ada di PUSAKA — dimasukkan ke kategori Tidak Valid.'
        };
      }
      return {
        status: 'GAGAL',
        tahap: 'IDENTITAS',
        code: wali.code || 'DATA_WALI_WAJIB_TIDAK_TERSEDIA',
        keterangan: wali.keterangan || 'Peserta balita/tanpa NIK memerlukan Data Wali (NIK+Nama) yang belum tersedia di data PUSAKA.'
      };
    }

    // v0.2.20: dulu (v0.2.19) di sini masih pakai pilihJenisKelamin() yang
    // sama dengan jalur lain — ternyata scoped .last() dan salah kena
    // kontainer WALI begitu seksi Wali sudah lengkap dirender (lihat
    // catatan panjang di pilihJenisKelaminPesertaSetelahWali di atas).
    // Ganti ke varian yang selalu memakai kontainer "Jenis Kelamin"
    // PERTAMA di halaman (posisi Peserta, bukan urutan render).
    if (!(await pilihJenisKelaminPesertaSetelahWali(page, patient.jenisKelamin))) {
      await simpanDebugDropdownPencarian(page, 'jenis-kelamin-reset-setelah-data-wali', 'identitas');
      return { status: 'GAGAL', tahap: 'IDENTITAS', code: 'JENIS_KELAMIN_GAGAL' };
    }
    if (!(await isiWhatsapp(page, patient))) {
      await simpanDebugDropdownPencarian(page, 'whatsapp-reset-setelah-data-wali', 'identitas');
      return { status: 'GAGAL', tahap: 'IDENTITAS', code: 'WHATSAPP_GAGAL' };
    }
  }

  // v0.2.71: Lansia dengan NIK valid yang sudah tercatat di SatuSehat
  // ("Gunakan Data"): centang "Daftarkan tanpa data wali". (Untuk NIK valid yang
  // belum tercatat, pastikanDaftarTanpaWali() di blok atas sudah menanganinya.)
  if (lansia && hasilCek.status !== 'TIDAK_DITEMUKAN') {
    const labelTanpaWali = page.getByText(/Daftarkan tanpa data wali/i).last();
    if (await labelTanpaWali.isVisible({ timeout: 1500 }).catch(() => false)) {
      const wali = await pastikanDaftarTanpaWali(page, patient);
      if (!wali.ok) {
        return { status: 'GAGAL', tahap: 'IDENTITAS', code: wali.code || 'CHECKBOX_TANPA_WALI_GAGAL', keterangan: wali.keterangan || 'Lansia: checkbox "Daftarkan tanpa data wali" gagal dicentang.' };
      }
      console.log('  ✓ [LANSIA] "Daftarkan tanpa data wali" tercentang (NIK valid, data dari SatuSehat).');
    } else {
      console.log('  ℹ [LANSIA] Checkbox "Daftarkan tanpa data wali" tidak tampil — lanjut tanpa mencentang.');
    }
  }

  // v0.2.48: dipindah ke sini (lihat catatan panjang di atas) — Tanggal
  // Pemeriksaan sekarang dipilih PALING AKHIR, setelah semua identitas &
  // Data Wali (termasuk pengisian ulang defensif JK/WhatsApp) selesai,
  // persis urutan yang terbukti berhasil lewat uji manual langsung.
  const tanggal = await pilihTanggalPemeriksaanTepat(page, patient.tanggalPemeriksaan);
  if (!tanggal.ok) return { status: 'GAGAL', tahap: 'TANGGAL_PEMERIKSAAN', code: tanggal.code, keterangan: tanggal.code === 'KUOTA_TANGGAL_TARGET_HABIS' ? `Kuota ${teksTanggal(patient.tanggalPemeriksaan)} habis, dan tidak ada tanggal lain dengan kuota tersedia dalam 3 bulan ke depan.` : '' };

  if (!(await klikSelanjutnya(page, patient))) {
    await simpanDebugDropdownPencarian(page, 'selanjutnya-identitas-gagal', 'identitas');
    return { status: 'GAGAL', tahap: 'IDENTITAS', code: 'SELANJUTNYA_IDENTITAS_GAGAL' };
  }

  let validasi = await deteksiHasilIdentitas(page);
  if (validasi.status === 'WALI_TIDAK_COCOK') {
    console.log('❌ Data Wali tidak cocok dengan registri SATUSEHAT — ditandai DATA_TIDAK_VALID (perbaiki data wali di Excel), tidak diulang.');
    await klikPeriksaKembali(page).catch(() => {});
    return { status: 'DATA_TIDAK_VALID', tahap: 'VALIDASI_PESERTA', code: 'WALI_TIDAK_COCOK', keterangan: validasi.keterangan };
  }
  // v0.2.51: bukti nyata (PENGLIHATAN LANGSUNG oleh pengguna, run 20
  // pasien) — modal "Data peserta tidak valid" (TANPA kata "atau wali")
  // TERNYATA secara visual butuh pemulihan yang SAMA PERSIS seperti modal
  // "Data peserta ATAU WALI tidak valid": klik "Periksa Kembali" lalu
  // centang "Tidak punya NIK". Kode SEBELUMNYA hanya mencoba pemulihan
  // ini untuk status PESERTA_WALI_TIDAK_VALID — begitu modalnya "Data
  // peserta tidak valid" saja (tanpa "atau wali"), langsung dilaporkan
  // GAGAL tanpa pernah mencoba "Periksa Kembali" sama sekali. Di run 20
  // pasien ini, DATA_TIDAK_VALID jadi kode gagal TERBANYAK (7/20) —
  // sebagian besar kemungkinan sebenarnya bisa pulih lewat jalur yang
  // sama kalau dicoba. Perbaikan: gabungkan kedua status ke jalur
  // pemulihan yang sama.
  //
  // v0.2.54: bukti nyata (koreksi tajam dari pengguna) — status BARU
  // 'ERROR'/'PERMINTAAN_TIDAK_DAPAT_DIPENUHI' (popup generik "Terjadi
  // kesalahan...permintaan anda tidak dapat kami penuhi", ditambahkan
  // v0.2.52) TERLEWAT dari kondisi ini — celah yang sama PERSIS yang
  // baru saja ditambal untuk DATA_TIDAK_VALID di v0.2.51, tapi untuk
  // status yang lebih baru. Popup generik ini kemungkinan besar JUGA
  // soal NIK Peserta yang tidak bisa diverifikasi (bukan soal Wali sama
  // sekali) — sama seperti dugaan pengguna. Masuk akal untuk dicoba
  // lewat jalur pemulihan yang sama sebelum benar2 menyerah.
  if (validasi.status === 'PESERTA_WALI_TIDAK_VALID' || validasi.status === 'DATA_TIDAK_VALID' || validasi.code === 'PERMINTAAN_TIDAK_DAPAT_DIPENUHI') {
    // v0.2.71: LANSIA — NIK tidak valid tanpa data wali = kategori Tidak Valid.
    const nikTidakValid = validasi.status === 'PESERTA_WALI_TIDAK_VALID' || validasi.status === 'DATA_TIDAK_VALID';
    if (lansia && nikTidakValid && !adaDataWaliPusaka(patient)) {
      console.log('  ❌ [LANSIA] NIK tidak valid dan data wali tidak ada — kategori Tidak Valid, tidak diantrikan lagi.');
      return {
        status: 'DATA_TIDAK_VALID',
        tahap: 'VALIDASI_PESERTA',
        code: 'LANSIA_NIK_TIDAK_VALID_TANPA_WALI',
        keterangan: 'Lansia: NIK tidak valid dan data wali tidak ada di PUSAKA — dimasukkan ke kategori Tidak Valid.'
      };
    }

    let pulihOk;
    let pulihDetail = null;
    if (lansia && adaDataWaliPusaka(patient)) {
      pulihDetail = await pulihkanLansiaTanpaNikDenganWali(page, patient);
      pulihOk = pulihDetail.ok;
    } else {
      pulihOk = await pulihkanTanpaNikSetelahWaliTidakValid(page, patient);
    }
    if (!pulihOk) {
      return {
        status: 'GAGAL',
        tahap: 'VALIDASI_PESERTA',
        code: (pulihDetail && pulihDetail.code) || 'PERIKSA_KEMBALI_TANPA_NIK_GAGAL',
        keterangan: (pulihDetail && pulihDetail.keterangan) || 'Data peserta (+wali) tidak valid, dan pemulihan lewat "Tidak punya NIK" gagal.'
      };
    }
    validasi = await deteksiHasilIdentitas(page);
    if (validasi.status === 'WALI_TIDAK_COCOK') {
      console.log('❌ Data Wali tidak cocok dengan registri SATUSEHAT (setelah pemulihan) — ditandai DATA_TIDAK_VALID.');
      await klikPeriksaKembali(page).catch(() => {});
      return { status: 'DATA_TIDAK_VALID', tahap: 'VALIDASI_PESERTA', code: 'WALI_TIDAK_COCOK', keterangan: validasi.keterangan };
    }
  }
  if (lansia && validasi.status === 'DATA_TIDAK_VALID') {
    // v0.2.71: Lansia dengan data wali: tetap tidak valid setelah alur Balita
    // -> GAGAL supaya masuk antrean lagi paling belakang (bukan permanen).
    return { status: 'GAGAL', tahap: 'VALIDASI_PESERTA', code: 'LANSIA_TIDAK_VALID_SETELAH_ALUR_WALI', keterangan: 'Lansia: data tetap dinyatakan tidak valid setelah alur Balita dengan data wali — diantrikan ulang di paling belakang.' };
  }
  if (validasi.status === 'DATA_TIDAK_VALID' || validasi.status.startsWith('SUDAH_DIPERIKSA_')) {
    return { ...validasi, tahap: 'VALIDASI_PESERTA' };
  }
  if (validasi.status !== 'VALID') {
    // v0.2.35: bukti nyata (run 50 pasien) — sekarang jadi kode gagal
    // TERBANYAK, tapi titik ini SEBELUMNYA tidak pernah menyimpan dump
    // sama sekali (pola gap yang sama seperti STATUS_PERNIKAHAN_GAGAL &
    // DAFTAR_BARU_GAGAL sebelumnya) — jadi tidak bisa didiagnosis dari
    // kejadian sebelumnya. Tambahkan sekarang supaya kejadian berikutnya
    // punya bukti persis status apa yang dikembalikan deteksiHasilIdentitas().
    console.log(`❌ Validasi peserta gagal setelah pemulihan (status: "${validasi.status}", code: "${validasi.code || '(kosong)'}").`);
    await simpanDebugDropdownPencarian(page, `validasi-gagal-status-${validasi.status}`, 'identitas');
    return { status: 'GAGAL', tahap: 'VALIDASI_PESERTA', code: validasi.code || 'VALIDASI_GAGAL' };
  }

  if (!(await lanjutkanDataValid(page))) return { status: 'GAGAL', tahap: 'VALIDASI_PESERTA', code: 'LANJUTKAN_DATA_VALID_GAGAL' };

  const pendukung = await isiDataPendukung(page, patient);
  if (!pendukung.ok) return { status: 'GAGAL', tahap: 'DATA_PENDUKUNG', code: pendukung.code, detail: pendukung };

  // v0.2.51: bukti nyata (regresi dari tambalan sebelumnya) — kalau
  // isiDataPendukung() tadi memakai jalur tombol "Daftarkan" langsung
  // (bukan "Selanjutnya"), pendaftaran SUDAH SELESAI di titik itu juga —
  // situs TIDAK PERNAH menampilkan layar "List Data Individu" untuk
  // varian ini. Memanggil pilihDataIndividu() di sini selalu gagal
  // dengan LIST_DATA_INDIVIDU_TIDAK_MUNCUL (4 pasien di run 20 pasien
  // terakhir). Perbaikan: lewati pilihDataIndividu() & klikDaftarkan*
  // sepenuhnya untuk varian ini — langsung cek popup "Berhasil Daftar",
  // lalu gabung kembali ke alur normal (cek Konfirmasi Hadir, dst) yang
  // identik untuk kedua varian.
  // v0.2.59: setiap jalur di bawah (langsung "Daftarkan", "Daftarkan tanpa
  // NIK", "Daftarkan dengan NIK") sekarang dibungkus
  // tanganiBerhasilDaftarDenganRetryGagal() — kalau popup "Pendaftaran
  // Gagal" muncul, tombol yang sama diklik ULANG MAKSIMAL 1 KALI sebelum
  // pasien ini dianggap gagal & bot lanjut ke pasien berikutnya (instruksi
  // eksplisit pengguna, lihat catatan di tanganiBerhasilDaftarDenganRetryGagal
  // & cekPopupPendaftaranGagal di atas).
  let success;
  if (pendukung.langsungDaftar) {
    success = await tanganiBerhasilDaftarDenganRetryGagal(page, () => klikTombolDaftarkanLangsung(page), 'Daftarkan');
  } else {
    const pilih = await pilihDataIndividu(page, patient);
    let daftarTanpaNik = false;
    if (!pilih.ok) {
      if (pilih.code === 'DATA_INDIVIDU_TIDAK_DITEMUKAN' && pilih.tanpaNikTersedia) {
        daftarTanpaNik = true;
      } else {
        return { status: 'GAGAL', tahap: 'LIST_DATA_INDIVIDU', code: pilih.code };
      }
    }

    if (daftarTanpaNik) {
      if (!(await klikDaftarkanTanpaNik(page))) return { status: 'GAGAL', tahap: 'DAFTARKAN_TANPA_NIK', code: 'DAFTARKAN_TANPA_NIK_GAGAL' };
      success = await tanganiBerhasilDaftarDenganRetryGagal(page, () => klikDaftarkanTanpaNik(page), 'Daftarkan tanpa NIK');
    } else {
      if (!(await klikDaftarkanDenganNik(page))) return { status: 'GAGAL', tahap: 'DAFTARKAN_DENGAN_NIK', code: 'DAFTARKAN_DENGAN_NIK_GAGAL' };
      success = await tanganiBerhasilDaftarDenganRetryGagal(page, () => klikDaftarkanDenganNik(page), 'Daftarkan dengan NIK');
    }
  }
  if (!success.ok) {
    // v0.2.70: instruksi EKSPLISIT pengguna — kegagalan "data identitas
    // tidak cocok" (permanen, terbukti gagal juga manual) HARUS berhenti
    // masuk antrean lagi, bukan cuma dilewati sekali lalu diulang lagi di
    // run berikutnya. Status 'GAGAL' biasa SENGAJA tetap diikutkan di
    // readPatientsFromPusakaPendaftaran (supaya kegagalan transient bisa
    // dicoba ulang) — jadi untuk kasus permanen ini pakai status TERPISAH
    // ('DATA_TIDAK_VALID') yang MEMANG tidak ada di daftar status yang
    // diikutkan di sana, sehingga otomatis dikecualikan dari antrean mulai
    // run berikutnya tanpa perlu ubah apa pun lagi di
    // pusaka_queue_pendaftaran.js.
    const statusAkhir = (success.permanen && !(lansia && adaDataWaliPusaka(patient))) ? 'DATA_TIDAK_VALID' : 'GAGAL';
    return { status: statusAkhir, tahap: 'BERHASIL_DAFTAR', code: success.code, keterangan: success.keterangan || '', nomorTiket: success.nomorTiket || '' };
  }

  // v0.2.58: instruksi EKSPLISIT dari pengguna — begitu nomor tiket
  // sudah didapat (bukti sah pendaftaran berhasil tersimpan di sistem),
  // bot BERHENTI di situ dan menganggap peserta sudah terdaftar. TIDAK
  // ADA LAGI pencarian ulang peserta untuk Konfirmasi Hadir (baik jalur
  // normal maupun jalur "tanggal digeser" di bawah) — itu selama ini
  // jadi sumber besar kegagalan/lambat: pencarian berulang ("Peserta
  // belum ketemu di pencarian, tunggu sebentar & coba lagi..."), tombol
  // Konfirmasi Hadir tidak ditemukan, sampai verifikasi Pelayanan
  // cadangan yang sering timeout ~12 detik. Cabang tanggal-digeser
  // (v0.2.14) & blok konfirmasiHadir() di bawah TIDAK dihapus dari file
  // (fungsinya tetap ada, aman dipakai lagi kalau suatu saat diminta
  // balik), cuma tidak dipanggil lagi dari sini.
  return {
    status: 'BERHASIL_DAFTAR',
    tahap: 'SELESAI',
    nomorTiket: success.nomorTiket || '',
    keterangan: tanggal.tanggalDiganti
      ? `Berhasil daftar untuk tanggal ${tanggal.tanggalLabel} (tanggal semula habis kuota, otomatis digeser). Dianggap sudah terdaftar — Konfirmasi Hadir tidak dicoba otomatis.`
      : 'Berhasil daftar — dianggap sudah terdaftar. Konfirmasi Hadir tidak dicoba otomatis.'
  };
}

async function _prosesPendaftaranBaruLanjutanKonfirmasiHadirTidakDipakaiLagi(page, patient, tanggal, success) {
  if (tanggal.tanggalDiganti) {
    // v0.2.14: bukti nyata — kalau tanggal pemeriksaan otomatis digeser
    // ke tanggal MENDATANG (karena kuota hari ini habis, lihat
    // cariTanggalBerikutnyaDenganKuota), mencoba Konfirmasi Hadir
    // SEKARANG JUGA tidak masuk akal — peserta belum benar2 datang untuk
    // pemeriksaan yang jadwalnya masih di masa depan. Sebelumnya kode
    // tetap mencoba konfirmasi lalu melaporkannya sebagai "gagal, jalankan
    // ulang untuk melanjutkan" — padahal menjalankan ulang HARI INI juga
    // tidak akan pernah berhasil sampai tanggal itu benar2 tiba. Laporkan
    // dengan jelas & jangan buang waktu mencoba konfirmasi yang memang
    // belum relevan.
    console.log(`ℹ Tanggal pemeriksaan untuk peserta ini adalah ${tanggal.tanggalLabel} (bukan hari ini) — Konfirmasi Hadir dilewati dulu, baru relevan pada tanggal tersebut.`);
    return {
      status: 'BERHASIL_DAFTAR',
      tahap: 'SELESAI',
      nomorTiket: success.nomorTiket || '',
      keterangan: `Berhasil daftar untuk tanggal ${tanggal.tanggalLabel} (tanggal semula habis kuota, otomatis digeser). Konfirmasi Hadir belum relevan sampai tanggal tersebut tiba — jangan jalankan ulang hari ini.`
    };
  }

  // Setelah modal ditutup, peserta harus berada pada Data Individu Terdaftar.
  const hadir = await konfirmasiHadir(page, { ...patient, nomorTiket: success.nomorTiket || patient.nomorTiket });
  if (!hadir.ok) {
    // v0.2.5: konfirmasiHadir() lewat tombol "Konfirmasi Hadir" gagal —
    // sebelum menyerah, coba verifikasi CADANGAN lewat halaman Pelayanan
    // murni untuk memperkaya 'keterangan' laporan (lihat
    // verifikasi_pelayanan.js). Ini TIDAK mengubah status/tahap/code di
    // bawah — logika lanjut-ulang (re-run) tetap sama seperti sebelumnya.
    let keteranganTambahan = '';
    try {
      const cek = await verifikasiKehadiranViaPelayanan(page, patient);
      if (cek.ditemukan) keteranganTambahan = ` (${cek.catatan})`;
    } catch (_) {}

    // Pendaftaran sudah sukses. Simpan BERHASIL_DAFTAR agar run berikutnya
    // bisa melanjutkan hanya ke Konfirmasi Hadir tanpa mendaftar ulang.
    return {
      status: 'BERHASIL_DAFTAR',
      tahap: 'KONFIRMASI_HADIR',
      code: hadir.code,
      nomorTiket: success.nomorTiket || '',
      keterangan: `Pendaftaran berhasil, tetapi Konfirmasi Hadir belum terverifikasi. Jalankan ulang untuk melanjutkan.${keteranganTambahan}`
    };
  }

  return { status: 'SUDAH_HADIR', tahap: 'SELESAI', nomorTiket: success.nomorTiket || '', keterangan: 'Pendaftaran dan Konfirmasi Hadir selesai.' };
}

async function prosesPendaftaranDewasa(page, patient) {
  console.log('');
  console.log('========================================');
  console.log(` PENDAFTARAN: ${patient.namaLengkap || '(nama kosong)'}`);
  console.log('========================================');
  console.log(`NIK     : ${maskNik(patient.nik)}`);
  console.log(`Tanggal : ${teksTanggal(patient.tanggalPemeriksaan)}`);

  // v0.2.56: instruksi EKSPLISIT dari pengguna — pencarian peserta
  // (NIK/Nama/Nomor Tiket, dengan siklus "dropdown tidak terbuka →
  // reload" yang berulang) sebelum klik "Daftar Baru" diduga kuat
  // meninggalkan halaman dalam keadaan tidak stabil, sehingga klik
  // "Daftar Baru" berikutnya tidak direspons (persis pola
  // DAFTAR_BARU_GAGAL yang terjadi berturut-turut). Atas instruksi
  // tegas pengguna: LEWATI pencarian peserta di awal, langsung ke
  // prosesPendaftaranBaru() (yang mengklik "Daftar Baru" duluan).
  // CATATAN JUJUR (bukan bagian dari instruksi, sekadar risiko yang
  // perlu diketahui): ini berarti bot TIDAK LAGI mendeteksi peserta
  // yang sudah terdaftar sebelumnya di titik ini — kalau ada peserta
  // dalam antrean yang ternyata sudah pernah didaftarkan, bot akan
  // tetap mencoba "Daftar Baru" untuknya alih-alih langsung Konfirmasi
  // Hadir. Semua alur LAIN (pencarian di dalam prosesPendaftaranBaru
  // untuk Konfirmasi Hadir setelah berhasil daftar, dst.) TIDAK diubah
  // sama sekali.
  return prosesPendaftaranBaru(page, patient);
}

module.exports = {
  hanyaAngka,
  normTeks,
  normalizeGender,
  normalizeMarriage,
  normalizeDisability,
  normalizeWaInput,
  splitAlternatif,
  parseRiwayatLayanan,
  ambilNomorTiket,
  pilihModePencarian,
  cariPesertaTerdaftar,
  konfirmasiHadir,
  prosesPendaftaranDewasa
};

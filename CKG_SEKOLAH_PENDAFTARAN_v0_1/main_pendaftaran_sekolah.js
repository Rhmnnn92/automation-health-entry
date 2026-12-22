const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { chromium } = require('playwright');
let periksaNotifOk = async () => false, pasangPenutupNotif = () => {};
try { ({ periksaNotifOk, pasangPenutupNotif } = require('../pb_notif_ok')); } catch (_) {}
const dotenv = require('dotenv');
const { ROUTE, processStudent } = require('./school_registration');

const envCandidates = [
  path.join(__dirname, '.env'),
  path.join(__dirname, '..', '.env'),
  path.join(__dirname, '..', 'CKG_SEKOLAH_PELAYANAN_v0_1', '.env')
];
for (const p of envCandidates) {
  if (fs.existsSync(p)) dotenv.config({ path:p, override:false });
}

const EMAIL = process.env.CKG_EMAIL || '';
const PASSWORD = process.env.CKG_PASSWORD || '';
// v0.4 (hosting): bila env PUSAKA_MODE_SERVER=1, bot memanggil endpoint Sekolah di hosting
// (pagar_bambu_ckg_sekolah_bot.php) dengan header X-Bot-Token. URL + token dibaca dari
// daftar_antre_config.json (folder CKG_DEWASA_PENDAFTARAN_PUSAKA_V0_2_1) atau
// UKM\si_jelita\bot_antre_config.json — sama dengan poller. Tanpa env itu, perilaku TIDAK berubah.
function bacaKonfigServer() {
  const fsx = require('fs');
  const pathx = require('path');
  const root = pathx.resolve(__dirname, '..', '..', '..');
  const kandidat = [
    pathx.join(__dirname, '..', 'CKG_DEWASA_PENDAFTARAN_PUSAKA_V0_2_1', 'daftar_antre_config.json'),
    pathx.join(root, 'UKM', 'si_jelita', 'bot_antre_config.json')
  ];
  for (const f of kandidat) {
    try {
      const c = JSON.parse(fsx.readFileSync(f, 'utf8'));
      if (c && c.url && c.token) return { url: String(c.url).replace(/\/+$/, ''), token: String(c.token) };
    } catch (e) { /* coba kandidat berikut */ }
  }
  throw new Error('PUSAKA_MODE_SERVER=1 tetapi daftar_antre_config.json / bot_antre_config.json tidak ditemukan.');
}
const MODE_SERVER = process.env.PUSAKA_MODE_SERVER === '1';
const KONFIG_SERVER = MODE_SERVER ? bacaKonfigServer() : null;
const PUSAKA_URL = MODE_SERVER
  ? KONFIG_SERVER.url + '/pagar_bambu_ckg_sekolah_bot.php'
  : (process.env.PUSAKA_CKG_SEKOLAH_URL || 'http://pusaka.test/pagar_bambu_ckg_sekolah.php');
const HEADER = MODE_SERVER
  ? { 'X-PUSAKA-CKG-SEKOLAH':'1', 'X-Bot-Token': KONFIG_SERVER.token }
  : { 'X-PUSAKA-CKG-SEKOLAH':'1' };

function waitEnter(message) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input:process.stdin, output:process.stdout });
    rl.question(message, () => { rl.close(); resolve(); });
  });
}

async function apiJson(url, options = {}) {
  const response = await fetch(url, { ...options, headers:{ ...HEADER, ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
  return data;
}

async function loadQueue(ids) {
  const url = new URL(PUSAKA_URL);
  url.searchParams.set('api','queue');
  if (ids.length) url.searchParams.set('ids', ids.join(','));
  const data = await apiJson(url.toString());
  return data.rows || [];
}

// v0.44 (bridge): dulu hanya id/status/keterangan/nomor_tiket yang
// dikirim ke PHP. Sejak school_registration.js v0.49, processStudent()
// bisa mengembalikan field tambahan (puskesmas_pemeriksa,
// tanggal_pemeriksaan_riwayat, layanan, sekolah_riwayat, kelas_riwayat)
// untuk status SUDAH_DIPERIKSA_PAGERAGEUNG/SUDAH_DIPERIKSA_PUSKESMAS_LAIN
// — endpoint ?api=update PHP sudah lama siap menerimanya (mengisi kolom
// riwayat_* dan menegaskan ulang status via nama Puskesmas), tapi bridge
// ini belum pernah meneruskannya. `extra` bersifat opsional supaya
// pemanggilan lama (mis. status SEDANG_DIPROSES/GAGAL) tetap jalan tanpa
// perubahan.
async function updateStatus(id, status, keterangan, nomor_tiket = '', extra = {}) {
  const url = new URL(PUSAKA_URL);
  url.searchParams.set('api','update');
  return apiJson(url.toString(), {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({ id, status, keterangan, nomor_tiket, ...extra })
  });
}

async function isiLogin(page) {
  if (!EMAIL || !PASSWORD) throw new Error('CKG_EMAIL / CKG_PASSWORD belum ditemukan di .env');

  // v0.16: isVisible({timeout}) TIDAK benar-benar menunggu (cuma cek sekali
  // secara instan) — dicatat sejak perbaikan dropdown Sekolah/Kelas v0.10,
  // tapi langkah LOGIN ini masih memakai pola lama (waitForTimeout(900) lalu
  // scan sekali). Kalau redirect SSO SATUSEHAT belum selesai render saat itu,
  // scan langsung dapat 0 input dan gagal padahal field belum sempat muncul.
  // Diganti dengan polling asli + dukung login multi-langkah (email dulu ->
  // klik Lanjut/Masuk -> baru field password muncul).
  const emailInput = await cariInputLogin(page, cocokEmail, 20000, 'email/username');
  if (!emailInput) {
    await simpanDebugLogin(page, 'email-tidak-ditemukan');
    throw new Error('Field email/username login tidak ditemukan (lihat debug-login-sekolah/)');
  }
  await emailInput.fill(EMAIL);
  await page.waitForTimeout(250);

  // Coba dulu: mungkin password sudah ada di form yang sama (login satu langkah).
  let passInput = await cariInputLogin(page, cocokPassword, 1500, 'password (form satu langkah)');

  if (!passInput) {
    // Kemungkinan login multi-langkah: klik tombol Lanjut/Berikutnya/Masuk
    // dulu supaya field password baru muncul.
    const tombolLanjut = page.getByRole('button', { name:/^(lanjut|berikutnya|next|masuk|login|continue)$/i }).first();
    const tombolAda = await tombolLanjut.isVisible({ timeout:200 }).catch(() => false);
    if (tombolAda) {
      console.log('  Field password belum muncul — mencoba klik tombol Lanjut/Masuk (login multi-langkah)...');
      await tombolLanjut.click({ force:true }).catch(() => {});
      await page.waitForTimeout(700);
    }
    passInput = await cariInputLogin(page, cocokPassword, 15000, 'password');
  }

  if (!passInput) {
    await simpanDebugLogin(page, 'password-tidak-ditemukan');
    throw new Error('Field password login tidak ditemukan (lihat debug-login-sekolah/)');
  }
  await passInput.fill(PASSWORD);
}

const DEBUG_DIR_LOGIN = path.join(__dirname, 'debug-login-sekolah');

async function simpanDebugLogin(page, tahap) {
  try {
    fs.mkdirSync(DEBUG_DIR_LOGIN, { recursive:true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const base = `${tahap}-${stamp}`;
    await page.screenshot({ path:path.join(DEBUG_DIR_LOGIN, `${base}.png`), fullPage:false }).catch(() => {});
    const html = await page.locator('body').evaluate(el => el.outerHTML).catch(() => '');
    fs.writeFileSync(path.join(DEBUG_DIR_LOGIN, `${base}.html`), html || '(HTML kosong / gagal diambil)');
    console.log(`  Debug login disimpan: ${base} (.png/.html) di folder debug-login-sekolah/`);
  } catch (_) {}
}

function cocokEmail(f) {
  return f.type === 'email' || /email|username|user|nik/.test(f.name) || /email|username|user|nik/.test(f.ph) || /email|username|user/.test(f.id);
}
function cocokPassword(f) {
  return f.type === 'password' || /password|kata sandi/.test(f.name) || /password|kata sandi/.test(f.ph) || /password/.test(f.id);
}

// Polling asli (bukan sekadar isVisible sekali) untuk menunggu field login
// benar-benar muncul di DOM, dengan log progres berkala biar kalau gagal
// kelihatan sudah menunggu berapa lama.
async function cariInputLogin(page, matcher, timeoutMs, labelLog) {
  const start = Date.now();
  let nextLog = start + 3000;
  while (Date.now() - start < timeoutMs) {
    const inputs = page.locator('input');
    const n = await inputs.count().catch(() => 0);
    for (let i = 0; i < n; i++) {
      const el = inputs.nth(i);
      if (!(await el.isVisible({ timeout:100 }).catch(() => false))) continue;
      const type = ((await el.getAttribute('type')) || '').toLowerCase();
      const name = ((await el.getAttribute('name')) || '').toLowerCase();
      const ph = ((await el.getAttribute('placeholder')) || '').toLowerCase();
      const id = ((await el.getAttribute('id')) || '').toLowerCase();
      if (matcher({ type, name, ph, id })) {
        const detik = ((Date.now() - start) / 1000).toFixed(1);
        if (Date.now() - start > 800) console.log(`  ✓ Field ${labelLog} muncul setelah ${detik} detik.`);
        return el;
      }
    }
    if (Date.now() >= nextLog) {
      console.log(`  ...masih menunggu field ${labelLog} (${Math.round((Date.now() - start) / 1000)} detik)...`);
      nextLog += 3000;
    }
    await page.waitForTimeout(250);
  }
  return null;
}

async function popupPrivasiAda(page) {
  const teks = page.getByText(/SAYA TELAH MEMBACA DAN MENGERTI/i).first();
  const setuju = page.getByRole('button', { name:/^Setuju$/i }).first();

  try {
    return (await teks.count()) > 0 || (await setuju.count()) > 0;
  } catch (_) {
    return false;
  }
}

async function tanganiSatuPopupPrivasi(page, nomor = 1) {
  console.log(`\nMemeriksa popup Privasi #${nomor}...`);
  await page.waitForTimeout(1200);

  const teks = page.getByText(/SAYA TELAH MEMBACA DAN MENGERTI/i).first();
  const setuju = page.getByRole('button', { name:/^Setuju$/i }).first();

  if (!(await popupPrivasiAda(page))) {
    console.log(`Popup Privasi #${nomor} tidak muncul.`);
    return true;
  }

  console.log(`Popup Privasi #${nomor} ditemukan — scroll sampai bawah...`);

  // Pola ini diambil dari handler popup CKG lama yang sudah terbukti:
  // cari container scrollable popup, geser sampai paling bawah,
  // baru cari checkbox dan verifikasi tombol Setuju benar-benar aktif.
  for (let n = 0; n < 8; n++) {
    try {
      await page.evaluate(() => {
        const nodes = Array.from(document.querySelectorAll('*'));
        for (const el of nodes) {
          const cs = getComputedStyle(el);
          if (
            el.scrollHeight > el.clientHeight + 50 &&
            (cs.overflowY === 'auto' || cs.overflowY === 'scroll')
          ) {
            const txt = el.innerText || '';
            if (/Pemberitahuan|Privasi|Ketentuan|Pengguna|Data Pribadi|SAYA TELAH MEMBACA/i.test(txt)) {
              el.scrollTop = el.scrollHeight;
              el.dispatchEvent(new Event('scroll', { bubbles:true }));
            }
          }
        }
      });
    } catch (_) {}
    await page.waitForTimeout(300);
  }

  try {
    await teks.scrollIntoViewIfNeeded();
  } catch (_) {}
  await page.waitForTimeout(400);

  async function setujuAktif() {
    try {
      return (
        (await setuju.isVisible({ timeout:300 })) &&
        (await setuju.isEnabled())
      );
    } catch (_) {
      return false;
    }
  }

  async function isChecked(locator) {
    try {
      return await locator.evaluate(el => {
        if (!el) return false;
        if ('checked' in el && el.checked === true) return true;
        if ((el.getAttribute('aria-checked') || '').toLowerCase() === 'true') return true;
        if ((el.getAttribute('data-checked') || '').toLowerCase() === 'true') return true;
        const cls = String(el.className || '');
        return /(^|[\s-_])(checked|is-checked|active|selected)([\s-_]|$)/i.test(cls);
      });
    } catch (_) {
      return false;
    }
  }

  let checkboxBerhasil = await setujuAktif();

  // Prioritaskan checkbox yang berada di label/area teks persetujuan.
  const kandidat = [];

  try {
    const label = page.locator('label')
      .filter({ hasText:/SAYA TELAH MEMBACA DAN MENGERTI/i })
      .first();

    if ((await label.count()) > 0) {
      const inner = label.locator(
        'input[type="checkbox"], [role="checkbox"], [aria-checked], [class*="checkbox" i]'
      );
      if ((await inner.count()) > 0) kandidat.push(inner.first());

      const forId = await label.getAttribute('for').catch(() => null);
      if (forId) kandidat.push(page.locator(`[id="${forId}"]`).first());

      // Beberapa UI custom hanya merespons klik label.
      kandidat.push(label);
    }
  } catch (_) {}

  for (const sel of [
    'input[type="checkbox"]',
    '[role="checkbox"]',
    '[aria-checked]',
    '.MuiCheckbox-root, .MuiCheckbox-root input',
    '.ant-checkbox, .ant-checkbox-input, .ant-checkbox-wrapper',
    '[class*="checkbox" i]',
    '[class*="Checkbox" i]'
  ]) {
    try {
      const loc = page.locator(sel);
      const count = await loc.count();
      for (let i = count - 1; i >= 0; i--) kandidat.push(loc.nth(i));
    } catch (_) {}
  }

  for (const cb of kandidat) {
    if (checkboxBerhasil) break;

    try {
      if (!(await cb.isVisible({ timeout:200 }))) continue;

      if (!(await isChecked(cb))) {
        await cb.scrollIntoViewIfNeeded().catch(() => {});
        await cb.click({ force:true, timeout:1200 }).catch(async () => {
          await cb.evaluate(el => el.click()).catch(() => {});
        });
      }

      await page.waitForTimeout(250);

      if ((await isChecked(cb)) || (await setujuAktif())) {
        checkboxBerhasil = true;
        break;
      }
    } catch (_) {}
  }

  // Fallback terdekat dari teks persetujuan.
  if (!checkboxBerhasil) {
    try {
      const elHandle = await teks.evaluateHandle(node => {
        const selector =
          'input[type="checkbox"], [role="checkbox"], [aria-checked], [class*="checkbox" i]';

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
      });

      const target = elHandle ? elHandle.asElement() : null;
      if (target) {
        await target.click({ force:true }).catch(async () => {
          await target.evaluate(el => el.click()).catch(() => {});
        });
        await page.waitForTimeout(350);
        checkboxBerhasil = await setujuAktif();
      }
    } catch (_) {}
  }

  // Fallback koordinat kiri teks (checkbox biasanya di situ).
  if (!checkboxBerhasil) {
    try {
      const box = await teks.boundingBox();
      if (box) {
        await page.mouse.click(Math.max(5, box.x - 22), box.y + 10);
        await page.waitForTimeout(400);
        checkboxBerhasil = await setujuAktif();
      }
    } catch (_) {}
  }

  // Verifikasi: JANGAN lanjut kalau Setuju masih disabled.
  let aktif = false;
  for (let i = 0; i < 10; i++) {
    if (await setujuAktif()) {
      aktif = true;
      break;
    }
    await page.waitForTimeout(250);
  }

  if (!aktif) {
    console.log(`❌ Popup Privasi #${nomor}: checkbox belum berhasil / tombol Setuju masih disabled.`);

    try {
      const debugDir = path.join(process.cwd(), 'debug-popup-privasi-sekolah');
      fs.mkdirSync(debugDir, { recursive:true });
      const shot = path.join(debugDir, `popup-privasi-${nomor}.png`);
      await page.screenshot({ path:shot, fullPage:false });
      console.log('Screenshot debug:', shot);
    } catch (_) {}

    return false;
  }

  console.log(`✓ Popup Privasi #${nomor}: checkbox tercentang.`);
  await setuju.click();
  console.log(`✓ Popup Privasi #${nomor}: Setuju diklik.`);
  await page.waitForTimeout(1200);
  return true;
}

async function privacy(page) {
  // SATUSEHAT dapat menampilkan lebih dari satu popup persetujuan.
  // Tangani berulang, jangan menganggap selesai setelah popup pertama.
  for (let i = 1; i <= 3; i++) {
    await page.waitForTimeout(i === 1 ? 900 : 500);

    if (!(await popupPrivasiAda(page))) {
      if (i === 1) console.log('\nPopup Privasi tidak muncul.');
      return true;
    }

    const ok = await tanganiSatuPopupPrivasi(page, i);
    if (!ok) return false;
  }

  if (await popupPrivasiAda(page)) {
    console.log('❌ Masih ada popup Privasi setelah 3 kali penanganan.');
    return false;
  }

  return true;
}

async function pastikanLogin(page) {
  await page.goto(ROUTE,{waitUntil:'domcontentloaded',timeout:60000}).catch(()=>{});
  await page.waitForTimeout(900);

  // v0.16: sama seperti isiLogin, cek sekali instan sering meleset kalau
  // redirect SSO masih berjalan. Poll singkat dulu (bukan cuma 1x) sebelum
  // memutuskan form login perlu diisi atau tidak.
  let loginVisible = false;
  const cekAwal = Date.now();
  while (Date.now() - cekAwal < 4000) {
    loginVisible = await page.locator('input[type="password"]').first().isVisible({timeout:150}).catch(()=>false);
    if (loginVisible || /auth\/login/i.test(page.url())) break;
    await page.waitForTimeout(300);
  }

  if (loginVisible || /auth\/login/i.test(page.url())) {
    console.log('\nMengisi login otomatis...');
    await isiLogin(page);
    console.log('✓ Email dan password terisi. CAPTCHA tetap MANUAL.');
    // Otomatis: tunggu sampai login selesai (URL keluar dari /auth/login dan
    // kolom password hilang). Tidak perlu tekan ENTER di CMD lagi.
    console.log('\nIsi CAPTCHA dan klik Masuk di browser. Bot lanjut otomatis setelah login berhasil (maks 10 menit)...');
    const mulaiTunggu = Date.now();
    let loginSelesai = false;
    while (Date.now() - mulaiTunggu < 10 * 60 * 1000) {
      const masihLogin = /auth\/login/i.test(page.url()) ||
        await page.locator('input[type="password"]').first().isVisible({timeout:150}).catch(()=>false);
      if (!masihLogin) { loginSelesai = true; break; }
      await page.waitForTimeout(1000);
    }
    if (!loginSelesai) throw new Error('Login tidak selesai dalam 10 menit (CAPTCHA belum diisi / Masuk belum diklik).');
    console.log('✓ Login terdeteksi berhasil — lanjut otomatis.');
    await page.waitForTimeout(1500);
    await page.waitForTimeout(800);
  }
  const privacyOk = await privacy(page);
  if (!privacyOk) throw new Error('Popup Privasi belum selesai — bot dihentikan sebelum memilih sekolah.');

  if (!/ckg-pendaftaran-anak-sekolah/i.test(page.url())) {
    await page.goto(ROUTE,{waitUntil:'domcontentloaded',timeout:60000}).catch(()=>{});
    await page.waitForTimeout(900);
  }

  // Kadang popup kedua baru muncul setelah masuk route CKG.
  const privacyRouteOk = await privacy(page);
  if (!privacyRouteOk) throw new Error('Popup Privasi pada halaman CKG belum selesai.');

  if (!/ckg-pendaftaran-anak-sekolah/i.test(page.url())) throw new Error('Belum berhasil masuk ke CKG Sekolah');
}

function parseIds() {
  const raw = String(process.env.PUSAKA_CKG_SEKOLAH_IDS || '').trim();
  if (!raw) return [];
  return raw.split(',').map(x=>Number(x.trim())).filter(x=>Number.isInteger(x)&&x>0);
}

// v0.3 (gabungan): dulu ini IIFE anonim yang langsung jalan begitu file
// di-require, jadi tidak bisa dipakai ulang fungsinya (pastikanLogin dkk)
// oleh orchestrator lain tanpa ikut menjalankan seluruh bot. Sekarang
// dibungkus jadi fungsi bernama + guard require.main di bawah, supaya:
// - node main_pendaftaran_sekolah.js (dijalankan langsung) -> perilaku
//   IDENTIK seperti sebelumnya, tidak ada yang berubah.
// - require('./main_pendaftaran_sekolah') dari file lain -> tidak auto
//   jalan, tinggal pakai fungsi yang di-export di bawah.
async function jalankanBotSekolahMandiri() {
  const ids = parseIds();
  if (!ids.length) throw new Error('Tidak ada ID antrean dari PUSAKA. Jalankan melalui tombol di halaman CKG Sekolah.');
  const queue = await loadQueue(ids);
  if (!queue.length) throw new Error('Antrean tidak ditemukan / sudah selesai. Muat ulang PUSAKA.');

  console.log('============================================');
  console.log(' BOT PENDAFTARAN CKG SEKOLAH - PUSAKA');
  console.log('============================================');
  console.log(`Jumlah siswa pada run ini: ${queue.length}`);
  console.log('Pendaftaran + data pendukung. Data Mandiri/Nakes dari import tetap disimpan untuk modul kelompok/pelayanan yang sesuai.');

  const browser = await chromium.launch({headless:false});
  const context = await browser.newContext({viewport:null});
  pasangPenutupNotif(context);
  const page = await context.newPage();
  let sukses=0, gagal=0, gagalStartup=false;

  try {
    try {
      await pastikanLogin(page);
    } catch (err) {
      // v0.16: dulu error di sini (sebelum loop per-siswa) membuat browser
      // langsung tertutup tanpa jejak, karena "gagal" masih 0 di finally.
      // Sekarang tandai gagalStartup supaya browser tetap dibiarkan terbuka
      // + simpan debug, biar penyebabnya kelihatan di layar sebelum tertutup.
      gagalStartup = true;
      await simpanDebugLogin(page, 'pastikan-login-gagal').catch(() => {});
      throw err;
    }

    for (let i=0;i<queue.length;i++) {
      const p=queue[i];
      console.log(`\n[${i+1}/${queue.length}] ${p.nama}`);
      await updateStatus(p.id,'SEDANG_DIPROSES',`Pendaftaran siswa ${i+1}/${queue.length} sedang diproses`).catch(()=>{});
      try {
        const result = await processStudent(page,p);
        // v0.44 (bridge): dulu status yang dikirim ke PHP SELALU hardcode
        // 'SUDAH_HADIR', mengabaikan result.status yang sebenarnya sudah
        // benar dibedakan oleh processStudent() menjadi
        // SUDAH_DIPERIKSA_PAGERAGEUNG / SUDAH_DIPERIKSA_PUSKESMAS_LAIN
        // untuk kasus "individu sudah menerima layanan" — akibatnya
        // dashboard PUSAKA (kolom Diperiksa di Pagerageung / Diperiksa
        // Puskesmas Lain) tidak pernah bertambah. Sekarang pakai
        // result.status apa adanya (fallback ke SUDAH_HADIR kalau kosong),
        // dan teruskan field riwayat_* kalau ada.
        const statusKirim = result.status || 'SUDAH_HADIR';
        const extra = {};
        if (result.puskesmas_pemeriksa) extra.puskesmas_pemeriksa = result.puskesmas_pemeriksa;
        if (result.tanggal_pemeriksaan_riwayat) extra.tanggal_pemeriksaan_riwayat = result.tanggal_pemeriksaan_riwayat;
        if (result.layanan) extra.layanan = result.layanan;
        if (result.sekolah_riwayat) extra.sekolah_riwayat = result.sekolah_riwayat;
        if (result.kelas_riwayat) extra.kelas_riwayat = result.kelas_riwayat;
        await updateStatus(p.id,statusKirim,result.message || 'Berhasil Hadir',result.ticket || '',extra);
        sukses++;
        const labelStatus = statusKirim === 'SUDAH_DIPERIKSA_PAGERAGEUNG' ? 'SUDAH DIPERIKSA (PAGERAGEUNG)'
          : statusKirim === 'SUDAH_DIPERIKSA_PUSKESMAS_LAIN' ? 'SUDAH DIPERIKSA (PUSKESMAS LAIN)'
          : 'SUDAH HADIR';
        console.log(`✓ SELESAI: ${p.nama} — ${labelStatus}${result.ticket ? ' — Tiket '+result.ticket : ''}`);
      } catch (err) {
        const code = err && err.code === 'DATA_TIDAK_VALID' ? 'DATA_TIDAK_VALID' : 'GAGAL';
        const msg = err && err.message ? err.message : String(err);
        await updateStatus(p.id,code,msg).catch(()=>{});
        gagal++;
        console.error(`❌ ${p.nama}: ${msg}`);
      }
    }
  } finally {
    console.log('\n============================================');
    console.log(`SELESAI RUN — berhasil: ${sukses}, gagal: ${gagal}`);
    console.log('============================================');
    if (gagal || gagalStartup) {
      console.log('Browser dibiarkan terbuka 20 detik untuk melihat posisi terakhir.');
      await page.waitForTimeout(20000).catch(()=>{});
    }
    await browser.close().catch(()=>{});
  }
}

if (require.main === module) {
  jalankanBotSekolahMandiri().catch(err=>{
    console.error('\n❌ BOT GAGAL DIMULAI:', err && err.stack ? err.stack : err);
    process.exitCode=1;
  });
}

// v0.3 (gabungan): export tambahan supaya orchestrator gabungan bisa
// reuse alur login/queue Sekolah tanpa duplikasi kode. Tidak ada fungsi
// lama yang diubah isinya, cuma di-export apa adanya.
module.exports = {
  pastikanLogin,
  loadQueue,
  updateStatus,
  parseIds,
  apiJson,
  waitEnter,
  EMAIL,
  PASSWORD,
  PUSAKA_URL,
  jalankanBotSekolahMandiri
};

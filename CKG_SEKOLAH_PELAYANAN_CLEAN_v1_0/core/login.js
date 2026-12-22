'use strict';

const readline = require('readline');
const fs = require('fs');
const path = require('path');

function waitEnter(message) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    rl.question(message, () => {
      rl.close();
      resolve();
    });
  });
}

const FIELD_EMAIL = ['input[type="email"]', 'input[name*="email" i]', 'input[name*="user" i]', 'input[placeholder*="email" i]', 'input[placeholder*="username" i]'];
const FIELD_PASS = ['input[type="password"]', 'input[name*="pass" i]', 'input[placeholder*="sandi" i]', 'input[placeholder*="password" i]'];

async function cariFieldLogin(page, daftar) {
  for (const s of daftar) {
    const loc = page.locator(s).first();
    if (await loc.isVisible({ timeout: 300 }).catch(() => false)) return loc;
  }
  return null;
}

// Isi lalu baca ulang: SPA kadang merender ulang form sesaat setelah tampil sehingga isian hilang.
async function isiFieldTerverifikasi(page, loc, nilai, nama) {
  for (let percobaan = 1; percobaan <= 3; percobaan++) {
    await loc.fill('').catch(() => {});
    await loc.fill(nilai).catch(() => {});
    await loc.evaluate((el) => {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }).catch(() => {});
    await page.waitForTimeout(250);
    if (String(await loc.inputValue().catch(() => '')) === String(nilai)) return true;
    await page.waitForTimeout(500);
  }
  console.log(`⚠ ${nama} belum menetap setelah 3 kali isi.`);
  return false;
}

async function isiLoginOtomatis(page) {
  const EMAIL = process.env.CKG_EMAIL || process.env.SSI_USERNAME || process.env.SSI_EMAIL || '';
  const PASSWORD = process.env.CKG_PASSWORD || process.env.SSI_PASSWORD || '';

  console.log('');
  console.log('Mengisi login otomatis...');

  if (!EMAIL || !PASSWORD) {
    console.log('❌ CKG_EMAIL / CKG_PASSWORD belum terbaca dari .env');
    return false;
  }

  // Tunggu form login benar-benar tampil (dulu langsung diisi sebelum form siap).
  const batas = Date.now() + 20000;
  let em = null, pw = null;
  while (Date.now() < batas) {
    em = await cariFieldLogin(page, FIELD_EMAIL);
    pw = await cariFieldLogin(page, FIELD_PASS);
    if (em && pw) break;
    await page.waitForTimeout(500);
  }
  if (!em || !pw) {
    console.log('❌ Form login belum tampil, email/password belum bisa diisi.');
    return false;
  }
  await page.waitForTimeout(600);

  for (let putaran = 1; putaran <= 3; putaran++) {
    em = await cariFieldLogin(page, FIELD_EMAIL);
    pw = await cariFieldLogin(page, FIELD_PASS);
    if (em) await isiFieldTerverifikasi(page, em, EMAIL, 'Username/email');
    if (pw) await isiFieldTerverifikasi(page, pw, PASSWORD, 'Password');
    await page.waitForTimeout(900);          // tunggu kalau SPA merender ulang, lalu cek isi sekali lagi
    const e2 = await cariFieldLogin(page, FIELD_EMAIL);
    const p2 = await cariFieldLogin(page, FIELD_PASS);
    const eOk = e2 && String(await e2.inputValue().catch(() => '')) === EMAIL;
    const pOk = p2 && String(await p2.inputValue().catch(() => '')) === PASSWORD;
    if (eOk) console.log('✓ Username/email terisi otomatis.');
    if (pOk) console.log('✓ Password terisi otomatis.');
    if (eOk && pOk) {
      console.log('✓ Email dan password siap. CAPTCHA tetap MANUAL — isi CAPTCHA lalu klik Masuk.');
      return true;
    }
    console.log(`↷ Isian login belum lengkap (putaran ${putaran}/3), mengulang...`);
  }
  console.log('❌ Email/password belum berhasil terisi otomatis. Isi manual.');
  return false;
}

async function tanganiPopupPrivasiASIK(page) {
  console.log('');
  console.log('Memeriksa popup Privasi ASIK...');

  await page.waitForTimeout(1800);

  const teksPersetujuan = page
    .getByText(/SAYA TELAH MEMBACA DAN MENGERTI/i)
    .first();

  const tombolSetuju = page
    .getByRole('button', { name: /^Setuju$/i })
    .first();

  let popupAda = false;
  try {
    popupAda = (await teksPersetujuan.count()) > 0 || (await tombolSetuju.count()) > 0;
  } catch (_) {}

  if (!popupAda) {
    console.log('Popup Privasi tidak muncul.');
    return true;
  }

  console.log('Popup Privasi ditemukan.');

  // Pola modular lama: scroll isi popup sampai bawah dahulu.
  for (let n = 0; n < 6; n++) {
    try {
      await page.evaluate(() => {
        const nodes = Array.from(document.querySelectorAll('*'));
        for (const el of nodes) {
          const cs = getComputedStyle(el);
          if (
            el.scrollHeight > el.clientHeight + 80 &&
            (cs.overflowY === 'auto' || cs.overflowY === 'scroll')
          ) {
            const txt = el.innerText || '';
            if (/Pemberitahuan|Privasi|Ketentuan|Pengguna|Data Pribadi/i.test(txt)) {
              el.scrollTop = el.scrollHeight;
              el.dispatchEvent(new Event('scroll', { bubbles: true }));
            }
          }
        }
      });
    } catch (_) {}
    await page.waitForTimeout(350);
  }

  try {
    await teksPersetujuan.scrollIntoViewIfNeeded();
  } catch (_) {}
  await page.waitForTimeout(500);

  async function bacaStatus(handle) {
    if (!handle) return null;
    try {
      return await handle.evaluate((el) => {
        if (!el) return null;
        const role = el.getAttribute('role') || el.tagName.toLowerCase();
        const ariaChecked = el.getAttribute('aria-checked');
        const cls = el.className ? String(el.className) : '';
        const dataChecked = el.getAttribute('data-checked');
        const checkedProp = 'checked' in el ? !!el.checked : null;

        let isChecked = false;
        if (checkedProp === true) isChecked = true;
        if ((ariaChecked || '').toLowerCase() === 'true') isChecked = true;
        if ((dataChecked || '').toLowerCase() === 'true') isChecked = true;
        if (/(^|[\s-_])(checked|is-checked|active|selected)([\s-_]|$)/i.test(cls)) {
          isChecked = true;
        }

        return {
          isChecked,
          role,
          ariaChecked,
          cls,
          outerHTML: el.outerHTML ? el.outerHTML.slice(0, 500) : ''
        };
      });
    } catch (_) {
      return null;
    }
  }

  async function setujuEnabled() {
    try {
      return (
        (await tombolSetuju.isVisible({ timeout: 300 })) &&
        (await tombolSetuju.isEnabled())
      );
    } catch (_) {
      return false;
    }
  }

  let checked = false;
  let terakhirDicoba = null;

  const kumpulanSelector = [
    '[role="checkbox"]',
    'input[type="checkbox"]',
    '[aria-checked]',
    '.MuiCheckbox-root, .MuiCheckbox-root input',
    '.ant-checkbox, .ant-checkbox-input, .ant-checkbox-wrapper',
    '[class*="checkbox" i]',
    '[class*="Checkbox" i]'
  ];

  const kandidatLocators = [];
  for (const sel of kumpulanSelector) {
    try {
      const loc = page.locator(sel);
      const n = await loc.count();
      for (let i = 0; i < n; i++) kandidatLocators.push(loc.nth(i));
    } catch (_) {}
  }

  try {
    const label = page
      .locator('label')
      .filter({ hasText: /SAYA TELAH MEMBACA DAN MENGERTI/i })
      .first();

    if ((await label.count()) > 0) {
      const innerInput = label.locator(
        'input[type="checkbox"], [role="checkbox"], [aria-checked]'
      );
      if ((await innerInput.count()) > 0) kandidatLocators.push(innerInput.first());

      const forId = await label.getAttribute('for').catch(() => null);
      if (forId) {
        const byId = page.locator(`[id="${forId}"]`);
        if ((await byId.count()) > 0) kandidatLocators.push(byId.first());
      }
    }
  } catch (_) {}

  for (let i = kandidatLocators.length - 1; i >= 0; i--) {
    const cb = kandidatLocators[i];
    try {
      if (!(await cb.isVisible({ timeout: 250 }))) continue;
    } catch (_) {
      continue;
    }

    let handle = null;
    try { handle = await cb.elementHandle(); } catch (_) {}

    const statusSebelum = await bacaStatus(handle);
    if (statusSebelum && statusSebelum.isChecked) {
      checked = true;
      terakhirDicoba = statusSebelum;
      break;
    }

    try {
      await cb.click({ force: true, timeout: 1500 });
    } catch (_) {
      try { await cb.click({ timeout: 1000 }); } catch (_) {}
    }

    await page.waitForTimeout(250);
    const statusSesudah = await bacaStatus(handle);
    terakhirDicoba = statusSesudah || terakhirDicoba;

    const berubah =
      statusSesudah &&
      statusSesudah.isChecked &&
      !(statusSebelum && statusSebelum.isChecked);

    if (berubah || (await setujuEnabled())) {
      checked = true;
      break;
    }
  }

  if (!checked) {
    console.log('Selector semantic belum berhasil, mencoba DOM traversal dari teks...');
    let hasilTraversal = null;

    try {
      hasilTraversal = await teksPersetujuan.evaluateHandle((node) => {
        const polaCheckbox =
          'input[type="checkbox"], [role="checkbox"], [aria-checked], [class*="checkbox" i]';

        const cocokCheckbox = (el) => {
          if (!el || el.nodeType !== 1) return false;
          return (
            (el.matches && el.matches(polaCheckbox)) ||
            /checkbox/i.test(el.className || '')
          );
        };

        const cariCheckboxDi = (el) => {
          if (!el || !el.querySelector) return null;
          if (cocokCheckbox(el)) return el;
          return el.querySelector(polaCheckbox);
        };

        let el = node.nodeType === 3 ? node.parentElement : node;
        let depth = 0;
        while (el && depth < 6) {
          const dalamDiri = cariCheckboxDi(el);
          if (dalamDiri) return dalamDiri;

          let sib = el.previousElementSibling;
          while (sib) {
            const found = cariCheckboxDi(sib);
            if (found) return found;
            sib = sib.previousElementSibling;
          }

          sib = el.nextElementSibling;
          while (sib) {
            const found = cariCheckboxDi(sib);
            if (found) return found;
            sib = sib.nextElementSibling;
          }

          el = el.parentElement;
          depth++;
        }
        return null;
      });
    } catch (_) {
      hasilTraversal = null;
    }

    const elTraversal = hasilTraversal ? hasilTraversal.asElement() : null;
    if (elTraversal) {
      const statusSebelum = await bacaStatus(elTraversal);
      try {
        await elTraversal.click({ force: true });
      } catch (_) {
        try { await elTraversal.evaluate((el) => el.click()); } catch (_) {}
      }
      await page.waitForTimeout(300);
      const statusSesudah = await bacaStatus(elTraversal);
      terakhirDicoba = statusSesudah || terakhirDicoba;
      if ((statusSesudah && statusSesudah.isChecked) || (await setujuEnabled())) {
        checked = true;
      }
    }
  }

  if (!checked) {
    console.log('DOM traversal belum berhasil, mencoba klik koordinat (fallback terakhir)...');
    try {
      const box = await teksPersetujuan.boundingBox();
      if (box) {
        await page.mouse.click(box.x - 20, box.y + 12);
        await page.waitForTimeout(500);
        if (await setujuEnabled()) checked = true;
      }
    } catch (_) {}
  }

  let setujuAktif = false;
  for (let i = 0; i < 10; i++) {
    if (await setujuEnabled()) {
      setujuAktif = true;
      break;
    }
    await page.waitForTimeout(300);
  }

  if (!setujuAktif) {
    console.log('❌ Checkbox Privasi belum benar-benar tercentang.');
    try {
      const outDir = path.join(process.cwd(), 'debug-popup-privasi');
      fs.mkdirSync(outDir, { recursive: true });
      await page.screenshot({
        path: path.join(outDir, 'debug-popup-privasi.png'),
        fullPage: false
      });
      const htmlModal = await teksPersetujuan.evaluate((node) => {
        let el = node.nodeType === 3 ? node.parentElement : node;
        let dialog = null;
        while (el) {
          if (
            el.getAttribute &&
            (el.getAttribute('role') === 'dialog' || /modal|dialog|popup/i.test(el.className || ''))
          ) {
            dialog = el;
            break;
          }
          el = el.parentElement;
        }
        return (dialog || document.body).outerHTML;
      });
      fs.writeFileSync(path.join(outDir, 'debug-popup-privasi.html'), htmlModal, 'utf8');
      if (terakhirDicoba) {
        console.log('DEBUG kandidat terakhir:', terakhirDicoba.outerHTML || terakhirDicoba.cls || '');
      }
      console.log('DEBUG popup tersimpan di folder debug-popup-privasi.');
    } catch (_) {}
    return false;
  }

  console.log('✓ Checkbox Privasi tercentang.');
  await tombolSetuju.click();
  console.log('✓ Setuju berhasil diklik.');
  await page.waitForTimeout(1400);
  return true;
}

// Menunggu petugas mengisi CAPTCHA dan klik Login, lalu popup Privasi muncul. Otomatis lanjut: TIDAK perlu ENTER di CMD.
async function tungguLoginDanPopup(page) {
  console.log('');
  console.log('Menunggu Anda mengisi CAPTCHA dan klik Login (otomatis lanjut, TIDAK perlu ENTER di CMD)...');
  const batas = Date.now() + 10 * 60 * 1000;
  while (/login|auth/i.test(page.url())) {
    if (Date.now() > batas) throw new Error('LOGIN_TIMEOUT: CAPTCHA/Login tidak diselesaikan dalam 10 menit.');
    await page.waitForTimeout(500);
  }
  console.log('✓ Login terdeteksi berhasil. Menunggu popup Privasi (bila ada)...');
  const popup = page.getByText(/SAYA TELAH MEMBACA DAN MENGERTI/i).first();
  const tombol = page.getByRole('button', { name: /^Setuju$/i }).first();
  const batasPopup = Date.now() + 15000;
  while (Date.now() < batasPopup) {
    const ada = ((await popup.count().catch(() => 0)) > 0) || ((await tombol.count().catch(() => 0)) > 0);
    if (ada) break;
    await page.waitForTimeout(500);
  }
}

// Selama alur login bot berjalan, pemantau popup di main_sekolah.js tidak boleh ikut menangani popup Privasi (berebut klik).
let loginBerjalan = 0;
function loginSedangBerjalan() { return loginBerjalan > 0; }

async function pastikanLogin(page) {
  loginBerjalan++;
  try { return await pastikanLoginInti(page); } finally { loginBerjalan--; }
}

async function pastikanLoginInti(page) {
  if (/login|auth/i.test(page.url())) {
    await isiLoginOtomatis(page);

    // INI sengaja sama dengan alur modular lama:
    // ENTER ditekan SAAT popup Privasi sudah muncul, bukan setelah dashboard bersih.
    await tungguLoginDanPopup(page);

    if (!(await tanganiPopupPrivasiASIK(page))) {
      throw new Error('POPUP_PRIVASI_GAGAL');
    }
  } else {
    // Safety bila browser sudah login tetapi popup privasi masih menutup halaman.
    const popup = page.getByText(/SAYA TELAH MEMBACA DAN MENGERTI/i).first();
    if ((await popup.count().catch(() => 0)) > 0) {
      if (!(await tanganiPopupPrivasiASIK(page))) {
        throw new Error('POPUP_PRIVASI_GAGAL');
      }
    }
  }

  return true;
}

module.exports = {
  loginSedangBerjalan,
  pastikanLogin,
  waitEnter,
  isiLoginOtomatis,
  tanganiPopupPrivasiASIK
};

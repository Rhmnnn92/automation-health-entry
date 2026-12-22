const { chromium } = require('playwright');
let periksaNotifOk = async () => false, pasangPenutupNotif = () => {};
try { ({ periksaNotifOk, pasangPenutupNotif } = require('../../pb_notif_ok')); } catch (_) {}

// Notifikasi SATUSEHAT "Terjadi kesalahan ... hubungi helpdesk" (popup oranye + tombol Ok) menutup halaman dan
// menghentikan bot. Tekan Ok otomatis; bot lalu lanjut/mengulang sendiri seperti biasa.
// Popup Privasi ASIK ("SAYA TELAH MEMBACA DAN MENGERTI...") bisa muncul kapan saja (login ulang, halaman dimuat ulang).
// Gulir isi popup, centang kotaknya, lalu klik Setuju.
async function tutupPopupPrivasi(pg) {
  const teks = pg.getByText(/SAYA TELAH MEMBACA DAN MENGERTI/i).first();
  const setuju = pg.getByRole('button', { name: /^Setuju$/i }).first();
  const aktif = async () => (await setuju.isVisible({ timeout: 200 }).catch(() => false)) && (await setuju.isEnabled({ timeout: 200 }).catch(() => false));
  await pg.evaluate(() => {
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (el.scrollHeight > el.clientHeight + 40 && /(auto|scroll)/.test(cs.overflowY) && /Pemberitahuan|Privasi|Ketentuan|Pengguna|Data Pribadi/i.test(el.innerText || '')) {
        el.scrollTop = el.scrollHeight;
        el.dispatchEvent(new Event('scroll', { bubbles: true }));
      }
    }
  }).catch(() => {});
  await pg.waitForTimeout(400).catch(() => {});
  const h = await teks.evaluateHandle((node) => {
    const pola = 'input[type="checkbox"], [role="checkbox"], [aria-checked], [class*="checkbox" i]';
    const cari = (e) => (!e || !e.querySelector) ? null : ((e.matches && e.matches(pola)) ? e : e.querySelector(pola));
    let el = node.nodeType === 3 ? node.parentElement : node;
    for (let d = 0; el && d < 6; d++, el = el.parentElement) {
      const dalam = cari(el); if (dalam) return dalam;
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling) { const f = cari(s); if (f) return f; }
      for (let s = el.nextElementSibling; s; s = s.nextElementSibling) { const f = cari(s); if (f) return f; }
    }
    return null;
  }).catch(() => null);
  const el = h ? h.asElement() : null;
  const tercentang = () => el ? el.evaluate((e) => {
    const c = e.className ? String(e.className) : '';
    return !!e.checked || (e.getAttribute('aria-checked') || '').toLowerCase() === 'true' || (e.getAttribute('data-checked') || '').toLowerCase() === 'true' || /(^|[\s_-])(checked|is-checked|active|selected)([\s_-]|$)/i.test(c);
  }).catch(() => false) : Promise.resolve(false);
  if (el && !(await tercentang())) {
    await el.click({ force: true, timeout: 1500 }).catch(() => el.evaluate((e) => e.click()).catch(() => {}));
    await pg.waitForTimeout(350).catch(() => {});
  }
  if (!(await aktif())) {
    const bb = await teks.boundingBox().catch(() => null);
    if (bb) { await pg.mouse.click(bb.x - 47, bb.y + 12).catch(() => {}); await pg.waitForTimeout(450).catch(() => {}); }
  }
  for (let i = 0; i < 6 && !(await aktif()); i++) await pg.waitForTimeout(250).catch(() => {});
  if (!(await aktif())) { console.log('⚠ Popup Privasi ASIK belum bisa dicentang otomatis. Centang manual lalu klik Setuju.'); return false; }
  await setuju.click({ timeout: 1500 }).catch(() => setuju.evaluate((e) => e.click()).catch(() => {}));
  console.log('✓ Popup Privasi ASIK dicentang dan Setuju diklik otomatis.');
  await pg.waitForTimeout(800).catch(() => {});
  return true;
}

async function pasangPenutupNotifGalat(context) {
  // Pemantau dari sisi bot (klik asli Playwright, berlaku juga untuk halaman yang sudah terbuka).
  let sibuk = false;
  const privTerlihat = new WeakMap();
  const periksa = async () => {
    if (sibuk) return;
    sibuk = true;
    try {
      for (const pg of context.pages()) {
        if (pg.isClosed() || !/sehatindonesiaku\.kemkes\.go\.id|form\.kemkes\.go\.id/i.test(pg.url())) continue;
        // Popup Privasi: beri waktu 3 pemeriksaan berturut-turut (~2 dtk) agar alur login bot sendiri sempat menanganinya dulu.
        const priv = pg.getByText(/SAYA TELAH MEMBACA DAN MENGERTI/i).first();
        if (await priv.isVisible({ timeout: 80 }).catch(() => false)) {
          const n = (privTerlihat.get(pg) || 0) + 1;
          privTerlihat.set(pg, n);
          if (n >= 3 && n <= 12) { await tutupPopupPrivasi(pg); }
          continue;
        }
        privTerlihat.delete(pg);
        await periksaNotifOk(pg);          // dialog ber-tombol Ok (apa pun tulisannya) -> klik Ok
      }
    } catch (_) {}
    sibuk = false;
  };
  const t = setInterval(periksa, 700);
  if (t.unref) t.unref();
  context.on('close', () => clearInterval(t));
}

// Context dengan setelan yang sama. storageState (opsional) = salinan sesi login dari jalur pertama.
async function bikinContext(browser, storageState) {
  const opsi = {
    viewport: null,
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
    extraHTTPHeaders: { 'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7' }
  };
  if (storageState) opsi.storageState = storageState;
  const context = await browser.newContext(opsi);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
    Object.defineProperty(navigator, 'languages', { get: () => ['id-ID', 'id', 'en-US', 'en'] });
    window.chrome = window.chrome || { runtime: {} };
  });
  await pasangPenutupNotifGalat(context);
  return context;
}

// Jalur tambahan (JALUR 2..N): jendela/context baru berisi salinan sesi login jalur pertama.
async function buatJalurTambahan(browser, storageState) {
  const context = await bikinContext(browser, storageState);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  return { context, page };
}

async function buatBrowser() {
  const browser =
    await chromium.launch({
      headless: false,
      channel: 'chrome',
      // slowMo menunda SETIAP klik/ketikan; 0 = secepatnya. Kembalikan lewat PUSAKA_SLOWMO=250 bila perlu.
      slowMo: Number(process.env.PUSAKA_SLOWMO || 0),
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--disable-background-timer-throttling',
        '--start-maximized',
        '--disable-features=Translate,TranslateUI,TranslateSubFrames,CalculateNativeWinOcclusion',
        '--lang=id-ID'
      ]
    });

  const context = await bikinContext(browser, null);

  const page =
    await context.newPage();

  page.setDefaultTimeout(
    10000
  );

  return {
    browser,
    context,
    page
  };
}

// Mode hemat: SETELAH login, gambar/media/font tidak diunduh sehingga halaman SATUSEHAT & form lebih cepat dimuat.
// Dipasang setelah login agar CAPTCHA tetap tampil. Matikan dengan PUSAKA_HEMAT=0.
async function aktifkanModeHemat(context) {
  if (process.env.PUSAKA_HEMAT === '0') {
    console.log('Mode hemat: nonaktif (PUSAKA_HEMAT=0).');
    return;
  }
  const diblokir = new Set(['image', 'media', 'font']);
  await context.route('**/*', (route) => {
    let tipe = '';
    try { tipe = route.request().resourceType(); } catch (_) {}
    if (diblokir.has(tipe)) return route.abort().catch(() => {});
    return route.continue().catch(() => {});
  });
  console.log('Mode hemat: aktif (gambar/media/font tidak dimuat).');
}

module.exports = {
  buatBrowser,
  buatJalurTambahan,
  aktifkanModeHemat
};

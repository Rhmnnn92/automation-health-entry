const { chromium } = require('playwright');
let periksaNotifOk = async () => false, pasangPenutupNotif = () => {};
try { ({ periksaNotifOk, pasangPenutupNotif } = require('../../pb_notif_ok')); } catch (_) {}

// Context dengan setelan yang sama. storageState (opsional) = salinan sesi login dari jalur pertama.
async function bikinContext(browser, storageState) {
  const opsi = {
    viewport: null,
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
    extraHTTPHeaders: {
      'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7'
    }
  };
  if (storageState) opsi.storageState = storageState;
  const context = await browser.newContext(opsi);
  pasangPenutupNotif(context);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
    Object.defineProperty(navigator, 'languages', { get: () => ['id-ID', 'id', 'en-US', 'en'] });
    window.chrome = window.chrome || { runtime: {} };
  });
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

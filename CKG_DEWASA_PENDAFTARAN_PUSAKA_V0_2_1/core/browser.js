const { chromium } = require('playwright');
let periksaNotifOk = async () => false, pasangPenutupNotif = () => {};
try { ({ periksaNotifOk, pasangPenutupNotif } = require('../../pb_notif_ok')); } catch (_) {}

// v0.2.2: disamakan dengan pola CKG_SEKOLAH_PENDAFTARAN (terbukti bisa
// login + input + hasil di sehatindonesiaku.kemkes.go.id). Sebelumnya
// browser.js ini memaksa channel:'chrome' + args anti-deteksi + stealth
// init-script, dan justru gagal konek (ERR_CONNECTION_TIMED_OUT) meskipun
// Chrome biasa di komputer yang sama bisa akses situsnya. Root cause paling
// mungkin: channel:'chrome' (Playwright memaksa binary Chrome asli) berbeda
// perlakuan jaringan/keamanannya dibanding Chromium bawaan Playwright yang
// dipakai bot Sekolah. Jangan tambah channel/args/stealth lagi di sini
// kecuali sudah terbukti perlu — ikuti prinsip "reuse yang terbukti".
async function buatBrowser() {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ viewport: null });
  pasangPenutupNotif(context);
  const page = await context.newPage();

  return {
    browser,
    context,
    page
  };
}

module.exports = {
  buatBrowser
};

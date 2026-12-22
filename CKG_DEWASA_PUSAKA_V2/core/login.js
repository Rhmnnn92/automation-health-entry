require('dotenv').config();

const readline = require('readline');

function ambilCredential() {
  const email = String(process.env.CKG_EMAIL ?? '').trim();
  const password = String(process.env.CKG_PASSWORD ?? '');

  return { email, password };
}

function validasiLoginEnv() {
  const { email, password } = ambilCredential();

  if (!email || !password) {
    throw new Error(
      'CKG_EMAIL / CKG_PASSWORD belum ada di .env'
    );
  }

  return true;
}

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


/**
 * Tunggu login selesai TANPA Enter: setelah CAPTCHA diisi & Masuk diklik, deteksi otomatis
 * (URL keluar dari /auth/login, atau popup Privasi / halaman aplikasi tampil). Enter di CMD tetap bisa dipakai untuk melanjutkan manual.
 */
async function tungguLoginOtomatis(page, pesan, timeoutMs = 10 * 60 * 1000) {
  console.log(pesan);
  let manual = false;
  let rl = null;
  try {
    rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.once('line', () => { manual = true; });
  } catch (_) {}
  const mulai = Date.now();
  let hasil = 'timeout';
  while (Date.now() - mulai < timeoutMs) {
    if (manual) { hasil = 'enter'; break; }
    let url = '';
    try { url = page.url(); } catch (_) {}
    const popup = await page.getByText(/SAYA TELAH MEMBACA DAN MENGERTI/i).first().isVisible({ timeout: 200 }).catch(() => false);
    if (popup || (url && !/\/auth\/login/i.test(url) && /sehatindonesiaku\.kemkes\.go\.id/i.test(url))) { hasil = 'otomatis'; break; }
    await page.waitForTimeout(500).catch(() => {});
  }
  try { if (rl) rl.close(); } catch (_) {}
  if (hasil === 'otomatis') {
    console.log('✓ Login terdeteksi otomatis, melanjutkan tanpa Enter...');
    await page.waitForTimeout(1500).catch(() => {});
  } else if (hasil === 'timeout') {
    console.log('⚠ Login belum terdeteksi setelah ' + Math.round(timeoutMs / 60000) + ' menit; melanjutkan saja.');
  }
  return hasil !== 'timeout';
}

async function halamanLoginSudahSiap(page) {
  const password = page
    .locator('input[type="password"]')
    .first();

  const adaPassword = await password
    .isVisible({ timeout: 1000 })
    .catch(() => false);

  if (!adaPassword) {
    return false;
  }

  const emailKandidat = [
    page.getByPlaceholder(/masukkan\s+email/i).first(),
    page.getByLabel(/email/i).first(),
    page.locator('input[type="email"]').first(),
    page.locator('input[name*="email" i]').first(),
    page.locator('input[placeholder*="email" i]').first()
  ];

  for (const kandidat of emailKandidat) {
    if (
      await kandidat
        .isVisible({ timeout: 300 })
        .catch(() => false)
    ) {
      return true;
    }
  }

  return false;
}

async function tungguFormLogin(page, timeoutMs = 20000) {
  const mulai = Date.now();

  while (Date.now() - mulai < timeoutMs) {
    if (await halamanLoginSudahSiap(page)) {
      return true;
    }

    await page.waitForTimeout(500);
  }

  return false;
}

async function cariFieldEmail(page) {
  const kandidat = [
    page.getByPlaceholder(/masukkan\s+email/i).first(),
    page.getByLabel(/^email$/i).first(),
    page.locator('input[type="email"]').first(),
    page.locator('input[name*="email" i]').first(),
    page.locator('input[placeholder*="email" i]').first(),
    page.locator('input[name*="user" i]').first(),
    page.locator('input[placeholder*="user" i]').first()
  ];

  for (const el of kandidat) {
    if (
      await el
        .isVisible({ timeout: 500 })
        .catch(() => false)
    ) {
      return el;
    }
  }

  return null;
}

async function cariFieldPassword(page) {
  const kandidat = [
    page.getByPlaceholder(/masukkan\s+kata\s+sandi/i).first(),
    page.getByLabel(/kata\s+sandi|password/i).first(),
    page.locator('input[type="password"]').first(),
    page.locator('input[name*="password" i]').first(),
    page.locator('input[placeholder*="password" i]').first(),
    page.locator('input[placeholder*="kata sandi" i]').first()
  ];

  for (const el of kandidat) {
    if (
      await el
        .isVisible({ timeout: 500 })
        .catch(() => false)
    ) {
      return el;
    }
  }

  return null;
}

async function isiFieldTerverifikasi(page, locator, nilai, nama) {
  if (!locator) {
    console.log(`❌ Field ${nama} tidak ditemukan.`);
    return false;
  }

  await locator
    .scrollIntoViewIfNeeded()
    .catch(() => {});

  // React/Vue kadang merender ulang form sesaat setelah halaman tampil.
  // Karena itu kita isi + verifikasi hingga 3 kali.
  for (let percobaan = 1; percobaan <= 3; percobaan++) {
    await locator
      .fill('')
      .catch(() => {});

    await locator
      .fill(nilai)
      .catch(() => {});

    // Pastikan event input/change benar-benar terkirim ke framework.
    await locator
      .evaluate((el) => {
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      })
      .catch(() => {});

    await page.waitForTimeout(250);

    const terbaca = await locator
      .inputValue()
      .catch(() => '');

    if (String(terbaca) === String(nilai)) {
      console.log(`✓ ${nama} terisi otomatis.`);
      return true;
    }

    console.log(
      `⚠ ${nama} belum menetap setelah isi percobaan ${percobaan}/3, mencoba ulang...`
    );

    await page.waitForTimeout(500);
  }

  console.log(`❌ ${nama} gagal terisi otomatis.`);
  return false;
}

async function isiLoginOtomatis(page) {
  console.log('');
  console.log('Mengisi login otomatis...');

  const { email, password } = ambilCredential();

  if (!email || !password) {
    console.log('❌ CKG_EMAIL / CKG_PASSWORD belum tersedia di .env.');
    return false;
  }

  // Jaring pengaman: walaupun caller memanggil fungsi ini terlalu cepat,
  // fungsi tetap menunggu form login benar-benar selesai hydration.
  const siap = await tungguFormLogin(page, 20000);

  if (!siap) {
    console.log(
      '❌ Form login belum siap, sehingga email/password belum bisa diisi.'
    );
    return false;
  }

  let emailField = await cariFieldEmail(page);
  let passwordField = await cariFieldPassword(page);

  let emailOk = await isiFieldTerverifikasi(
    page,
    emailField,
    email,
    'Username/email'
  );

  let passwordOk = await isiFieldTerverifikasi(
    page,
    passwordField,
    password,
    'Password'
  );

  // Kalau SPA merender ulang node setelah field pertama diisi,
  // cari ulang kedua field dan verifikasi sekali lagi.
  await page.waitForTimeout(500);

  if (!emailOk) {
    emailField = await cariFieldEmail(page);
    emailOk = await isiFieldTerverifikasi(
      page,
      emailField,
      email,
      'Username/email'
    );
  }

  if (!passwordOk) {
    passwordField = await cariFieldPassword(page);
    passwordOk = await isiFieldTerverifikasi(
      page,
      passwordField,
      password,
      'Password'
    );
  }

  if (!emailOk || !passwordOk) {
    console.log(
      '❌ Login otomatis belum lengkap. CAPTCHA tetap jangan diproses otomatis.'
    );
    return false;
  }

  console.log(
    '✓ Email dan password siap. CAPTCHA tetap MANUAL — isi CAPTCHA lalu klik Masuk.'
  );

  return true;
}

async function bukaHalamanLoginRobust(page) {
  console.log('');
  console.log(
    'Membuka halaman Login Sehat Indonesiaku...'
  );

  const urlLogin =
    'https://sehatindonesiaku.kemkes.go.id/auth/login';

  for (
    let percobaan = 1;
    percobaan <= 4;
    percobaan++
  ) {
    console.log('');
    console.log(
      `Percobaan buka Login ${percobaan}/4...`
    );

    try {
      await page.goto(
        urlLogin,
        {
          waitUntil: 'domcontentloaded',
          timeout: 60000
        }
      );
    } catch (err) {
      console.log(
        '⚠ goto belum selesai:',
        err.message
      );
    }

    // Tunggu skeleton / hydration sampai form benar-benar siap.
    const siap = await tungguFormLogin(page, 20000);

    if (siap) {
      console.log(
        '✓ Form Login sudah benar-benar siap.'
      );

      console.log(
        'URL:',
        page.url()
      );

      return true;
    }

    console.log(
      '⚠ Form Login masih skeleton / belum muncul.'
    );

    try {
      console.log(
        'Reload halaman Login...'
      );

      await page.reload({
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });

      await page.waitForTimeout(1500);

      if (
        await tungguFormLogin(page, 12000)
      ) {
        console.log(
          '✓ Form Login siap setelah reload.'
        );

        return true;
      }
    } catch (_) {}

    try {
      console.log(
        'Mencoba reset halaman...'
      );

      await page.goto(
        'https://sehatindonesiaku.kemkes.go.id/',
        {
          waitUntil: 'domcontentloaded',
          timeout: 30000
        }
      );

      await page.waitForTimeout(1500);
    } catch (_) {}
  }

  console.log(
    '❌ Form Login gagal dimuat setelah 4 percobaan.'
  );

  console.log(
    'URL final:',
    page.url()
  );

  return false;
}

module.exports = {
  validasiLoginEnv,
  waitEnter,
  tungguLoginOtomatis,
  isiLoginOtomatis,
  halamanLoginSudahSiap,
  bukaHalamanLoginRobust
};

'use strict';
// PUSAKA Pagar Bambu - penutup notifikasi SATUSEHAT.
// Dialog dengan tombol "Ok" (umumnya oranye: "Terjadi kesalahan", "Gagal memproses data", dll) menahan halaman.
// APAPUN tulisannya, bot menekan Ok lalu alur berlanjut sendiri.
// Dialog harus bertahan beberapa pemeriksaan berturut-turut (~2,5 dtk) agar dialog yang memang dibaca/ditangani
// bot sendiri (mis. konfirmasi "Berhasil") tidak dipotong.

const TAHAN = 4;                 // jumlah pemeriksaan berturut-turut sebelum Ok ditekan
const JEDA_MS = 700;
const terlihat = new WeakMap();  // page -> jumlah pemeriksaan berturut-turut dengan dialog Ok

async function cariTombolOk(pg) {
  const kand = pg.locator('button, [role="button"], .swal2-confirm, input[type="button"]').filter({ hasText: /^\s*ok\s*$/i });
  const n = await kand.count().catch(() => 0);
  for (let i = 0; i < Math.min(n, 6); i++) {
    const b = kand.nth(i);
    if (!(await b.isVisible({ timeout: 80 }).catch(() => false))) continue;
    const info = await b.evaluate((el) => {
      const m = (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) || []).map(Number);
      const oranye = m.length >= 3 && m[0] > 200 && m[1] > 100 && m[1] < 215 && m[2] < 100;
      let modal = false, teks = '';
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.position === 'fixed' || e.getAttribute('role') === 'dialog' || e.getAttribute('aria-modal') === 'true' || /swal|modal|dialog|popup|alert/i.test(String(e.className))) {
          modal = true; teks = String(e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80); break;
        }
      }
      return { layak: oranye || modal, teks };
    }).catch(() => ({ layak: false, teks: '' }));
    if (info.layak) return { b, teks: info.teks };
  }
  return null;
}

// Dipanggil berkala untuk satu halaman. true bila Ok ditekan.
// Popup "Selamat datang di Sehat IndonesiaKu / Lengkapi data diri Anda ..." (tombol "Mengerti"): ditutup bila ada,
// bila tidak ada alur lanjut seperti biasa. (Data diri akun tetap perlu dilengkapi sekali di halaman Profil.)
const mengertiHitung = new WeakMap();
async function tutupPopupMengerti(pg) {
  try {
    const tombol = pg.getByRole('button', { name: /^\s*Mengerti\s*$/i }).first();
    if (!(await tombol.isVisible({ timeout: 80 }).catch(() => false))) { mengertiHitung.delete(pg); return false; }
    const cocok = await tombol.evaluate((el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const t = String(e.innerText || '');
        if (/Lengkapi data diri|Selamat datang di Sehat IndonesiaKu/i.test(t)) return true;
      }
      return false;
    }).catch(() => false);
    if (!cocok) { mengertiHitung.delete(pg); return false; }
    const n = (mengertiHitung.get(pg) || 0) + 1;
    mengertiHitung.set(pg, n);
    if (n < 2) return false;
    await tombol.click({ timeout: 1500 }).catch(() => tombol.evaluate((el) => el.click()).catch(() => {}));
    mengertiHitung.delete(pg);
    console.log('✓ Popup "Selamat datang / Lengkapi data diri" ditutup otomatis (Mengerti).');
    await pg.waitForTimeout(300).catch(() => {});
    return true;
  } catch (_) { return false; }
}

async function periksaNotifOk(pg) {
  try {
    if (!pg || pg.isClosed()) return false;
    if (await tutupPopupMengerti(pg)) return true;
    const ada = await cariTombolOk(pg);
    if (!ada) { terlihat.delete(pg); return false; }
    const n = (terlihat.get(pg) || 0) + 1;
    terlihat.set(pg, n);
    if (n < TAHAN) return false;
    await ada.b.click({ timeout: 1500 }).catch(() => ada.b.evaluate((el) => el.click()).catch(() => {}));
    terlihat.delete(pg);
    console.log(`⚠ Notifikasi "${ada.teks || 'dialog'}" ditutup otomatis (Ok).`);
    await pg.waitForTimeout(300).catch(() => {});
    return true;
  } catch (_) { return false; }
}

// Sesi habis / login ulang: isi lagi email & kata sandi bila kosong (dari .env). CAPTCHA tetap manual.
const loginHitung = new WeakMap();
async function isiLoginKosong(pg) {
  const EMAIL = process.env.CKG_EMAIL || process.env.SSI_USERNAME || process.env.SSI_EMAIL || '';
  const PASS = process.env.CKG_PASSWORD || process.env.SSI_PASSWORD || '';
  if (!EMAIL || !PASS) return;
  const st = loginHitung.get(pg) || { diam: 0, isi: 0, t: 0 };
  st.diam++; loginHitung.set(pg, st);
  if (st.diam < 9 || st.isi >= 30 || Date.now() - st.t < 12000) return;   // ~6 dtk diam: beri waktu alur login bot sendiri
  const em = pg.locator('input[type="email"], input[name*="email" i], input[placeholder*="email" i], input[placeholder*="username" i]').first();
  const pw = pg.locator('input[type="password"], input[placeholder*="sandi" i], input[placeholder*="password" i]').first();
  const ve = await em.inputValue({ timeout: 300 }).catch(() => null);
  const vp = await pw.inputValue({ timeout: 300 }).catch(() => null);
  if (ve === null || vp === null || (ve !== '' && vp !== '')) return;
  st.t = Date.now(); st.isi++;
  console.log('↷ Halaman login kosong (sesi habis?), mengisi email/kata sandi otomatis. Isi CAPTCHA lalu Masuk.');
  if (ve === '') { await em.click({ timeout: 1000 }).catch(() => {}); await em.fill(EMAIL, { timeout: 2000 }).catch(() => {}); }
  if (vp === '') { await pw.click({ timeout: 1000 }).catch(() => {}); await pw.fill(PASS, { timeout: 2000 }).catch(() => {}); }
}

// Untuk bot yang belum punya pemantau sendiri.
function pasangPenutupNotif(context) {
  let sibuk = false;
  const t = setInterval(async () => {
    if (sibuk) return;
    sibuk = true;
    try {
      for (const pg of context.pages()) {
        if (pg.isClosed() || !/kemkes\.go\.id/i.test(pg.url())) continue;
        if (/\/auth\/login/i.test(pg.url())) { await isiLoginKosong(pg); continue; }
        loginHitung.delete(pg);
        await periksaNotifOk(pg);
      }
    } catch (_) {}
    sibuk = false;
  }, JEDA_MS);
  if (t.unref) t.unref();
  context.on('close', () => clearInterval(t));
}

module.exports = { periksaNotifOk, pasangPenutupNotif };

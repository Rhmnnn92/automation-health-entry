// Pencarian di halaman Pelayanan berdasarkan "Nomor Tiket" (Dewasa memakai NIK).
async function klikDom(locator) {
  try {
    if (!(await locator.isVisible({ timeout: 700 }))) return false;
    return await locator.evaluate((el) => {
      el.dispatchEvent(new MouseEvent('click', { view: window, bubbles: true, cancelable: true }));
      return true;
    }).catch(() => false);
  } catch (_) { return false; }
}

// Menunggu tabel hasil pencarian berhenti berubah (dan tinggal <= maksBaris baris terlihat).
async function tungguTabelStabil(page, { minMs = 200, maxMs = 3000, maksBaris = 1 } = {}) {
  const mulai = Date.now();
  let prev = null;
  let sama = 0;
  while (Date.now() - mulai < maxMs) {
    const sig = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('tbody tr, [role="row"]')].filter((r) => r.offsetParent !== null && r.querySelector('td, [role="cell"]'));
      return { n: rows.length, t: rows.map((r) => r.innerText).join('¶') };
    }).catch(() => null);
    if (sig) {
      const kunci = sig.n + '|' + sig.t;
      if (kunci === prev) sama++; else { sama = 0; prev = kunci; }
      if (sama >= 2 && Date.now() - mulai >= minMs && sig.n <= maksBaris) return true;
    }
    await page.waitForTimeout(80);
  }
  return false;
}

async function cariPasienTiket(page, tiket) {
  console.log('');
  console.log(`Mencari tiket ${tiket} di Pelayanan...`);
  const nilai = String(tiket || '').trim();
  if (!nilai) return false;

  // Tanda sukses yang paling pasti: kolom cari berubah placeholder-nya menjadi "Masukkan nomor tiket".
  const sudahTiket = async () => page.locator('input[placeholder*="tiket" i]').first().isVisible({ timeout: 600 }).catch(() => false);

  // Teks "Nomor Tiket"/"Nama" juga ada di HEADER TABEL, jadi pemicu dan opsi dipilih berdasarkan POSISI:
  // pemicu = sebaris dengan kolom cari (di kirinya); opsi = tepat di bawah pemicu dan sejajar secara horizontal.
  const tandaiPemicu = () => page.evaluate(() => {
    const rapi = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
    document.querySelectorAll('[data-bot-jenis]').forEach((e) => e.removeAttribute('data-bot-jenis'));
    const inputs = [...document.querySelectorAll('input')].filter((i) => {
      const r = i.getBoundingClientRect();
      const t = (i.getAttribute('type') || 'text').toLowerCase();
      return r.width > 150 && r.height > 0 && (t === 'text' || t === 'search') && !i.closest('table');
    });
    if (!inputs.length) return null;
    const ref = inputs.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    const rr = ref.getBoundingClientRect();
    const cy = rr.top + rr.height / 2;
    const kand = [...document.querySelectorAll('body *')].filter((e) => {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      if (!['nama', 'nik', 'nomor tiket'].includes(rapi(e.textContent))) return false;
      if ([...e.children].some((c) => ['nama', 'nik', 'nomor tiket'].includes(rapi(c.textContent)))) return false;
      return Math.abs(r.top + r.height / 2 - cy) < 45 && r.left < rr.left;
    });
    if (!kand.length) return null;
    kand.sort((x, y) => Math.abs(x.getBoundingClientRect().left - rr.left) - Math.abs(y.getBoundingClientRect().left - rr.left));
    kand[0].setAttribute('data-bot-jenis', '1');
    return rapi(kand[0].textContent);
  });

  const tandaiOpsi = () => page.evaluate(() => {
    const rapi = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
    document.querySelectorAll('[data-bot-opsi]').forEach((e) => e.removeAttribute('data-bot-opsi'));
    const pem = document.querySelector('[data-bot-jenis]');
    if (!pem) return false;
    // kotak pemicu penuh (induk terdekat yang lebarnya wajar) untuk acuan posisi horizontal
    const pr = pem.getBoundingClientRect();
    const kand = [...document.querySelectorAll('body *')].filter((e) => {
      if (e === pem || e.contains(pem) || pem.contains(e)) return false;
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      if (rapi(e.textContent) !== 'nomor tiket') return false;
      if ([...e.children].some((c) => rapi(c.textContent) === 'nomor tiket')) return false;
      return r.top >= pr.bottom - 5 && Math.abs(r.left - pr.left) < 120;
    });
    if (!kand.length) return false;
    kand.sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top);
    kand[0].setAttribute('data-bot-opsi', '1');
    return true;
  });

  let aktif = await sudahTiket();
  for (let percobaan = 1; !aktif && percobaan <= 3; percobaan++) {
    const teks = await tandaiPemicu();
    if (!teks) { await page.waitForTimeout(700); continue; }
    if (teks === 'nomor tiket') { await page.waitForTimeout(150); aktif = await sudahTiket(); if (aktif) break; }
    const pemicu = page.locator('[data-bot-jenis="1"]').first();
    if (percobaan === 1) await klikDom(pemicu); else await pemicu.click({ timeout: 2000 }).catch(() => klikDom(pemicu));
    let adaOpsi = false;
    for (let w = 0; w < 12 && !adaOpsi; w++) { adaOpsi = await tandaiOpsi(); if (!adaOpsi) await page.waitForTimeout(100); }
    if (adaOpsi) {
      const o = page.locator('[data-bot-opsi="1"]').first();
      if (percobaan === 1) { if (!(await klikDom(o))) await o.click({ timeout: 2000 }).catch(() => {}); }
      else await o.click({ timeout: 2000 }).catch(() => klikDom(o));
    }
    for (let w = 0; w < 10; w++) { aktif = await sudahTiket(); if (aktif) break; await page.waitForTimeout(100); }
  }
  if (!aktif) { console.log('❌ Jenis pencarian "Nomor Tiket" tidak dapat dipilih (kolom cari belum berganti menjadi "Masukkan nomor tiket").'); return false; }
  console.log('✓ Jenis pencarian: Nomor Tiket (placeholder kolom cari terverifikasi).');

  let input = page.locator('input[placeholder*="tiket" i]').first();
  if (!(await input.isVisible({ timeout: 800 }).catch(() => false))) {
    input = null;
    const semua = page.locator('input');
    const n = await semua.count();
    for (let i = n - 1; i >= 0; i--) {
      const el = semua.nth(i);
      if (!(await el.isVisible({ timeout: 200 }).catch(() => false))) continue;
      const type = ((await el.getAttribute('type')) || 'text').toLowerCase();
      if (type === 'text' || type === 'search') { input = el; break; }
    }
  }
  if (!input) { console.log('❌ Kolom pencarian tidak ditemukan.'); return false; }

  const terbaca = await input.evaluate((el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v));
    ['input', 'change', 'blur', 'keyup'].forEach((n) => el.dispatchEvent(new Event(n, { bubbles: true })));
    return el.value;
  }, nilai);
  if (String(terbaca) !== nilai) { console.log('❌ Nomor tiket tidak menetap di kolom.'); return false; }
  await page.waitForTimeout(120);
  // Tunggu respons pencarian yang sebenarnya (bukan jeda tetap 1,8 detik).
  const respCari = page
    .waitForResponse((r) => { try { const t = r.request().resourceType(); return t === 'fetch' || t === 'xhr'; } catch (_) { return false; } }, { timeout: 2500 })
    .catch(() => null);
  await input.evaluate((el) => {
    el.focus();
    const p = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    ['keydown', 'keypress', 'keyup'].forEach((n) => el.dispatchEvent(new KeyboardEvent(n, p)));
  }).catch(() => {});
  await respCari;
  await page.waitForTimeout(150);
  await tungguTabelStabil(page, { minMs: 200, maxMs: 3000, maksBaris: 1 });
  console.log('✓ Tiket dicari.');
  return true;
}

module.exports = { cariPasienTiket };

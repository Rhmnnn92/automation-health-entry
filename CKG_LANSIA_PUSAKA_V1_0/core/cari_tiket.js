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

  // Penting: teks "Nomor Tiket" juga ada di HEADER TABEL, jadi pemicu jenis pencarian harus dicari
  // di luar tabel dan paling dekat dengan kolom pencarian.
  const tandai = (atribut, tanpaPemicu) => page.evaluate(({ atribut, tanpaPemicu }) => {
    const NAMA = ['nama', 'nik', 'nomor tiket'];
    const rapi = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
    document.querySelectorAll('[' + atribut + ']').forEach((e) => e.removeAttribute(atribut));
    const inputs = [...document.querySelectorAll('input')].filter((i) => {
      const r = i.getBoundingClientRect();
      const t = (i.getAttribute('type') || 'text').toLowerCase();
      return r.width > 0 && r.height > 0 && (t === 'text' || t === 'search') && !i.closest('table');
    });
    const ref = inputs[inputs.length - 1];
    const rr = ref ? ref.getBoundingClientRect() : { left: 0, top: 0 };
    const kand = [...document.querySelectorAll('body *')].filter((e) => {
      if (e.closest('table, thead, th, [role="table"], [role="columnheader"]')) return false;
      if (e.children.length > 0 && [...e.children].some((c) => rapi(c.textContent) === rapi(e.textContent))) return false;
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      if (!NAMA.includes(rapi(e.textContent))) return false;
      if (tanpaPemicu && e.hasAttribute('data-bot-jenis')) return false;
      return true;
    });
    if (!kand.length) return null;
    kand.sort((x, y) => {
      const a = x.getBoundingClientRect(), b = y.getBoundingClientRect();
      const da = Math.abs(a.top - rr.top) * 3 + Math.abs(rr.left - a.left);
      const db = Math.abs(b.top - rr.top) * 3 + Math.abs(rr.left - b.left);
      return da - db;
    });
    const pilih = kand[0];
    pilih.setAttribute(atribut, '1');
    return rapi(pilih.textContent);
  }, { atribut, tanpaPemicu });

  let teksAktif = await tandai('data-bot-jenis', false);
  let aktif = teksAktif === 'nomor tiket';
  for (let pct = 0; pct < 3 && !aktif; pct++) {
    if (pct > 0) { await page.waitForTimeout(1200); teksAktif = await tandai('data-bot-jenis', false); aktif = teksAktif === 'nomor tiket'; if (aktif) break; }
    if (!teksAktif) continue;
    const pemicu = page.locator('[data-bot-jenis="1"]').first();
    await klikDom(pemicu);
    await page.waitForTimeout(400);
    // opsi daftar: elemen "Nomor Tiket" di luar tabel selain pemicu
    const opsi = await page.evaluate(() => {
      const rapi = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
      document.querySelectorAll('[data-bot-opsi]').forEach((e) => e.removeAttribute('data-bot-opsi'));
      const kand = [...document.querySelectorAll('body *')].filter((e) => {
        if (e.closest('table, thead, th, [role="table"], [role="columnheader"]')) return false;
        if (e.hasAttribute('data-bot-jenis')) return false;
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && rapi(e.textContent) === 'nomor tiket' && [...e.children].every((c) => rapi(c.textContent) !== 'nomor tiket');
      });
      if (!kand.length) return false;
      kand[kand.length - 1].setAttribute('data-bot-opsi', '1');
      return true;
    });
    if (opsi) {
      const o = page.locator('[data-bot-opsi="1"]').first();
      if (!(await klikDom(o))) await o.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(500);
    }
    await page.keyboard.press('Escape').catch(() => {});
    teksAktif = await tandai('data-bot-jenis', false);
    aktif = teksAktif === 'nomor tiket';
  }
  if (!aktif) { console.log('❌ Jenis pencarian "Nomor Tiket" tidak dapat dipilih (terbaca: ' + teksAktif + ').'); return false; }
  console.log('✓ Jenis pencarian: Nomor Tiket.');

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

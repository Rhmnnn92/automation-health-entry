function norm(v) {
  return String(v ?? '').trim().replace(/\s+/g, ' ');
}

function ambilAlias(row, aliases) {
  if (!row || typeof row !== 'object') return '';
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const target = alias.toLowerCase().replace(/[^a-z0-9]/g, '');
    const match = entries.find(([k]) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '') === target);
    if (match && norm(match[1])) return norm(match[1]);
  }
  return '';
}

function bersihkanPrefix(value, type) {
  let v = norm(value);
  const patterns = {
    provinsi: /^(provinsi|prov\.)\s*/i,
    kabupaten: /^(kabupaten\/kota|kabupaten kota|kab\/kota|kabupaten|kab\.|kota)\s*/i,
    kecamatan: /^(kecamatan|kec\.)\s*/i,
    desa: /^(kelurahan\/desa|desa\/kelurahan|kelurahan|desa|kel\.)\s*/i,
    kampung: /^(kampung|kp\.|dusun)\s*/i
  };
  if (patterns[type]) v = v.replace(patterns[type], '').trim();
  return v;
}

function pecahAlamatGabungan(value) {
  const text = norm(value);
  if (!text) return {};
  const parts = text.split(/\s*,\s*|\s*;\s*|\s*\|\s*/).map(norm).filter(Boolean);
  const result = {};

  for (const p of parts) {
    if (/^(provinsi|prov\.)/i.test(p)) result.provinsi = bersihkanPrefix(p, 'provinsi');
    else if (/^(kabupaten\/kota|kabupaten kota|kab\/kota|kabupaten|kab\.|kota)/i.test(p)) result.kabupaten = p;
    else if (/^(kecamatan|kec\.)/i.test(p)) result.kecamatan = bersihkanPrefix(p, 'kecamatan');
    else if (/^(kelurahan\/desa|desa\/kelurahan|kelurahan|desa|kel\.)/i.test(p)) result.desa = bersihkanPrefix(p, 'desa');
    else if (/^(kampung|kp\.|dusun)/i.test(p)) result.kampung = p;
  }

  // Banyak file menulis: JAWA BARAT, KAB. TASIKMALAYA, PAGERAGEUNG, NANGGEWER.
  if (!result.provinsi && parts[0] && /jawa|banten|sumatera|sulawesi|kalimantan|papua|bali|maluku|aceh|yogyakarta|jakarta/i.test(parts[0])) {
    result.provinsi = parts[0];
  }
  if (!result.kabupaten && parts[1]) result.kabupaten = parts[1];
  if (!result.kecamatan && parts[2]) result.kecamatan = parts[2];
  if (!result.desa && parts[3]) result.desa = parts[3];
  return result;
}

function ambilKomponenAlamat(patient) {
  const row = patient && patient.rawRow || {};
  const gabungan = pecahAlamatGabungan(
    ambilAlias(row, ['Alamat Domisili', 'Alamat', 'Domisili']) || patient.alamatDomisili || ''
  );

  const provinsi = ambilAlias(row, ['Provinsi', 'Provinsi Domisili', 'Alamat Provinsi']) || gabungan.provinsi || '';
  const kabupaten = ambilAlias(row, ['Kabupaten/Kota', 'Kabupaten Kota', 'Kab/Kota', 'Kabupaten', 'Kota', 'Kabupaten Domisili']) || gabungan.kabupaten || '';
  const kecamatan = ambilAlias(row, ['Kecamatan', 'Kecamatan Domisili']) || gabungan.kecamatan || '';
  const desa = ambilAlias(row, ['Kelurahan/Desa', 'Desa/Kelurahan', 'Desa', 'Kelurahan', 'Desa Domisili']) || gabungan.desa || '';
  const kampung = ambilAlias(row, ['Kampung', 'Kp', 'Dusun', 'Kampung/Dusun']) || gabungan.kampung || '';
  const detail = ambilAlias(row, ['Detail Alamat Domisili', 'Detail Alamat', 'Alamat Detail']) || '';

  return {
    provinsi: norm(provinsi),
    kabupaten: norm(kabupaten),
    kecamatan: norm(kecamatan),
    desa: norm(desa),
    kampung: norm(kampung),
    detail: norm(detail)
  };
}

function buatDetailAlamat(komponen) {
  if (norm(komponen.detail)) return norm(komponen.detail);
  const parts = [];
  if (norm(komponen.kampung)) parts.push(norm(komponen.kampung));
  if (norm(komponen.desa)) parts.push(`Desa ${bersihkanPrefix(komponen.desa, 'desa')}`);
  if (norm(komponen.kecamatan)) parts.push(`Kec. ${bersihkanPrefix(komponen.kecamatan, 'kecamatan')}`);
  if (norm(komponen.kabupaten)) {
    let kab = norm(komponen.kabupaten);
    if (!/^(kab\.|kabupaten|kota)/i.test(kab)) kab = `Kab. ${kab}`;
    parts.push(kab);
  }
  return parts.join(' ');
}

async function modalAktif(page, titleRegex = null) {
  if (titleRegex) {
    const title = page.getByText(titleRegex).last();
    if (await title.isVisible({ timeout: 1000 }).catch(() => false)) {
      for (const xp of [
        'xpath=ancestor::*[@role="dialog"][1]',
        'xpath=ancestor::div[contains(@class,"modal")][1]',
        'xpath=ancestor::div[contains(@class,"fixed")][1]',
        'xpath=ancestor::div[1]'
      ]) {
        const scope = title.locator(xp).first();
        if ((await scope.count().catch(() => 0)) && await scope.isVisible({ timeout: 200 }).catch(() => false)) return scope;
      }
    }
  }
  const dialogs = page.locator('[role="dialog"], div[class*="modal"], div.fixed');
  const count = await dialogs.count().catch(() => 0);
  for (let i = count - 1; i >= 0; i--) {
    const d = dialogs.nth(i);
    if (await d.isVisible({ timeout: 100 }).catch(() => false)) return d;
  }
  return page.locator('body');
}

async function isiSearchModal(page, scope, value) {
  const inputs = scope.locator('input[type="search"], input[type="text"], input:not([type])');
  const count = await inputs.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const input = inputs.nth(i);
    try {
      if (!(await input.isVisible({ timeout: 100 }))) continue;
      const ph = (await input.getAttribute('placeholder')) || '';
      if (/nik|nama lengkap|whatsapp|detail alamat/i.test(ph)) continue;
      await input.fill('');
      await input.fill(value);
      await input.dispatchEvent('input').catch(() => {});
      await page.waitForTimeout(450);
      return true;
    } catch (_) {}
  }
  return false;
}

async function klikHasilExact(page, scope, value) {
  const target = norm(value);
  const re = new RegExp(`^${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  const locs = [
    scope.getByText(re).last(),
    scope.locator('li, button, [role="option"], div, span').filter({ hasText: re }).last()
  ];
  for (const loc of locs) {
    if (await loc.isVisible({ timeout: 900 }).catch(() => false)) {
      // v0.2.27: bukti nyata (exception "Element is outside of the
      // viewport" 2x identik, kasus alamat provinsi "Jawa Barat") —
      // klik di sini sebelumnya TIDAK dibungkus try/catch, jadi kalau
      // elemen ini kebetulan salinan tersembunyi/tidak bisa di-scroll
      // ke area terlihat (selector getByText/filter bisa kena elemen
      // bersarang duplikat, bukan cuma satu opsi yang benar2 terlihat),
      // exception-nya menjalar ke atas dan MEMBATALKAN SELURUH PROSES
      // PASIEN itu. Sekarang: kalau klik gagal, coba lokator
      // berikutnya alih-alih menjalarkan exception.
      try {
        await loc.click({ force: true });
        await page.waitForTimeout(450);
        return true;
      } catch (_) {}
    }
  }
  return false;
}

async function pilihSatuTahapAlamat(page, value, titleRegex) {
  if (!norm(value)) return false;
  const scope = await modalAktif(page, titleRegex);
  await isiSearchModal(page, scope, value);
  if (await klikHasilExact(page, scope, value)) return true;

  // Kabupaten sering di data "Tasikmalaya", sementara UI "Kab. Tasikmalaya".
  const stripped = norm(value).replace(/^(kab\.|kabupaten|kota|kec\.|kecamatan|desa|kelurahan)\s*/i, '');
  const candidates = scope.locator('li, button, [role="option"], div, span').filter({ hasText: new RegExp(stripped, 'i') });
  const count = await candidates.count().catch(() => 0);
  for (let i = count - 1; i >= 0; i--) {
    const c = candidates.nth(i);
    if (!(await c.isVisible({ timeout: 100 }).catch(() => false))) continue;
    const txt = norm(await c.innerText().catch(() => ''));
    if (!txt || txt.length > 80 || !new RegExp(`\\b${stripped.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(txt)) continue;
    // v0.2.27: sama seperti di klikHasilExact di atas — selector selebar
    // ini ('li, button, [role="option"], div, span') bisa kena elemen
    // bersarang (mis. <div> pembungkus berisi <span> teks di dalamnya,
    // keduanya sama2 "match"), dan salah satunya bisa jadi salinan yang
    // secara teknis "visible" tapi tidak pernah bisa di-scroll ke area
    // yang benar2 terlihat (overflow:hidden dengan tinggi tetap) —
    // klik ke situ melempar "Element is outside of the viewport".
    // JANGAN biarkan itu membatalkan seluruh pasien — coba kandidat
    // lain dulu.
    try {
      await c.click({ force: true });
      await page.waitForTimeout(450);
      return true;
    } catch (_) { continue; }
  }
  return false;
}

async function pilihAlamatHierarkis(page, komponen) {
  const wajib = ['provinsi', 'kabupaten', 'kecamatan', 'desa'];
  const kurang = wajib.filter(k => !norm(komponen[k]));
  if (kurang.length) {
    return { ok: false, code: 'DATA_ALAMAT_TIDAK_LENGKAP', kurang };
  }

  const stages = [
    ['provinsi', /Pilih\s+Provinsi|Provinsi/i],
    ['kabupaten', /Pilih\s+Kabupaten|Kabupaten\/Kota|Kabupaten Kota/i],
    ['kecamatan', /Pilih\s+Kecamatan|Kecamatan/i],
    ['desa', /Pilih\s+(Kelurahan|Desa)|Kelurahan\/Desa|Desa\/Kelurahan/i]
  ];

  for (const [key, title] of stages) {
    console.log(`Memilih alamat ${key}: ${komponen[key]}`);
    let berhasil = false;
    // v0.2.10: bukti nyata — kegagalan di tahap ini SANGAT jarang (1 dari
    // puluhan kali nilai yang SAMA berhasil di run yang sama), pola khas
    // gangguan sesaat (render/timing), bukan soal data. Fungsi ini
    // sebelumnya 1x percobaan tanpa retry sama sekali — tambah retry
    // ringan sebelum benar-benar menyerah.
    for (let percobaan = 1; percobaan <= 3 && !berhasil; percobaan++) {
      berhasil = await pilihSatuTahapAlamat(page, komponen[key], title);
      if (!berhasil && percobaan < 3) await page.waitForTimeout(500 * percobaan);
    }
    if (!berhasil) {
      return { ok: false, code: `ALAMAT_${key.toUpperCase()}_GAGAL`, value: komponen[key] };
    }
  }
  return { ok: true };
}

module.exports = {
  norm,
  ambilAlias,
  bersihkanPrefix,
  pecahAlamatGabungan,
  ambilKomponenAlamat,
  buatDetailAlamat,
  modalAktif,
  pilihAlamatHierarkis
};

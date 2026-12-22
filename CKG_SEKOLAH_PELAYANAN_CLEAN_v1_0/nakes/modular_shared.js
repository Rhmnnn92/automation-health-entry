// =====================================================
// SHARED - PELAYANAN OLEH NAKES
// PATCH 3:
// - Klik Input Data dibuat NON-BLOCKING.
// - Hindari Locator.click() menunggu navigasi sampai timeout.
// - Prioritas DOM click -> mouse native -> dispatch event.
// =====================================================

// Layar "Memuat data.." menutup seluruh halaman: jangan mencari/mengklik sebelum hilang.
async function tungguOverlayHilang(page, maxMs = 20000) {
  const mulai = Date.now();
  while (Date.now() - mulai < maxMs) {
    const ada = await page.getByText(/Memuat data/i).first().isVisible({ timeout: 150 }).catch(() => false);
    if (!ada) return true;
    await page.waitForTimeout(250).catch(() => {});
  }
  console.log('⚠ Layar "Memuat data.." masih terlihat setelah ' + Math.round(maxMs / 1000) + ' dtk. Lanjut.');
  return false;
}

async function tungguDetailNakesSiap(page) {
  // Sesi habis: halaman sudah di login -> jangan menunggu 30 dtk per layanan; gagal cepat supaya jalur
  // kembali ke penjaga sesi (menunggu login ulang) lalu mengulang siswa ini.
  if (globalThis.__pbSesiHabis) { page.__sesiHabis = true; return false; }
  if (/\/auth\/login/i.test(page.url())) {
    console.log('⚠ Sesi SATUSEHAT habis (halaman login) — Nakes dihentikan, menunggu login ulang.');
    page.__sesiHabis = true;
    return false;
  }
  try { await require('../shared/form').pulihkanHalamanRusak(page, 'detail pemeriksaan'); } catch (_) {}
  await page
    .waitForURL(/detail-pemeriksaan/i, { timeout: 15000 })
    .catch(() => {});

  await page
    .getByText(/Pelayanan oleh Nakes/i)
    .first()
    .waitFor({ state: 'visible', timeout: 15000 })
    .catch(() => {});

  await page.waitForTimeout(250);

  return /detail-pemeriksaan/i.test(page.url());
}

// =====================================================
// PATCH 10 - BARIS LAYANAN PALING SPESIFIK
//
// Masalah:
// getByText(...).first() kadang memilih container teks yang
// terlalu lebar sehingga satu "row" ikut memuat layanan tetangga.
// Akibatnya status Ya/Tidak dapat terbaca ganda dan menjadi UNKNOWN.
//
// Solusi:
// - scan semua kandidat teks layanan yang terlihat;
// - cari ancestor TERDEKAT yang hanya memiliki SATU leaf "Input Data";
// - pilih container dengan teks paling pendek/spesifik;
// - fallback tetap tersedia kalau struktur SATUSEHAT berubah.
// =====================================================

// Daftar layanan Nakes kadang belum selesai dimuat: jangan langsung menyimpulkan "tidak tampil".
async function cariBarisLayananNakes(page, polaNamaLayanan) {
  if (/\/auth\/login/i.test(page.url())) { page.__sesiHabis = true; return null; }
  await tungguOverlayHilang(page);
  let row = await cariBarisLayananNakesSekali(page, polaNamaLayanan, true);
  // Baris Nakes dimuat lazy mengikuti posisi scroll: sapu ke bawah bertahap (jauh lebih cepat daripada menunggu).
  if (!row) {
    await page.mouse.move(640, 450).catch(() => {});
    for (let langkah = 0; !row && langkah < 8; langkah++) {
      await page.mouse.wheel(0, 600).catch(() => {});
      await page.waitForTimeout(250).catch(() => {});
      row = await cariBarisLayananNakesSekali(page, polaNamaLayanan, true);
    }
    if (!row) {
      await page.mouse.wheel(0, -6000).catch(() => {});
      await page.waitForTimeout(300).catch(() => {});
    }
  }
  for (let ulang = 0; !row && ulang < 2; ulang++) {
    await page.waitForTimeout(1500).catch(() => {});
    await tungguOverlayHilang(page);
    row = await cariBarisLayananNakesSekali(page, polaNamaLayanan, ulang === 1 ? false : true);
  }
  // Halaman detail KOSONG (data gagal dimuat: "Gagal memproses data", NIK "(Belum Diketahui)", Jumlah (0/0)):
  // muat ulang & coba lagi. Jangan menyimpulkan layanan "tidak tampil" dari halaman kosong.
  page.__detailKosong = false;
  for (let muat = 1; !row && muat <= 3 && (await detailKosong(page)); muat++) {
    console.log(`↻ Halaman detail kosong (data belum termuat). Muat ulang ${muat}/3...`);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2500).catch(() => {});
    await tungguOverlayHilang(page, 25000);
    row = await cariBarisLayananNakesSekali(page, polaNamaLayanan, true);
    if (!row) {
      for (let langkah = 0; !row && langkah < 6; langkah++) {
        await page.mouse.wheel(0, 600).catch(() => {});
        await page.waitForTimeout(250).catch(() => {});
        row = await cariBarisLayananNakesSekali(page, polaNamaLayanan, true);
      }
      await page.mouse.wheel(0, -6000).catch(() => {});
    }
  }
  if (!row && (await detailKosong(page))) page.__detailKosong = true;
  return row;
}

async function detailKosong(page) {
  const nol = await page.getByText(/\(\s*0\s*\/\s*0\s*\)/).first().isVisible({ timeout: 300 }).catch(() => false);
  if (!nol) return false;
  const adaInput = await page.getByText(/^\s*Input Data\s*$/i).first().isVisible({ timeout: 300 }).catch(() => false);
  return !adaInput;
}

async function cariBarisLayananNakesSekali(page, polaNamaLayanan, diam = false) {
  if (!(await tungguDetailNakesSiap(page))) {
    console.log('❌ Halaman detail pemeriksaan Nakes belum siap.');
    return null;
  }

  const semuaNama = page.getByText(
    polaNamaLayanan,
    { exact: false }
  );

  const jumlahNama = await semuaNama
    .count()
    .catch(() => 0);

  let rowTerbaik = null;
  let teksTerbaik = '';
  let panjangTerbaik = Infinity;

  for (let i = 0; i < jumlahNama; i++) {
    const nama = semuaNama.nth(i);

    const terlihat = await nama
      .isVisible({ timeout: 350 })
      .catch(() => false);

    if (!terlihat) {
      continue;
    }

    const rowSpesifik = nama.locator(
      'xpath=ancestor::*[' +
        'count(.//*[' +
          'normalize-space(.)="Input Data" and ' +
          'not(.//*[normalize-space(.)="Input Data"])' +
        '])=1' +
      '][1]'
    );

    if ((await rowSpesifik.count().catch(() => 0)) < 1) {
      continue;
    }

    const row = rowSpesifik.first();

    const rowTerlihat = await row
      .isVisible({ timeout: 350 })
      .catch(() => false);

    if (!rowTerlihat) {
      continue;
    }

    const teksRow = String(
      await row.innerText({ timeout: 1500 }).catch(() => '')
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (!teksRow) {
      continue;
    }

    if (teksRow.length < panjangTerbaik) {
      rowTerbaik = row;
      teksTerbaik = teksRow;
      panjangTerbaik = teksRow.length;
    }
  }

  if (rowTerbaik) {
    console.log(
      `✓ Baris Nakes spesifik ditemukan: "${teksTerbaik.slice(0, 180)}"`
    );

    return rowTerbaik;
  }

  let namaTerbaik = null;
  let panjangNamaTerbaik = Infinity;

  for (let i = 0; i < jumlahNama; i++) {
    const nama = semuaNama.nth(i);

    const terlihat = await nama
      .isVisible({ timeout: 300 })
      .catch(() => false);

    if (!terlihat) {
      continue;
    }

    const teksNama = String(
      await nama.innerText({ timeout: 1500 }).catch(() => '')
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (
      teksNama &&
      teksNama.length < panjangNamaTerbaik
    ) {
      namaTerbaik = nama;
      panjangNamaTerbaik = teksNama.length;
    }
  }

  if (!namaTerbaik) {
    if (!diam) console.log(
      `❌ Layanan Nakes tidak ditemukan: ${polaNamaLayanan}`
    );

    return null;
  }

  const containerDenganInput = namaTerbaik.locator(
    'xpath=ancestor::*[' +
      './/*[normalize-space(.)="Input Data"]' +
    '][1]'
  );

  if (
    (await containerDenganInput.count().catch(() => 0)) > 0
  ) {
    console.log(
      '⚠ Memakai fallback ancestor Input Data karena row spesifik tidak ditemukan.'
    );

    return containerDenganInput.first();
  }

  const tr = namaTerbaik.locator(
    'xpath=ancestor::tr[1]'
  );

  if ((await tr.count().catch(() => 0)) > 0) {
    console.log(
      '⚠ Memakai fallback <tr> untuk layanan Nakes.'
    );

    return tr.first();
  }

  console.log(
    '⚠ Memakai parent langsung sebagai fallback terakhir.'
  );

  return namaTerbaik
    .locator('xpath=parent::*')
    .first();
}

// =====================================================
// PATCH 4:
// - Deteksi form Nakes dibuat FRAME-AWARE. Beberapa modul
//   Nakes bisa saja dirender di dalam iframe, bukan hanya
//   di main frame page.
// - Ditambah fallback generik: kalau jumlah elemen input
//   di seluruh page+frame bertambah setelah klik, itu
//   dianggap tanda kuat form baru terbuka, walau label
//   teksnya tidak persis cocok pola regex yang ada.
// =====================================================

async function hitungElemenInputAktif(page) {
  let total = 0;

  for (const frame of page.frames()) {
    try {
      const jumlah = await frame
        .locator(
          'input:not([type="hidden"]), select, textarea, [role="combobox"], [role="textbox"]'
        )
        .count()
        .catch(() => 0);

      total += jumlah;
    } catch (_) {}
  }

  return total;
}

async function adaFormStateNakes(page, urlAwal, jumlahInputAwal) {
  const urlSekarang = page.url();

  if (urlSekarang && urlSekarang !== urlAwal) {
    return true;
  }

  const dialogSelector = [
    '[role="dialog"]',
    '[aria-modal="true"]',
    '.modal',
    '.ant-modal',
    '.ant-drawer',
    '.drawer'
  ].join(',');

  for (const frame of page.frames()) {
    try {
      const dialogs = frame.locator(dialogSelector);
      const jumlahDialog = await dialogs.count().catch(() => 0);

      for (let i = 0; i < jumlahDialog; i++) {
        const visible = await dialogs
          .nth(i)
          .isVisible()
          .catch(() => false);

        if (visible) {
          return true;
        }
      }
    } catch (_) {}
  }

  const indikatorForm = [
    /berat\s*badan/i,
    /tinggi\s*badan/i,
    /lingkar\s*perut/i
  ];

  let ketemu = 0;

  for (const frame of page.frames()) {
    for (const pola of indikatorForm) {
      try {
        const terlihat = await frame
          .getByText(pola, { exact: false })
          .first()
          .isVisible({ timeout: 250 })
          .catch(() => false);

        if (terlihat) {
          ketemu++;
        }
      } catch (_) {}
    }
  }

  if (ketemu >= 2) {
    return true;
  }

  for (const frame of page.frames()) {
    try {
      const tombolAkhir = await frame
        .getByRole('button', { name: /^(Kirim|Simpan)$/i })
        .first()
        .isVisible({ timeout: 250 })
        .catch(() => false);

      if (tombolAkhir) {
        return true;
      }
    } catch (_) {}
  }

  if (typeof jumlahInputAwal === 'number') {
    const jumlahSekarang = await hitungElemenInputAktif(page);

    if (jumlahSekarang > jumlahInputAwal) {
      console.log(
        `✓ Elemen input bertambah (${jumlahInputAwal} → ${jumlahSekarang}), form kemungkinan terbuka.`
      );

      return true;
    }
  }

  return false;
}

async function cekPopupBaru(context, pagesSebelum) {
  const sesudah = context.pages();

  if (sesudah.length > pagesSebelum.length) {
    const p = sesudah[sesudah.length - 1];

    await p
      .waitForLoadState('domcontentloaded', { timeout: 7000 })
      .catch(() => {});

    return p;
  }

  return null;
}

async function tungguPerubahanForm(
  page,
  urlAwal,
  pagesSebelum,
  ms = 6000,
  jumlahInputAwal
) {
  const context = page.context();
  const mulai = Date.now();

  while (Date.now() - mulai < ms) {
    const popup = await cekPopupBaru(context, pagesSebelum);

    if (popup) {
      return popup;
    }

    if (await adaFormStateNakes(page, urlAwal, jumlahInputAwal)) {
      return page;
    }

    await page.waitForTimeout(300);
  }

  return null;
}

async function cariTargetKlikSebenarnya(teksLocator) {
  const hasil = await teksLocator
    .evaluate(el => {
      const daftar = [];
      let node = el;

      for (let depth = 0; node && depth <= 10; depth++, node = node.parentElement) {
        const tag = String(node.tagName || '').toUpperCase();
        const role = String(node.getAttribute?.('role') || '').toLowerCase();
        const href = node.getAttribute?.('href') || null;
        const tabindexRaw = node.getAttribute?.('tabindex');
        const tabindex = tabindexRaw === null ? null : Number(tabindexRaw);
        const onclickAttr = node.getAttribute?.('onclick');
        const onclickProp = typeof node.onclick === 'function';

        let reactOnClick = false;
        try {
          for (const key of Object.keys(node)) {
            if (
              key.startsWith('__reactProps$') ||
              key.startsWith('__reactEventHandlers$')
            ) {
              const props = node[key];
              if (props && typeof props.onClick === 'function') {
                reactOnClick = true;
                break;
              }
            }
          }
        } catch (_) {}

        let cursor = '';
        try {
          cursor = window.getComputedStyle(node).cursor || '';
        } catch (_) {}

        const className =
          typeof node.className === 'string'
            ? node.className
            : '';

        let skor = 0;
        const alasan = [];

        if (tag === 'BUTTON') {
          skor += 100;
          alasan.push('BUTTON');
        }

        if (tag === 'A' && href) {
          skor += 95;
          alasan.push('A[href]');
        }

        if (role === 'button' || role === 'link') {
          skor += 90;
          alasan.push(`role=${role}`);
        }

        if (onclickAttr || onclickProp) {
          skor += 85;
          alasan.push('onclick');
        }

        if (reactOnClick) {
          skor += 82;
          alasan.push('React onClick');
        }

        if (Number.isFinite(tabindex) && tabindex >= 0) {
          skor += 70;
          alasan.push(`tabindex=${tabindex}`);
        }

        if (cursor === 'pointer') {
          skor += 60;
          alasan.push('cursor:pointer');
        }

        if (/\bcursor-pointer\b/i.test(className)) {
          skor += 55;
          alasan.push('class cursor-pointer');
        }

        if (skor > 0) {
          skor += Math.max(0, 15 - depth);
        }

        daftar.push({
          depth,
          tag,
          role: role || null,
          href,
          tabindex,
          cursor,
          reactOnClick,
          onclick: Boolean(onclickAttr || onclickProp),
          skor,
          alasan,
          text: String(node.innerText || node.textContent || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 120)
        });
      }

      const kandidat =
        daftar
          .filter(x => x.skor > 0)
          .sort((a, b) => b.skor - a.skor || a.depth - b.depth)[0] || null;

      return { kandidat, daftar };
    })
    .catch(() => null);

  if (!hasil) {
    console.log('⚠ Gagal membaca ancestor Input Data. Memakai elemen teks asli.');
    return { locator: teksLocator, info: null };
  }

  console.log('Diagnostik ancestor Input Data:');

  for (const item of hasil.daftar) {
    console.log(`  depth ${item.depth}:`, {
      tag: item.tag,
      role: item.role,
      href: item.href,
      tabindex: item.tabindex,
      cursor: item.cursor,
      reactOnClick: item.reactOnClick,
      onclick: item.onclick,
      skor: item.skor,
      alasan: item.alasan,
      text: item.text
    });
  }

  if (!hasil.kandidat) {
    console.log('⚠ Tidak ada ancestor clickable yang kuat. Memakai elemen teks asli.');
    return { locator: teksLocator, info: null };
  }

  const depth = hasil.kandidat.depth;

  const locator =
    depth === 0
      ? teksLocator
      : teksLocator.locator(`xpath=ancestor::*[${depth}]`).first();

  console.log('✓ Target klik sebenarnya dipilih:', hasil.kandidat);

  return {
    locator,
    info: hasil.kandidat
  };
}

async function klikTargetDanTunggu(page, target, urlAwal) {
  const context = page.context();
  const pagesSebelum = context.pages();

  await target
    .scrollIntoViewIfNeeded()
    .catch(() => {});

  const infoTarget = await target
    .evaluate(el => ({
      tag: el.tagName,
      href: el.getAttribute('href'),
      role: el.getAttribute('role'),
      text: (el.innerText || el.textContent || '').trim()
    }))
    .catch(() => null);

  console.log('Info tombol Input Data:', infoTarget);

  const jumlahInputAwal = await hitungElemenInputAktif(page);

  console.log(
    'Jumlah elemen input sebelum klik:',
    jumlahInputAwal
  );

  const domKlik = await target
    .evaluate(el => {
      el.click();
      return true;
    })
    .catch(() => false);

  if (domKlik) {
    console.log('✓ DOM click Input Data dikirim.');

    const hasil = await tungguPerubahanForm(
      page,
      urlAwal,
      pagesSebelum,
      6000,
      jumlahInputAwal
    );

    if (hasil) {
      return hasil;
    }
  }

  const box = await target
    .boundingBox()
    .catch(() => null);

  if (box) {
    console.log('Mencoba mouse native Input Data...');

    await page.mouse.click(
      box.x + box.width / 2,
      box.y + box.height / 2
    );

    const hasil = await tungguPerubahanForm(
      page,
      urlAwal,
      pagesSebelum,
      5000,
      jumlahInputAwal
    );

    if (hasil) {
      return hasil;
    }
  }

  console.log('Mencoba dispatch event Input Data...');

  const dispatchOk = await target
    .evaluate(el => {
      const opts = {
        bubbles: true,
        cancelable: true,
        view: window
      };

      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.dispatchEvent(new MouseEvent('click', opts));

      return true;
    })
    .catch(() => false);

  if (dispatchOk) {
    const hasil = await tungguPerubahanForm(
      page,
      urlAwal,
      pagesSebelum,
      5000,
      jumlahInputAwal
    );

    if (hasil) {
      return hasil;
    }
  }

  console.log('Mencoba Playwright click non-blocking...');

  await target
    .click({
      force: true,
      timeout: 2500,
      noWaitAfter: true
    })
    .catch(() => {});

  return await tungguPerubahanForm(
    page,
    urlAwal,
    pagesSebelum,
    5000,
    jumlahInputAwal
  );
}

// =====================================================
// PATCH 5:
// - Deteksi listener klik ASLI lewat Chrome DevTools
//   Protocol (DOMDebugger.getEventListeners), bukan cuma
//   menebak dari atribut onclick / props React / cursor.
// =====================================================

async function tandaiRantaiUntukCDP(elLocator, maxDepth) {
  const attr = 'data-bot-cdp-' + Date.now() + '-' + Math.floor(Math.random() * 1e6);

  const jumlah = await elLocator
    .evaluate((el, cfg) => {
      let node = el;
      let n = 0;

      for (; node && n <= cfg.maxDepth; n++, node = node.parentElement) {
        node.setAttribute(cfg.attr, String(n));
      }

      return n;
    }, { attr, maxDepth })
    .catch(() => 0);

  return { attr, jumlah };
}

async function bersihkanMarkerCDP(elLocator, attr, maxDepth) {
  await elLocator
    .evaluate((el, cfg) => {
      let node = el;

      for (let n = 0; node && n <= cfg.maxDepth; n++, node = node.parentElement) {
        node.removeAttribute(cfg.attr);
      }

      return true;
    }, { attr, maxDepth })
    .catch(() => {});
}

async function ambilListenerAsli(client, rootNodeId, selector) {
  try {
    const { nodeId } = await client.send('DOM.querySelector', {
      nodeId: rootNodeId,
      selector
    });

    if (!nodeId) return [];

    const { object } = await client.send('DOM.resolveNode', { nodeId });

    if (!object || !object.objectId) return [];

    const { listeners } = await client
      .send('DOMDebugger.getEventListeners', { objectId: object.objectId })
      .catch(() => ({ listeners: [] }));

    return listeners || [];
  } catch (_) {
    return [];
  }
}

const TIPE_EVENT_KLIK = [
  'click',
  'pointerdown',
  'pointerup',
  'mousedown',
  'mouseup'
];

async function cariTargetKlikViaCDP(page, elLocator, maxDepth = 10) {
  let client = null;

  try {
    client = await page.context().newCDPSession(page);
    await client.send('DOM.enable');
  } catch (err) {
    console.log(
      '⚠ CDP session tidak tersedia (browser bukan Chromium / gagal attach):',
      err && err.message
    );
    return { locator: null, info: null, semua: [] };
  }

  const { attr, jumlah } = await tandaiRantaiUntukCDP(elLocator, maxDepth);

  if (!jumlah) {
    console.log('⚠ Gagal menandai rantai ancestor untuk CDP.');
    await client.detach().catch(() => {});
    return { locator: null, info: null, semua: [] };
  }

  const hasilPerDepth = [];

  try {
    const { root } = await client.send('DOM.getDocument', { depth: -1, pierce: true });

    for (let depth = 0; depth < jumlah; depth++) {
      const listeners = await ambilListenerAsli(
        client,
        root.nodeId,
        `[${attr}="${depth}"]`
      );

      const relevan = listeners.filter(l => TIPE_EVENT_KLIK.includes(l.type));

      hasilPerDepth.push({
        depth,
        jumlahListener: relevan.length,
        tipe: relevan.map(l => l.type)
      });
    }
  } catch (err) {
    console.log('⚠ CDP getEventListeners gagal:', err && err.message);
  } finally {
    await bersihkanMarkerCDP(elLocator, attr, maxDepth);
    await client.detach().catch(() => {});
  }

  console.log('Diagnostik CDP getEventListeners (listener klik ASLI per ancestor):');

  for (const item of hasilPerDepth) {
    console.log(
      `  depth ${item.depth}: jumlah listener klik/pointer/mouse = ${item.jumlahListener}`,
      item.tipe
    );
  }

  const kandidat = hasilPerDepth
    .filter(x => x.jumlahListener > 0)
    .sort((a, b) => a.depth - b.depth)[0];

  if (!kandidat) {
    console.log(
      '⚠ CDP tidak menemukan SATU PUN listener klik/pointer/mouse asli di rantai ancestor ini.'
    );
    return { locator: null, info: null, semua: hasilPerDepth };
  }

  console.log(
    `✓ CDP menemukan listener klik ASLI pada depth ${kandidat.depth} (${kandidat.tipe.join(', ')}).`
  );

  const locator =
    kandidat.depth === 0
      ? elLocator
      : elLocator.locator(`xpath=ancestor::*[${kandidat.depth}]`).first();

  return { locator, info: kandidat, semua: hasilPerDepth };
}

async function cekTeksTertutupOverlay(target, cx, cy) {
  return target
    .evaluate((el, coords) => {
      const [x, y] = coords;
      const top = document.elementFromPoint(x, y);

      if (!top) {
        return {
          tertutup: true,
          alasan: 'elementFromPoint mengembalikan null',
          topTag: null,
          topClass: null,
          topText: null
        };
      }

      const sama = top === el;
      const topDidalamEl = el.contains(top);
      const elDidalamTop = top.contains(el);

      return {
        tertutup: !(sama || topDidalamEl || elDidalamTop),
        topTag: top.tagName,
        topClass: typeof top.className === 'string' ? top.className : '',
        topText: (top.innerText || top.textContent || '').trim().slice(0, 80)
      };
    }, [cx, cy])
    .catch(() => null);
}

async function cariListenerPadaSiblingAncestor(page, elLocator, maxDepth = 4) {
  let client = null;

  try {
    client = await page.context().newCDPSession(page);
    await client.send('DOM.enable');
  } catch (err) {
    console.log('⚠ CDP tidak tersedia untuk pemindaian sibling:', err && err.message);
    return [];
  }

  const daftar = await elLocator
    .evaluate((el, cfg) => {
      const hasil = [];
      let node = el;

      for (let depth = 0; node && depth <= cfg.maxDepth; depth++, node = node.parentElement) {
        const parent = node.parentElement;
        if (!parent) continue;

        const siblings = Array.from(parent.children).filter(s => s !== node);

        siblings.forEach((sib, idx) => {
          const tagAttr = `${cfg.attr}-${depth}-${idx}`;
          sib.setAttribute(tagAttr, '1');

          hasil.push({
            depth,
            idx,
            attr: tagAttr,
            tagName: sib.tagName,
            className: typeof sib.className === 'string' ? sib.className : '',
            text: (sib.innerText || sib.textContent || '').trim().slice(0, 60)
          });
        });
      }

      return hasil;
    }, { attr: 'data-bot-sib-' + Date.now(), maxDepth })
    .catch(() => []);

  const hasilAkhir = [];

  if (daftar.length) {
    try {
      const { root } = await client.send('DOM.getDocument', { depth: -1, pierce: true });

      for (const item of daftar) {
        const listeners = await ambilListenerAsli(client, root.nodeId, `[${item.attr}]`);
        const relevan = listeners.filter(l => TIPE_EVENT_KLIK.includes(l.type));

        if (relevan.length) {
          hasilAkhir.push({
            ...item,
            tipeListener: relevan.map(l => l.type)
          });
        }
      }
    } catch (err) {
      console.log('⚠ Pemindaian sibling ancestor gagal:', err && err.message);
    } finally {
      const attrDipertahankan = hasilAkhir.length
        ? hasilAkhir.sort((a, b) => a.depth - b.depth)[0].attr
        : null;

      await elLocator
        .evaluate((el, cfg) => {
          let node = el;
          for (let depth = 0; node && depth <= cfg.maxDepth; depth++, node = node.parentElement) {
            const parent = node.parentElement;
            if (!parent) continue;
            Array.from(parent.children).forEach(sib => {
              Array.from(sib.attributes || [])
                .map(a => a.name)
                .filter(n => n.startsWith('data-bot-sib-') && n !== cfg.attrDipertahankan)
                .forEach(n => sib.removeAttribute(n));
            });
          }
        }, { maxDepth, attrDipertahankan })
        .catch(() => {});
    }
  }

  await client.detach().catch(() => {});

  console.log('Diagnostik: sibling dari tiap ancestor teks "Input Data" yang punya listener klik asli:');

  if (!hasilAkhir.length) {
    console.log(`  (tidak ditemukan sampai depth ${maxDepth})`);
  } else {
    for (const item of hasilAkhir) {
      console.log(
        `  depth ${item.depth} sibling #${item.idx}:`,
        item.tipeListener,
        { tag: item.tagName, class: item.className, text: item.text }
      );
    }
  }

  return hasilAkhir;
}

async function dapatkanLocatorElemenTeratas(page, cx, cy) {
  const marker = 'data-bot-top-' + Date.now() + '-' + Math.floor(Math.random() * 1e6);

  const ok = await page
    .evaluate(([x, y, attr]) => {
      const el = document.elementFromPoint(x, y);
      if (!el) return false;
      el.setAttribute(attr, '1');
      return true;
    }, [cx, cy, marker])
    .catch(() => false);

  if (!ok) return null;

  return page.locator(`[${marker}]`).first();
}

async function pindaiListenerDalamRow(page, row, batasElemen = 300) {
  let client = null;

  try {
    client = await page.context().newCDPSession(page);
    await client.send('DOM.enable');
  } catch (err) {
    console.log('⚠ CDP tidak tersedia untuk pemindaian row:', err && err.message);
    return [];
  }

  const attr = 'data-bot-row-' + Date.now();

  const jumlahDitandai = await row
    .evaluate((rowEl, cfg) => {
      const semua = rowEl.querySelectorAll('*');
      let n = 0;

      for (const el of semua) {
        if (n >= cfg.batas) break;
        el.setAttribute(cfg.attr, String(n));
        n++;
      }

      return n;
    }, { attr, batas: batasElemen })
    .catch(() => 0);

  const hasil = [];

  if (jumlahDitandai) {
    try {
      const { root } = await client.send('DOM.getDocument', { depth: -1, pierce: true });

      for (let i = 0; i < jumlahDitandai; i++) {
        const listeners = await ambilListenerAsli(client, root.nodeId, `[${attr}="${i}"]`);
        const relevan = listeners.filter(l => TIPE_EVENT_KLIK.includes(l.type));

        if (relevan.length) {
          const info = await row
            .locator(`[${attr}="${i}"]`)
            .first()
            .evaluate(el => ({
              tag: el.tagName,
              class: typeof el.className === 'string' ? el.className : '',
              text: (el.innerText || el.textContent || '').trim().slice(0, 60)
            }))
            .catch(() => null);

          hasil.push({ index: i, tipe: relevan.map(l => l.type), info });
        }
      }
    } catch (err) {
      console.log('⚠ Pemindaian listener row gagal:', err && err.message);
    } finally {
      await row
        .evaluate((rowEl, a) => {
          rowEl.querySelectorAll(`[${a}]`).forEach(el => el.removeAttribute(a));
        }, attr)
        .catch(() => {});
    }
  }

  await client.detach().catch(() => {});

  console.log(`Diagnostik: elemen dalam baris (row) yang punya listener klik/pointer asli:`);

  if (!hasil.length) {
    console.log('  (tidak ada satupun ditemukan dalam batas', batasElemen, 'elemen pertama)');
  } else {
    for (const item of hasil) {
      console.log(`  #${item.index}:`, item.tipe, item.info);
    }
  }

  return hasil;
}

async function dumpDiagnostikFrameNakes(page) {
  console.log('');
  console.log('--- DIAGNOSTIK FRAME NAKES (klik gagal) ---');
  console.log('URL page utama:', page.url());

  const frames = page.frames();

  console.log('Jumlah frame ditemukan:', frames.length);

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];

    try {
      console.log(`Frame #${i + 1} URL:`, frame.url());

      const teks = await frame
        .locator('body')
        .innerText({ timeout: 1000 })
        .catch(() => '');

      console.log(
        `Frame #${i + 1} teks (awal):`,
        String(teks)
          .replace(/\s+/g, ' ')
          .slice(0, 400)
      );
    } catch (err) {
      console.log(
        `Frame #${i + 1} gagal dibaca:`,
        err && err.message
      );
    }
  }

  console.log('--- AKHIR DIAGNOSTIK FRAME ---');
}

// =====================================================
// PATCH 6:
// - Sebelum Input Data harus pastikan pemeriksaan dimulai.
// =====================================================

async function pastikanPemeriksaanDimulai(page) {
  await tungguOverlayHilang(page);
  await tungguDetailNakesSiap(page);
  const tombolMulai = page
    .getByRole('button', { name: /^Mulai Pemeriksaan$/i })
    .first();

  const perluMulai = await tombolMulai
    .isVisible({ timeout: 1500 })
    .catch(() => false);

  if (!perluMulai) {
    return true;
  }

  console.log('');
  console.log(
    '⚠ Pemeriksaan belum dimulai (tombol "Mulai Pemeriksaan" masih ada). ' +
    'Mengklik "Mulai Pemeriksaan" dulu sebelum Input Data...'
  );

  await tombolMulai
    .click({ timeout: 5000 })
    .catch(async err => {
      console.log('Klik biasa gagal, coba force click:', err && err.message);
      await tombolMulai.click({ force: true }).catch(() => {});
    });

  const modal = page
    .getByText(/Konfirmasi Tanggal Pemeriksaan/i)
    .first();

  const modalMuncul = await modal
    .isVisible({ timeout: 5000 })
    .catch(() => false);

  if (!modalMuncul) {
    console.log(
      '⚠ Modal "Konfirmasi Tanggal Pemeriksaan" tidak muncul setelah klik Mulai Pemeriksaan. ' +
      'Lanjut saja, siapa tahu tidak selalu muncul.'
    );

    await page.waitForTimeout(800);

    return true;
  }

  console.log('✓ Modal "Konfirmasi Tanggal Pemeriksaan" muncul.');

  const tombolSimpan = page
    .getByRole('button', { name: /^Simpan$/i })
    .first();

  const simpanAda = await tombolSimpan
    .isVisible({ timeout: 3000 })
    .catch(() => false);

  if (!simpanAda) {
    console.log(
      '❌ Tombol "Simpan" pada modal Konfirmasi Tanggal Pemeriksaan tidak ditemukan.'
    );

    return false;
  }

  await tombolSimpan
    .click({ timeout: 5000 })
    .catch(async () => {
      await tombolSimpan.click({ force: true }).catch(() => {});
    });

  console.log('✓ Tanggal pemeriksaan dikonfirmasi ("Simpan" diklik).');

  const modalTertutup = await modal
    .isHidden({ timeout: 5000 })
    .catch(() => false);

  if (modalTertutup) {
    console.log(
      '✓ Modal tertutup. Pemeriksaan aktif — "Input Data" seharusnya sudah bisa diklik.'
    );
  } else {
    console.log(
      '⚠ Modal sepertinya masih terlihat setelah Simpan diklik. Lanjut saja, akan dicek ulang saat cari Input Data.'
    );
  }

  await page.waitForTimeout(800);
  await tungguOverlayHilang(page);

  return true;
}

async function klikAksiNakes(page, row, namaLayanan) {
  const urlAwal = page.url();

  await pastikanPemeriksaanDimulai(page);

  const kandidat = [
    row.getByText('Input Data', { exact: true }).first(),
    row.getByRole('button', { name: /^Input Data$/i }).first(),
    row.getByRole('link', { name: /^Input Data$/i }).first(),
    row.locator('a').filter({ hasText: /^Input Data$/i }).first(),
    row.locator('button').filter({ hasText: /^Input Data$/i }).first()
  ];

  let teksInput = null;

  for (const el of kandidat) {
    const ada = await el
      .isVisible({ timeout: 1000 })
      .catch(() => false);

    if (ada) {
      teksInput = el;
      break;
    }
  }

  if (!teksInput) {
    console.log(`❌ Teks/tombol Input Data untuk ${namaLayanan} tidak ditemukan.`);
    return null;
  }

  console.log(`✓ Teks Input Data ${namaLayanan} ditemukan.`);

  await teksInput.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(150);

  let rootUntukPencarian = teksInput;

  const boxAwal = await teksInput.boundingBox().catch(() => null);

  if (boxAwal) {
    const cx = boxAwal.x + boxAwal.width / 2;
    const cy = boxAwal.y + boxAwal.height / 2;

    const overlay = await cekTeksTertutupOverlay(teksInput, cx, cy);

    if (overlay) {
      console.log('Diagnostik overlay pada titik klik:', overlay);

      if (overlay.topTag === null) {
        console.log(
          '⚠ elementFromPoint null — titik masih di luar area layar walau sudah discroll. ' +
          'Ini BUKAN indikasi overlay, dilewati.'
        );
      } else if (overlay.tertutup) {
        console.log(
          '⚠ Titik klik teks "Input Data" TERTUTUP elemen lain (overlay nyata). ' +
          'Mengganti elemen acuan pencarian ke elemen paling atas di titik itu.'
        );

        const locatorTeratas = await dapatkanLocatorElemenTeratas(page, cx, cy);

        if (locatorTeratas) {
          rootUntukPencarian = locatorTeratas;
        }
      } else {
        console.log('✓ Tidak ada overlay yang menutupi teks "Input Data" pada titik klik.');
      }
    }
  }

  const hasilCDP = await cariTargetKlikViaCDP(page, rootUntukPencarian);

  let target = hasilCDP.locator;
  let sumberTarget = 'CDP getEventListeners (ancestor)';

  if (!target) {
    console.log('Ancestor nihil listener. Memindai sibling di sekitar teks "Input Data"...');

    const siblingHasil = await cariListenerPadaSiblingAncestor(page, rootUntukPencarian);

    if (siblingHasil.length) {
      const terbaik = siblingHasil.sort((a, b) => a.depth - b.depth)[0];

      target = page.locator(`[${terbaik.attr}]`).first();
      sumberTarget =
        `CDP getEventListeners (sibling depth ${terbaik.depth}: ` +
        `${terbaik.tagName} "${terbaik.text}")`;
    }
  }

  if (!target) {
    console.log('Lanjut ke heuristik lama (onclick/React props/cursor) sebagai fallback...');

    const targetHasil = await cariTargetKlikSebenarnya(rootUntukPencarian);
    target = targetHasil.locator;
    sumberTarget = targetHasil.info ? 'heuristik lama' : 'elemen teks asli (tanpa kandidat kuat)';
  }

  console.log(`→ Target klik dipilih via: ${sumberTarget}`);

  const formPage = await klikTargetDanTunggu(
    page,
    target,
    urlAwal
  );

  if (!formPage) {
    console.log(
      `❌ Input Data ${namaLayanan} sudah dicoba pada target klik terbaik yang ditemukan, tetapi form belum terbuka.`
    );

    console.log('URL sekarang:', page.url());

    await pindaiListenerDalamRow(page, row);

    await dumpDiagnostikFrameNakes(page);

    return null;
  }

  if (page.url() !== urlAwal) {
    console.log('✓ URL/state berubah setelah klik Input Data.');
  }

  console.log('✓ Form/state Nakes terdeteksi.');
  console.log('URL form/state:', formPage.url());

  await formPage.waitForTimeout(800);
  // URL form benar belum berarti isinya tampil: tunggu sampai ada isian/tombol (muat ulang sekali bila kosong).
  if (/form\.kemkes\.go\.id/i.test(formPage.url())) await require('../shared/form').tungguIsiForm(formPage, namaLayanan);

  return formPage;
}

async function cariInputDekatTeks(formPage, polaTeks) {
  const polaString =
    String(polaTeks || '');

  let polaPertanyaan =
    polaTeks;

  let namaDebug =
    polaString;

  if (/berat\s*badan/i.test(polaString)) {
    polaPertanyaan =
      /Berat\s+Badan\s*\(Kg\)/i;

    namaDebug =
      'Berat Badan';
  } else if (/tinggi\s*badan/i.test(polaString)) {
    polaPertanyaan =
      /Pengukuran\s+Tinggi\s+Badan/i;

    namaDebug =
      'Tinggi Badan';
  } else if (/lingkar\s*perut/i.test(polaString)) {
    polaPertanyaan =
      /Pengukuran\s+Lingkar\s+Perut/i;

    namaDebug =
      'Lingkar Perut';
  }

  async function cariDariRoot(root) {
    try {
      const teksPertanyaan =
        root
          .getByText(
            polaPertanyaan,
            {
              exact: false
            }
          )
          .first();

      const terlihat =
        await teksPertanyaan
          .isVisible({
            timeout: 1000
          })
          .catch(() => false);

      if (!terlihat) {
        return null;
      }

      const container =
        teksPertanyaan.locator(
          'xpath=ancestor::*[' +
            './/input[' +
              'not(@type="hidden") and ' +
              'not(@type="radio") and ' +
              'not(@type="checkbox")' +
            ']' +
          '][1]'
        );

      if (
        (await container.count().catch(() => 0)) === 0
      ) {
        return null;
      }

      const input =
        container
          .locator(
            'input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), textarea, select, [role="textbox"], [role="spinbutton"]'
          )
          .first();

      const editable =
        await input
          .evaluate(el => {
            const tag =
              String(el.tagName || '')
                .toLowerCase();

            const role =
              String(
                el.getAttribute('role') || ''
              ).toLowerCase();

            return (
              tag === 'input' ||
              tag === 'textarea' ||
              tag === 'select' ||
              el.isContentEditable === true ||
              role === 'textbox' ||
              role === 'spinbutton' ||
              role === 'combobox'
            );
          })
          .catch(() => false);

      const inputTerlihat =
        await input
          .isVisible({
            timeout: 700
          })
          .catch(() => false);

      if (
        !editable ||
        !inputTerlihat
      ) {
        return null;
      }

      return input;
    } catch (_) {
      return null;
    }
  }

  const langsung =
    await cariDariRoot(
      formPage
    );

  if (langsung) {
    console.log(
      `✓ Field ${namaDebug} ditemukan dari blok pertanyaan yang tepat.`
    );

    return langsung;
  }

  try {
    const page =
      typeof formPage.frames === 'function'
        ? formPage
        : (
            typeof formPage.page === 'function'
              ? formPage.page()
              : null
          );

    if (
      page &&
      typeof page.frames === 'function'
    ) {
      for (const frame of page.frames()) {
        const input =
          await cariDariRoot(
            frame
          );

        if (input) {
          console.log(
            `✓ Field ${namaDebug} ditemukan dari blok pertanyaan pada frame.`
          );

          return input;
        }
      }
    }
  } catch (_) {}

  console.log(
    `❌ Field ${namaDebug} tidak ditemukan dari blok pertanyaan.`
  );

  return null;
}

async function isiInputAngka(formPage, polaLabel, nilai, namaField) {
  const bersih = String(nilai ?? '').trim();

  if (!bersih) {
    console.log(`❌ Nilai Excel kosong: ${namaField}`);
    return false;
  }

  const input = await cariInputDekatTeks(
    formPage,
    polaLabel
  );

  if (!input) {
    console.log(`❌ Input ${namaField} tidak ditemukan.`);
    return false;
  }

  await input
    .scrollIntoViewIfNeeded()
    .catch(() => {});

  await input.fill(bersih);

  const nilaiSesudah = await input
    .inputValue()
    .catch(() => '');

  console.log(`✓ ${namaField}: ${nilaiSesudah}`);

  const sesuai =
    String(nilaiSesudah).trim() ===
    String(bersih).trim();

  if (!sesuai) {
    console.log(
      `❌ Verifikasi ${namaField} gagal. Diharapkan ${bersih}, terbaca ${nilaiSesudah}.`
    );

    return false;
  }

  return true;
}

async function dumpFormNakes(formPage) {
  console.log('');
  console.log('--- DIAGNOSTIK FORM NAKES ---');
  console.log('URL:', formPage.url());

  try {
    const visibleText = await formPage
      .locator('body')
      .innerText()
      .catch(() => '');

    console.log(
      'Teks halaman (awal):',
      String(visibleText)
        .replace(/\s+/g, ' ')
        .slice(0, 1800)
    );

    const inputs = formPage.locator(
      'input:not([type="checkbox"]), select, textarea, [role="combobox"]'
    );

    const total = await inputs.count();

    console.log('Jumlah field relevan:', total);

    for (let i = 0; i < Math.min(total, 30); i++) {
      const el = inputs.nth(i);

      const info = await el
        .evaluate(node => ({
          tag: node.tagName,
          type: node.getAttribute('type'),
          name: node.getAttribute('name'),
          placeholder: node.getAttribute('placeholder'),
          aria: node.getAttribute('aria-label'),
          value: node.value || ''
        }))
        .catch(() => null);

      console.log(`#${i + 1}`, info);
    }
  } catch (err) {
    console.log('Diagnostik gagal:', err.message);
  }

  console.log('--- AKHIR DIAGNOSTIK ---');
}

// =====================================================
// PATCH 9 - MAPPING FIELD GIZI BERBASIS STRUKTUR DOM
// =====================================================

async function bersihkanPenandaGizi(formPage) {
  await formPage
    .evaluate(() => {
      document
        .querySelectorAll('[data-gizi-marker]')
        .forEach(el => el.removeAttribute('data-gizi-marker'));
    })
    .catch(() => {});
}

async function cariFieldGizi(formPage, polaPertanyaan, namaDebug, opsi = {}) {
  const teksPertanyaan = formPage
    .getByText(polaPertanyaan, { exact: false })
    .first();

  const terlihat = await teksPertanyaan
    .isVisible({ timeout: 3000 })
    .catch(() => false);

  if (!terlihat) {
    console.log(
      `❌ Teks pertanyaan "${namaDebug}" tidak ditemukan di form Gizi.`
    );
    return null;
  }

  const markerId =
    'gz-' +
    namaDebug.replace(/[^a-zA-Z0-9]/g, '') +
    '-' +
    Date.now() +
    '-' +
    Math.floor(Math.random() * 1e6);

  const hasil = await teksPertanyaan
    .evaluate((questionEl, markerId) => {
      function isEditable(el) {
        const tag = el.tagName.toLowerCase();
        const type = (el.getAttribute('type') || '').toLowerCase();

        if (
          tag === 'input' &&
          !['hidden', 'radio', 'checkbox'].includes(type)
        ) {
          return true;
        }
        if (tag === 'textarea' || tag === 'select') {
          return true;
        }

        const role = (el.getAttribute('role') || '').toLowerCase();
        if (role === 'textbox' || role === 'spinbutton') {
          return true;
        }
        if (el.isContentEditable) {
          return true;
        }
        return false;
      }

      function editableDi(container) {
        const semua = container.querySelectorAll(
          'input, textarea, select, [role="textbox"], [role="spinbutton"], [contenteditable]'
        );
        return Array.from(semua).filter(isEditable);
      }

      let node = questionEl;
      let depth = 0;
      let ditemukan = null;

      while (node && depth <= 15) {
        const editables = editableDi(node);

        if (editables.length === 1) {
          ditemukan = { container: node, input: editables[0], depth };
          break;
        }

        node = node.parentElement;
        depth++;
      }

      if (!ditemukan) {
        return {
          ok: false,
          alasan: 'Tidak ada parent (sampai depth 15) dengan tepat 1 input editable.'
        };
      }

      ditemukan.container.setAttribute(
        'data-gizi-marker',
        markerId + '-container'
      );
      ditemukan.input.setAttribute('data-gizi-marker', markerId + '-input');

      const rect = ditemukan.input.getBoundingClientRect();

      const semuaInputHalaman = Array.from(
        document.querySelectorAll(
          'input, textarea, select, [role="textbox"], [role="spinbutton"]'
        )
      );

      return {
        ok: true,
        depth: ditemukan.depth,
        pertanyaanText: String(questionEl.innerText || questionEl.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 200),
        containerOuterHTML: String(ditemukan.container.outerHTML || '').slice(
          0,
          1500
        ),
        jumlahInputContainer: editableDi(ditemukan.container).length,
        inputId: ditemukan.input.id || null,
        inputName: ditemukan.input.getAttribute('name') || null,
        inputType:
          ditemukan.input.getAttribute('type') ||
          ditemukan.input.tagName.toLowerCase(),
        inputPlaceholder: ditemukan.input.getAttribute('placeholder') || null,
        boundingBox: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        },
        inputIndex: semuaInputHalaman.indexOf(ditemukan.input)
      };
    }, markerId)
    .catch(err => ({ ok: false, alasan: err.message }));

  if (!hasil || !hasil.ok) {
    console.log(
      `❌ Gagal memetakan field "${namaDebug}": ${
        hasil ? hasil.alasan : 'unknown'
      }`
    );
    return null;
  }

  const containerLocator = formPage
    .locator(`[data-gizi-marker="${markerId}-container"]`)
    .first();

  const inputLocator = formPage
    .locator(`[data-gizi-marker="${markerId}-input"]`)
    .first();

  if (opsi.polaPlaceholder) {
    const cocok =
      hasil.inputPlaceholder && opsi.polaPlaceholder.test(hasil.inputPlaceholder);

    if (!cocok) {
      console.log(
        `⚠ Placeholder field "${namaDebug}" tidak sesuai penguat yang diharapkan ` +
          `(didapat="${hasil.inputPlaceholder}"). Tetap memakai hasil mapping ` +
          `berbasis pertanyaan karena container sudah divalidasi 1 input.`
      );
    }
  }

  return {
    nama: namaDebug,
    container: containerLocator,
    input: inputLocator,
    info: hasil
  };
}

function dumpGiziFieldMap(fieldMap) {
  console.log('');
  console.log('GIZI FIELD MAP:');

  for (const kode of Object.keys(fieldMap)) {
    const field = fieldMap[kode];

    console.log(`${kode}:`);

    if (!field) {
      console.log(' (tidak ditemukan)');
      continue;
    }

    const info = field.info || {};

    console.log(` question = ${info.pertanyaanText || '(tidak diketahui)'}`);
    console.log(` inputIndex = ${info.inputIndex}`);
    console.log(` id = ${info.inputId}`);
    console.log(` name = ${info.inputName}`);
    console.log(` type = ${info.inputType}`);
    console.log(` placeholder = ${info.inputPlaceholder}`);
    console.log(
      ` boundingBox = ${
        info.boundingBox ? JSON.stringify(info.boundingBox) : '(tidak ada)'
      }`
    );
    console.log(` jumlahInputContainer = ${info.jumlahInputContainer}`);
    console.log(` containerOuterHTML = ${info.containerOuterHTML}`);
  }

  console.log('');
}

async function simpulNodeSama(formPage, locA, locB) {
  if (!locA || !locB) {
    return false;
  }

  const a = await locA.elementHandle().catch(() => null);
  const b = await locB.elementHandle().catch(() => null);

  if (!a || !b) {
    if (a) await a.dispose().catch(() => {});
    if (b) await b.dispose().catch(() => {});
    return false;
  }

  const sama = await formPage
    .evaluate(([x, y]) => x === y, [a, b])
    .catch(() => false);

  await a.dispose().catch(() => {});
  await b.dispose().catch(() => {});

  return sama;
}

async function isiFieldGiziTerverifikasi(field, nilai, namaField) {
  const bersih = String(nilai ?? '').trim();

  if (!bersih) {
    console.log(`❌ Nilai Excel kosong: ${namaField}`);
    return false;
  }

  await field.input.scrollIntoViewIfNeeded().catch(() => {});
  await field.input.fill(bersih);

  const nilaiSesudah = await field.input.inputValue().catch(() => '');

  console.log(`✓ ${namaField}: ${nilaiSesudah}`);

  const sesuai = String(nilaiSesudah).trim() === bersih;

  if (!sesuai) {
    console.log(
      `❌ Verifikasi ${namaField} gagal. Diharapkan ${bersih}, terbaca ${nilaiSesudah}.`
    );
  }

  return sesuai;
}

async function bacaUlangFieldGizi(field) {
  return String(
    (await field.input.inputValue().catch(() => '')) || ''
  ).trim();
}

async function cekResponseRequiredGizi(formPage) {
  const jumlah = await formPage
    .getByText(/response required|wajib diisi|harus diisi/i)
    .count()
    .catch(() => 0);

  return jumlah > 0;
}

// =====================================================
// LOGIKA STATUS NAKES TERPUSAT
// =====================================================

function teksDataNakes(nilai) {
  return String(nilai ?? '').trim();
}

function instruksiTidakDiperiksaNakes(nilai) {
  const v = teksDataNakes(nilai)
    .replace(/\s+/g, ' ')
    .toLowerCase();

  return [
    'tidak diperiksa',
    'tidak di periksa',
    'tdk diperiksa',
    'tidak dilakukan',
    'skip'
  ].includes(v);
}

function dataKosong(nilai) {
  return (
    teksDataNakes(nilai) === '' ||
    instruksiTidakDiperiksaNakes(nilai)
  );
}

function dataKosongAtauNol(nilai) {
  if (dataKosong(nilai)) {
    return true;
  }

  const raw = teksDataNakes(nilai).replace(',', '.');

  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) {
    return false;
  }

  const angka = Number(raw);
  return Number.isFinite(angka) && angka === 0;
}

async function hitungTeksTerlihatNakes(locator) {
  const jumlah = await locator.count().catch(() => 0);
  let terlihat = 0;

  for (let i = 0; i < jumlah; i++) {
    if (
      await locator
        .nth(i)
        .isVisible({ timeout: 250 })
        .catch(() => false)
    ) {
      terlihat++;
    }
  }

  return terlihat;
}

async function bacaStatusBarisNakes(row) {
  const teks = String(
    await row.innerText({ timeout: 1500 }).catch(() => '')
  )
    .replace(/\s+/g, ' ')
    .trim();

  const selesai = /Selesai diperiksa/i.test(teks);
  const tidakDiperiksa = /Tidak diperiksa/i.test(teks);

  const ya = await hitungTeksTerlihatNakes(
    row.getByText(/^Ya$/i, { exact: true })
  );

  const tidak = await hitungTeksTerlihatNakes(
    row.getByText(/^Tidak$/i, { exact: true })
  );

  let diperiksa = 'UNKNOWN';

  if (tidakDiperiksa || (tidak > 0 && ya === 0)) {
    diperiksa = 'TIDAK';
  } else if (ya > 0 && tidak === 0) {
    diperiksa = 'YA';
  }

  return { teks, selesai, diperiksa };
}

async function kembaliKeDetailNakes(formPage) {
  if (/detail-pemeriksaan/i.test(formPage.url())) {
    return true;
  }

  const kandidatKembali = [
    formPage.getByText(/^Kembali\s+ke\s+Halaman\s+Utama$/i).first(),
    formPage.getByRole('button', { name: /Kembali\s+ke\s+Halaman\s+Utama/i }).first(),
    formPage.getByRole('link', { name: /Kembali\s+ke\s+Halaman\s+Utama/i }).first()
  ];

  for (const target of kandidatKembali) {
    const ada = await target
      .isVisible({ timeout: 700 })
      .catch(() => false);

    if (!ada) continue;

    await target
      .click({ force: true, timeout: 2000, noWaitAfter: true })
      .catch(() => {});

    const kembali = await formPage
      .waitForURL(/detail-pemeriksaan/i, { timeout: 8000 })
      .then(() => true)
      .catch(() => false);

    if (kembali) {
      await tungguDetailNakesSiap(formPage);
      return true;
    }
  }

  await formPage
    .goBack({ waitUntil: 'domcontentloaded', timeout: 8000 })
    .catch(() => {});

  const kembali = await formPage
    .waitForURL(/detail-pemeriksaan/i, { timeout: 8000 })
    .then(() => true)
    .catch(() => /detail-pemeriksaan/i.test(formPage.url()));

  if (kembali) {
    await tungguDetailNakesSiap(formPage);
  }

  return kembali;
}

async function setLayananTidakDiperiksa(
  page,
  row,
  namaLayanan,
  polaLayanan = null
) {
  let status = await bacaStatusBarisNakes(row);

  if (status.selesai) {
    console.log(`✓ ${namaLayanan}: sudah Selesai diperiksa → SKIP.`);
    return true;
  }

  if (status.diperiksa === 'TIDAK') {
    console.log(`↷ ${namaLayanan}: sudah Tidak diperiksa → SKIP.`);
    return true;
  }

  console.log(
    `↷ ${namaLayanan}: data wajib kosong / belum ada hasil → set TIDAK DIPERIKSA.`
  );

  const kandidat = [
    row.getByText(/^Ya$/i, { exact: true }).first(),
    row.locator('[role="switch"]').first(),
    row.locator('input[type="checkbox"]').first()
  ];

  let sudahKlik = false;

  for (const target of kandidat) {
    const ada = await target
      .isVisible({ timeout: 700 })
      .catch(() => false);

    if (!ada) continue;

    await target.scrollIntoViewIfNeeded().catch(() => {});

    const diklik = await target
      .click({
        force: true,
        timeout: 2000,
        noWaitAfter: true
      })
      .then(() => true)
      .catch(() => false);

    if (!diklik) continue;

    sudahKlik = true;
    console.log(`✓ Toggle "Ya" ${namaLayanan} diklik.`);
    break;
  }

  if (!sudahKlik) {
    console.log(`❌ Toggle "Ya" ${namaLayanan} tidak ditemukan/dapat diklik.`);
    return false;
  }

  const modal = page
    .getByText(/Data\s+Tidak\s+Diperiksa\??/i, { exact: false })
    .first();

  const modalMuncul = await modal
    .isVisible({ timeout: 4000 })
    .catch(() => false);

  if (!modalMuncul) {
    await page.waitForTimeout(700);

    const rowCek = polaLayanan
      ? await cariBarisLayananNakes(page, polaLayanan)
      : row;

    if (rowCek) {
      status = await bacaStatusBarisNakes(rowCek);
      if (status.diperiksa === 'TIDAK') {
        console.log(`✓ ${namaLayanan}: Diperiksa berhasil menjadi Tidak.`);
        return true;
      }
    }

    console.log('❌ Modal "Data Tidak Diperiksa?" tidak muncul.');
    return false;
  }

  console.log('✓ Modal "Data Tidak Diperiksa?" muncul.');

  const tombolTidakPeriksa = page
    .getByRole('button', {
      name: /^Tidak\s+(?:Periksa|Diperiksa)$/i
    })
    .first();

  if (
    !await tombolTidakPeriksa
      .isVisible({ timeout: 2500 })
      .catch(() => false)
  ) {
    console.log('❌ Tombol "Tidak Periksa" pada modal tidak ditemukan.');
    return false;
  }

  await tombolTidakPeriksa
    .click({
      force: true,
      timeout: 2500,
      noWaitAfter: true
    })
    .catch(() => {});

  console.log('✓ Tombol "Tidak Periksa" diklik.');

  await modal
    .waitFor({ state: 'hidden', timeout: 5000 })
    .catch(() => {});

  // =====================================================
  // PATCH 11 - TUNGGU RERENDER STATUS "TIDAK DIPERIKSA"
  //
  // SATUSEHAT/React tidak selalu memperbarui row seketika
  // setelah modal "Tidak Periksa" dikonfirmasi. Pada beberapa
  // pasien UI sudah benar menjadi "Tidak / Tidak diperiksa",
  // tetapi bot sempat membaca DOM lama "Ya / Dalam Pemeriksaan"
  // lalu menghasilkan false negative.
  //
  // Jangan memakai satu kali wait 900 ms. Ambil ulang row
  // berkali-kali sampai 10 detik, sehingga locator mengikuti
  // node DOM baru hasil rerender.
  // =====================================================

  const batasTungguStatus = Date.now() + 10000;
  let percobaanStatus = 0;
  let statusTerakhir = null;

  while (Date.now() < batasTungguStatus) {
    percobaanStatus++;

    // Beri kesempatan React menyelesaikan state + rerender.
    await page.waitForTimeout(
      percobaanStatus === 1 ? 350 : 450
    );

    const rowBaru = polaLayanan
      ? await cariBarisLayananNakes(page, polaLayanan)
      : row;

    if (!rowBaru) {
      console.log(
        `  Menunggu status ${namaLayanan}: row belum muncul lagi ` +
        `(percobaan ${percobaanStatus})...`
      );

      continue;
    }

    statusTerakhir =
      await bacaStatusBarisNakes(
        rowBaru
      );

    const teksStatus =
      String(
        statusTerakhir.teks || ''
      )
        .replace(/\s+/g, ' ')
        .trim();

    if (
      statusTerakhir.diperiksa === 'TIDAK' ||
      /Tidak\s+diperiksa/i.test(teksStatus)
    ) {
      console.log(
        `✓ ${namaLayanan}: Diperiksa berhasil menjadi Tidak ` +
        `(terverifikasi percobaan ${percobaanStatus}).`
      );

      return true;
    }

    console.log(
      `  Menunggu rerender ${namaLayanan} ` +
      `(percobaan ${percobaanStatus}): ` +
      `"${teksStatus.slice(0, 140)}"`
    );
  }

  console.log(
    `❌ ${namaLayanan}: status Tidak belum terverifikasi setelah menunggu 10 detik.`
  );

  if (statusTerakhir) {
    console.log(
      `  Status terakhir: ${statusTerakhir.diperiksa}; ` +
      `row="${String(statusTerakhir.teks || '').replace(/\s+/g, ' ').trim().slice(0, 180)}"`
    );
  }

  return false;
}

module.exports = {
  tungguDetailNakesSiap,
  cariBarisLayananNakes,
  pastikanPemeriksaanDimulai,
  cariTargetKlikSebenarnya,
  cariTargetKlikViaCDP,
  cariListenerPadaSiblingAncestor,
  cekTeksTertutupOverlay,
  pindaiListenerDalamRow,
  klikAksiNakes,
  cariInputDekatTeks,
  isiInputAngka,
  dumpFormNakes,
  bersihkanPenandaGizi,
  cariFieldGizi,
  dumpGiziFieldMap,
  simpulNodeSama,
  isiFieldGiziTerverifikasi,
  bacaUlangFieldGizi,
  cekResponseRequiredGizi,
  teksDataNakes,
  instruksiTidakDiperiksaNakes,
  dataKosong,
  dataKosongAtauNol,
  bacaStatusBarisNakes,
  kembaliKeDetailNakes,
  setLayananTidakDiperiksa
};

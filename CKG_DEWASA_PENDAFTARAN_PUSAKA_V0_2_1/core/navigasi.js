async function tungguOverlayHilang(
  page,
  timeoutTunggu = 15000
) {
  try {
    const overlay =
      page
        .getByText(
          /Memuat data/i
        )
        .first();

    const overlayAda =
      await overlay
        .isVisible({
          timeout: 1000
        })
        .catch(() => false);

    if (overlayAda) {
      console.log(
        'Menunggu overlay "Memuat data..." hilang...'
      );

      await overlay
        .waitFor({
          state: 'hidden',
          timeout: timeoutTunggu
        })
        .catch(() => {});
    }
  } catch (_) {}
}

async function halamanCariIndividuSudahSiap(page) {
  const url =
    page.url();

  // Masih /profile = jelas belum berada di halaman target.
  if (/\/profile/i.test(url)) {
    return false;
  }

  // URL halaman target harus benar.
  const urlBenar =
    /\/ckg-pendaftaran-individu(?:[/?#]|$)/i.test(
      url
    );

  if (!urlBenar) {
    return false;
  }

  // Verifikasi memakai elemen yang memang terlihat pada halaman
  // Cari/Daftarkan Individu. Saat baru dibuka, jenis pencarian
  // masih bisa "Nomor Tiket", jadi JANGAN mensyaratkan input NIK.
  const judulCari =
    await page
      .getByText(
        'Cari/Daftarkan Individu',
        { exact: true }
      )
      .first()
      .isVisible({
        timeout: 1500
      })
      .catch(() => false);

  const tabelTerdaftar =
    await page
      .getByText(
        'Data Individu Terdaftar',
        { exact: true }
      )
      .first()
      .isVisible({
        timeout: 1500
      })
      .catch(() => false);

  const dropdownNomorTiket =
    await page
      .getByText(
        'Nomor Tiket',
        { exact: true }
      )
      .first()
      .isVisible({
        timeout: 1000
      })
      .catch(() => false);

  if (
    judulCari ||
    tabelTerdaftar ||
    dropdownNomorTiket
  ) {
    return true;
  }

  return false;
}

async function tungguHydrationAplikasi(
  page,
  timeoutMs = 8000
) {
  const mulai = Date.now();

  while (Date.now() - mulai < timeoutMs) {
    const siap = await page
      .evaluate(() => {
        const bodyText =
          document.body
            ? document.body.innerText.trim()
            : '';

        return (
          document.readyState === 'complete' &&
          bodyText.length > 20
        );
      })
      .catch(() => false);

    if (siap) {
      return true;
    }

    await page.waitForTimeout(300);
  }

  return false;
}


// =====================================================
// KLIK SUBMENU CARI/DAFTARKAN INDIVIDU SEPERTI KLIK MANUSIA
// =====================================================

async function klikMenuCariNative(
  page,
  menuCari
) {
  // -----------------------------------------------------
  // METODE A: mouse klik di tengah elemen visible
  // -----------------------------------------------------
  try {
    const box =
      await menuCari.boundingBox();

    if (box) {
      console.log(
        'Klik native mouse pada posisi submenu...'
      );

      await page.mouse.move(
        box.x + box.width / 2,
        box.y + box.height / 2
      );

      await page.waitForTimeout(
        150
      );

      await page.mouse.down();

      await page.waitForTimeout(
        80
      );

      await page.mouse.up();

      await page.waitForTimeout(
        1000
      );

      if (
        !/\/profile(?:[/?#]|$)/i.test(
          page.url()
        )
      ) {
        return true;
      }
    }
  } catch (_) {}

  // -----------------------------------------------------
  // METODE B: keyboard Enter pada elemen
  // -----------------------------------------------------
  try {
    console.log(
      'Mencoba fokus submenu + ENTER...'
    );

    await menuCari.focus();

    await page.keyboard.press(
      'Enter'
    );

    await page.waitForTimeout(
      1000
    );

    if (
      !/\/profile(?:[/?#]|$)/i.test(
        page.url()
      )
    ) {
      return true;
    }
  } catch (_) {}

  // -----------------------------------------------------
  // METODE C: cari ancestor yang benar-benar clickable.
  // Banyak sidebar SPA tidak memakai <a href>, tetapi div/li
  // dengan event handler React/Vue.
  // -----------------------------------------------------
  try {
    console.log(
      'Mencari parent sidebar yang clickable...'
    );

    const hasil =
      await menuCari.evaluate(
        async el => {
          const kandidat = [];

          let node = el;

          for (
            let i = 0;
            i < 8 && node;
            i++
          ) {
            const style =
              window.getComputedStyle(
                node
              );

            kandidat.push({
              node,
              tag:
                node.tagName,
              role:
                node.getAttribute(
                  'role'
                ),
              href:
                node.getAttribute(
                  'href'
                ),
              cursor:
                style.cursor,
              onclick:
                Boolean(
                  node.onclick
                )
            });

            node =
              node.parentElement;
          }

          function tampakClickable(item) {
            return (
              item.tag === 'A' ||
              item.tag === 'BUTTON' ||
              item.role === 'button' ||
              item.role === 'link' ||
              item.role === 'menuitem' ||
              item.cursor === 'pointer' ||
              item.onclick
            );
          }

          const urutan =
            kandidat.filter(
              tampakClickable
            );

          // Kalau tidak ada metadata clickable, coba parent terdekat juga.
          if (
            urutan.length === 0
          ) {
            urutan.push(
              ...kandidat.slice(
                0,
                5
              )
            );
          }

          for (
            const item
            of urutan
          ) {
            const target =
              item.node;

            try {
              target.scrollIntoView({
                block:
                  'center',
                inline:
                  'center'
              });
            } catch (_) {}

            try {
              const opts = {
                bubbles:
                  true,
                cancelable:
                  true,
                view:
                  window
              };

              target.dispatchEvent(
                new PointerEvent(
                  'pointerdown',
                  opts
                )
              );

              target.dispatchEvent(
                new MouseEvent(
                  'mousedown',
                  opts
                )
              );

              target.dispatchEvent(
                new PointerEvent(
                  'pointerup',
                  opts
                )
              );

              target.dispatchEvent(
                new MouseEvent(
                  'mouseup',
                  opts
                )
              );

              target.dispatchEvent(
                new MouseEvent(
                  'click',
                  opts
                )
              );

              if (
                typeof target.click ===
                'function'
              ) {
                target.click();
              }
            } catch (_) {}

            await new Promise(
              resolve =>
                setTimeout(
                  resolve,
                  450
                )
            );

            if (
              !/\/profile(?:[/?#]|$)/i.test(
                window.location.pathname +
                window.location.search +
                window.location.hash
              )
            ) {
              return {
                berubah:
                  true,
                tag:
                  item.tag,
                role:
                  item.role,
                href:
                  item.href,
                cursor:
                  item.cursor
              };
            }
          }

          return {
            berubah:
              false,
            kandidat:
              kandidat.map(
                item => ({
                  tag:
                    item.tag,
                  role:
                    item.role,
                  href:
                    item.href,
                  cursor:
                    item.cursor,
                  onclick:
                    item.onclick
                })
              )
          };
        }
      );

    console.log(
      'Diagnostik parent submenu:',
      JSON.stringify(
        hasil
      )
    );

    await page.waitForTimeout(
      800
    );

    if (
      !/\/profile(?:[/?#]|$)/i.test(
        page.url()
      )
    ) {
      return true;
    }
  } catch (err) {
    console.log(
      '⚠ Klik parent native error:',
      err.message
    );
  }

  return false;
}


// =====================================================
// FALLBACK LANGSUNG KE ROUTE CARI/DAFTARKAN INDIVIDU
//
// UI sidebar SATUSEHAT kadang menampilkan submenu tetapi
// event klik SPA tidak memicu navigasi saat posisi masih /profile.
// Karena kita sudah login dan route target sudah diketahui,
// fallback paling aman adalah membuka route target langsung.
// =====================================================

async function bukaCariIndividuLewatRoute(
  page
) {
  const origin =
    new URL(
      page.url()
    ).origin;

  const target =
    `${origin}/ckg-pendaftaran-individu`;

  console.log(
    'Mencoba buka langsung route Cari/Daftarkan Individu...'
  );

  try {
    await page.goto(
      target,
      {
        waitUntil:
          'domcontentloaded',
        timeout:
          30000
      }
    );
  } catch (err) {
    console.log(
      '⚠ Direct route goto belum selesai:',
      err.message
    );
  }

  await tungguHydrationAplikasi(
    page,
    8000
  );

  await tungguOverlayHilang(
    page,
    8000
  );

  for (
    let i = 0;
    i < 24;
    i++
  ) {
    if (
      await halamanCariIndividuSudahSiap(
        page
      )
    ) {
      console.log(
        '✓ Cari/Daftarkan Individu berhasil dibuka lewat route langsung.'
      );

      console.log(
        'URL:',
        page.url()
      );

      return true;
    }

    // Kalau route mengembalikan ke /profile, hentikan cepat.
    if (
      /\/profile(?:[/?#]|$)/i.test(
        page.url()
      ) &&
      i >= 4
    ) {
      break;
    }

    await page.waitForTimeout(
      500
    );
  }

  console.log(
    '⚠ Route langsung belum berhasil membuka halaman target.'
  );

  console.log(
    'URL setelah direct route:',
    page.url()
  );

  return false;
}

// =====================================================
// MODAL TERSISA DARI PASIEN SEBELUMNYA
//
// v0.2.1: dump debug dropdown-tidak-terbuka membuktikan modal
// "Formulir Pendaftaran" (lengkap dengan kalender Tanggal Lahir masih
// terbuka) dari PASIEN SEBELUMNYA bisa tertinggal menutupi layar saat
// bot mulai memproses pasien BERIKUTNYA — sehingga dropdown "Pencarian
// berdasarkan" tidak pernah bisa dibuka (bukan karena dropdown itu
// sendiri bermasalah). halamanCariIndividuSudahSiap() TIDAK mendeteksi
// ini karena hanya mengecek URL + teks yang tetap ada di DOM walau
// tertutup modal (Playwright isVisible() cuma cek CSS display/opacity,
// bukan apakah tertutup elemen lain). Ini bug KELAS YANG SAMA dengan
// "Modal Formulir Pendaftaran tersisa" yang sudah diperbaiki di bot
// Sekolah — di sini diberi solusi setara.
// =====================================================

async function adaModalTersisa(page) {
  const sinyal = [
    /Formulir Pendaftaran/i,
    /Isi data pendukung/i,
    /Individu sudah menerima layanan/i,
    /Data Peserta ditemukan/i,
    /List Data Individu/i,
    /Berhasil Daftar/i
  ];
  for (const rx of sinyal) {
    if (await page.getByText(rx).first().isVisible({ timeout: 300 }).catch(() => false)) return true;
  }
  return false;
}

async function tutupModalTersisaDewasa(page) {
  if (!(await adaModalTersisa(page))) return;

  console.log('⚠ Modal "Formulir Pendaftaran" tersisa dari pasien sebelumnya — membersihkan dulu...');

  for (let percobaan = 0; percobaan < 3; percobaan++) {
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
    if (!(await adaModalTersisa(page))) { console.log('✓ Modal berhasil ditutup (Escape).'); return; }

    for (const sel of ['button:has-text("Batal")', 'button:has-text("Kembali")', 'button:has-text("Tutup")', '[aria-label="close" i]', '[aria-label="Tutup" i]', 'svg', 'button']) {
      try {
        const el = page.locator(sel).last();
        if (await el.isVisible({ timeout: 300 }).catch(() => false)) {
          await el.click({ force: true }).catch(() => {});
          await page.waitForTimeout(400);
          if (!(await adaModalTersisa(page))) { console.log('✓ Modal berhasil ditutup.'); return; }
        }
      } catch (_) {}
    }
  }

  if (await adaModalTersisa(page)) {
    console.log('⚠ Modal masih terbuka setelah beberapa percobaan — reload halaman penuh sebagai pemulihan terakhir.');
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await tungguHydrationAplikasi(page, 8000);
    await tungguOverlayHilang(page, 8000);
    await page.waitForTimeout(900);
  }
}

// =====================================================
// BUKA CARI/DAFTARKAN INDIVIDU
// =====================================================

async function bukaCariIndividu(
  page
) {
  console.log('');
  console.log(
    'Membuka Cari/Daftarkan Individu...'
  );

  console.log(
    'URL awal:',
    page.url()
  );

  // v0.2.1: bersihkan modal tersisa SEBELUM mengecek "sudah siap",
  // karena halamanCariIndividuSudahSiap() bisa salah bilang "sudah
  // siap" walau ada modal menutupi (lihat catatan di atas).
  await tutupModalTersisaDewasa(page);

  if (
    await halamanCariIndividuSudahSiap(
      page
    )
  ) {
    console.log(
      '✓ Halaman Cari/Daftarkan Individu sudah siap.'
    );

    return true;
  }

  // PRIORITAS BARU:
  // jangan tergantung event klik submenu SPA.
  // Coba route resmi target secara langsung lebih dulu.
  if (
    await bukaCariIndividuLewatRoute(
      page
    )
  ) {
    return true;
  }

  // Jika direct route gagal, baru pakai mekanisme klik sidebar lama
  // sebagai fallback kedua.
  const origin =
    new URL(
      page.url()
    ).origin;

  const urlProfile =
    `${origin}/profile`;

  for (
    let percobaan = 1;
    percobaan <= 3;
    percobaan++
  ) {
    console.log('');
    console.log(
      `Percobaan buka Cari/Daftarkan Individu ${percobaan}/3...`
    );

    await tungguHydrationAplikasi(
      page,
      8000
    );

    await tungguOverlayHilang(
      page,
      8000
    );

    // Kalau halaman kosong, pulihkan ke profile.
    let bodyText = '';

    try {
      bodyText =
        (
          await page
            .locator(
              'body'
            )
            .innerText()
        )
          .replace(
            /\s+/g,
            ' '
          )
          .trim();
    } catch (_) {}

    if (
      bodyText.length < 20
    ) {
      console.log(
        '⚠ Halaman putih. Kembali ke /profile...'
      );

      await page
        .goto(
          urlProfile,
          {
            waitUntil:
              'domcontentloaded',
            timeout:
              30000
          }
        )
        .catch(() => {});

      await tungguHydrationAplikasi(
        page,
        8000
      );
    }

    // -----------------------------------------------------
    // Pastikan CKG Umum terlihat
    // -----------------------------------------------------

    const ckgUmum =
      page
        .getByText(
          'CKG Umum',
          {
            exact:
              true
          }
        )
        .first();

    const ckgAda =
      await ckgUmum
        .isVisible({
          timeout:
            5000
        })
        .catch(() => false);

    if (!ckgAda) {
      console.log(
        '⚠ Sidebar CKG Umum belum terlihat.'
      );

      continue;
    }

    console.log(
      '✓ Sidebar CKG Umum terlihat.'
    );

    let menuCari =
      page
        .getByText(
          'Cari/Daftarkan Individu',
          {
            exact:
              true
          }
        )
        .first();

    let menuAda =
      await menuCari
        .isVisible({
          timeout:
            1200
        })
        .catch(() => false);

    if (!menuAda) {
      console.log(
        'Membuka menu CKG Umum...'
      );

      // Pakai klik mouse fisik pada CKG Umum juga.
      const boxCKG =
        await ckgUmum
          .boundingBox()
          .catch(() => null);

      if (boxCKG) {
        await page.mouse.click(
          boxCKG.x +
            boxCKG.width /
              2,
          boxCKG.y +
            boxCKG.height /
              2
        );
      } else {
        await ckgUmum
          .click({
            force:
              true
          })
          .catch(() => {});
      }

      await page.waitForTimeout(
        600
      );

      menuCari =
        page
          .getByText(
            'Cari/Daftarkan Individu',
            {
              exact:
                true
            }
          )
          .first();

      menuAda =
        await menuCari
          .isVisible({
            timeout:
              3000
          })
          .catch(() => false);
    }

    if (!menuAda) {
      console.log(
        '⚠ Submenu Cari/Daftarkan Individu belum terlihat.'
      );

      continue;
    }

    console.log(
      '✓ Submenu Cari/Daftarkan Individu terlihat.'
    );

    // -----------------------------------------------------
    // Klik seperti klik user, bukan locator <a href>.
    // -----------------------------------------------------

    const klikBerhasil =
      await klikMenuCariNative(
        page,
        menuCari
      );

    console.log(
      'URL setelah percobaan klik:',
      page.url()
    );

    if (!klikBerhasil) {
      console.log(
        '⚠ Klik submenu belum memicu navigasi.'
      );

      continue;
    }

    // -----------------------------------------------------
    // Tunggu target benar-benar render.
    // -----------------------------------------------------

    for (
      let i = 0;
      i < 30;
      i++
    ) {
      if (
        await halamanCariIndividuSudahSiap(
          page
        )
      ) {
        console.log(
          '✓ Halaman Cari/Daftarkan Individu benar-benar siap.'
        );

        console.log(
          'URL:',
          page.url()
        );

        return true;
      }

      await page.waitForTimeout(
        500
      );
    }

    console.log(
      '⚠ Navigasi terjadi tetapi halaman target belum siap.'
    );

    console.log(
      'URL:',
      page.url()
    );

    // Recovery hanya kalau target gagal render.
    await page
      .goto(
        urlProfile,
        {
          waitUntil:
            'domcontentloaded',
          timeout:
            30000
        }
      )
      .catch(() => {});

    await page.waitForTimeout(
      1200
    );
  }

  console.log(
    '⚠ Semua percobaan klik sidebar gagal. Mencoba direct route terakhir...'
  );

  if (
    await bukaCariIndividuLewatRoute(
      page
    )
  ) {
    return true;
  }

  console.log(
    '❌ Gagal membuka Cari/Daftarkan Individu.'
  );

  console.log(
    'URL final:',
    page.url()
  );

  return false;
}

module.exports = {
  tungguOverlayHilang,
  halamanCariIndividuSudahSiap,
  tungguHydrationAplikasi,
  klikMenuCariNative,
  bukaCariIndividuLewatRoute,
  bukaCariIndividu,
  adaModalTersisa,
  tutupModalTersisaDewasa
};

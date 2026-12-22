const {
  tungguOverlayHilang,
  tungguHydrationAplikasi
} = require('./navigasi');

async function halamanPelayananSudahSiap(
  page
) {
  const url =
    page.url();

  if (
    /\/profile/i.test(
      url
    )
  ) {
    return false;
  }

  if (
    /ckg-pendaftaran-individu/i.test(
      url
    )
  ) {
    return false;
  }

  const urlBenar =
    /\/ckg-pelayanan(?:\?|$)/i.test(
      url
    );

  if (!urlBenar) {
    return false;
  }

  // =====================================================
  // PENTING:
  // SATUSEHAT kadang masih menampilkan toast/overlay
  // "Memuat data..." walaupun tabel Pelayanan sebenarnya
  // sudah ter-render dan bisa dipakai.
  //
  // Karena itu, cek KONTEN NYATA lebih dulu. Jika tab dan
  // tabel sudah ada, halaman dianggap siap walaupun overlay
  // masih terlihat.
  // =====================================================

  const tabBelum =
    page
      .getByText(
        'Belum Pemeriksaan',
        {
          exact: true
        }
      )
      .first();

  const tabSedang =
    page
      .getByText(
        'Sedang Pemeriksaan',
        {
          exact: true
        }
      )
      .first();

  const tabSelesai =
    page
      .getByText(
        'Selesai Pemeriksaan',
        {
          exact: true
        }
      )
      .first();

  const adaTab =
    (
      await tabBelum
        .isVisible({
          timeout: 400
        })
        .catch(() => false)
    ) ||
    (
      await tabSedang
        .isVisible({
          timeout: 400
        })
        .catch(() => false)
    ) ||
    (
      await tabSelesai
        .isVisible({
          timeout: 400
        })
        .catch(() => false)
    );

  if (adaTab) {
    const jumlahRow =
      await page
        .locator(
          'tbody tr, [role="row"]'
        )
        .count()
        .catch(() => 0);

    const headerNama =
      await page
        .getByText(
          'Nama',
          {
            exact: true
          }
        )
        .first()
        .isVisible({
          timeout: 300
        })
        .catch(() => false);

    const headerPelayanan =
      await page
        .getByText(
          'Pelayanan',
          {
            exact: true
          }
        )
        .first()
        .isVisible({
          timeout: 300
        })
        .catch(() => false);

    if (
      jumlahRow > 0 ||
      headerNama ||
      headerPelayanan
    ) {
      console.log(
        '✓ Tabel Pelayanan sudah ter-render.'
      );

      const overlayMasihAda =
        await page
          .getByText(
            /Memuat data/i
          )
          .first()
          .isVisible({
            timeout: 300
          })
          .catch(() => false);

      if (overlayMasihAda) {
        console.log(
          '⚠ Overlay "Memuat data" masih terlihat, tetapi tabel sudah siap. Melanjutkan.'
        );
      }

      return true;
    }
  }

  // Jika konten nyata belum ada, baru overlay dianggap blocker.
  const overlay =
    page
      .getByText(
        /Memuat data/i
      )
      .first();

  const overlayMasihAda =
    await overlay
      .isVisible({
        timeout: 400
      })
      .catch(() => false);

  if (overlayMasihAda) {
    return false;
  }

  // Fallback indikator halaman Pelayanan.
  const indikator = [
    page
      .getByText(
        'Pengaturan Pelayanan',
        {
          exact: true
        }
      )
      .first(),

    page
      .getByText(
        'Belum Pemeriksaan',
        {
          exact: true
        }
      )
      .first(),

    page
      .getByText(
        'Sedang Pemeriksaan',
        {
          exact: true
        }
      )
      .first(),

    page
      .getByText(
        'Selesai Pemeriksaan',
        {
          exact: true
        }
      )
      .first(),

    page
      .getByPlaceholder(
        /NIK|Nama|Cari/i
      )
      .first()
  ];

  for (
    const el
    of indikator
  ) {
    const terlihat =
      await el
        .isVisible({
          timeout: 400
        })
        .catch(() => false);

    if (terlihat) {
      return true;
    }
  }

  return false;
}


async function bukaPelayanan(
  page
) {
  console.log('');
  console.log(
    'Membuka menu Pelayanan...'
  );

  if (
    await halamanPelayananSudahSiap(
      page
    )
  ) {
    console.log(
      '✓ Halaman Pelayanan sudah siap.'
    );

    console.log(
      'URL:',
      page.url()
    );

    return true;
  }

  // Jangan memakai origin halaman saat ini. Form pemeriksaan dapat
  // berpindah ke form.kemkes.go.id; bila origin itu dipakai untuk
  // pasien berikutnya, /ckg-pelayanan menghasilkan 404.
  const urlTarget =
    'https://sehatindonesiaku.kemkes.go.id/ckg-pelayanan';

  console.log(
    'Mencoba navigasi langsung ke:',
    urlTarget
  );

  try {
    await page.goto(
      urlTarget,
      {
        waitUntil: 'domcontentloaded',
        timeout: 20000
      }
    );

    await page.waitForTimeout(
      100
    );
  } catch (err) {
    console.log(
      '⚠ Navigasi langsung belum berhasil.'
    );
  }

  await tungguOverlayHilang(
    page
  );

  console.log(
    'Menunggu halaman Pelayanan selesai memuat...'
  );

  for (
    let i = 0;
    i < 60;
    i++
  ) {
    // Cek dulu apakah tabel sudah nyata. Jangan menunggu
    // overlay yang bisa tertinggal/stale.
    if (
      await halamanPelayananSudahSiap(
        page
      )
    ) {
      console.log(
        '✓ Halaman Pelayanan siap melalui URL langsung.'
      );

      console.log(
        'URL:',
        page.url()
      );

      return true;
    }

    await page.waitForTimeout(
      200
    );
  }

  console.log(
    '⚠ URL langsung belum membuka halaman. Mencoba melalui menu...'
  );

  for (
    let percobaan = 1;
    percobaan <= 3;
    percobaan++
  ) {
    console.log('');
    console.log(
      `Percobaan klik menu Pelayanan ${percobaan}/3...`
    );

    await tungguOverlayHilang(
      page
    );

    const kandidatKlik = [
      page
        .locator(
          'a[href*="ckg-pelayanan"]'
        )
        .first(),

      page
        .locator('a')
        .filter({
          hasText:
            /^Pelayanan$/i
        })
        .first(),

      page
        .getByRole(
          'link',
          {
            name:
              /^Pelayanan$/i
          }
        )
        .first(),

      page
        .getByText(
          'Pelayanan',
          { exact: true }
        )
        .first()
    ];

    let berhasilKlik = false;

    for (
      const target of kandidatKlik
    ) {
      const ada =
        await target
          .isVisible({
            timeout: 1200
          })
          .catch(() => false);

      if (!ada) {
        continue;
      }
            console.log(
        'Klik menu Pelayanan...'
      );

      try {
        await target
          .scrollIntoViewIfNeeded();

        await target.click({
          timeout: 5000
        });

        berhasilKlik = true;

        break;
      } catch (_) {
        try {
          await target.click({
            force: true,
            timeout: 3000
          });

          berhasilKlik = true;

          break;
        } catch (_) {}
      }
    }

    if (!berhasilKlik) {
      console.log(
        '⚠ Menu Pelayanan belum berhasil diklik.'
      );

      continue;
    }

    for (
      let tunggu = 0;
      tunggu < 20;
      tunggu++
    ) {
      if (
        await halamanPelayananSudahSiap(
          page
        )
      ) {
        console.log(
          '✓ Halaman Pelayanan siap.'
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
      '⚠ Halaman Pelayanan belum siap setelah klik.'
    );

    console.log(
      'URL sekarang:',
      page.url()
    );
  }

  console.log(
    '❌ Gagal membuka Pelayanan.'
  );

  console.log(
    'URL final:',
    page.url()
  );

  return false;
}

async function bacaNilaiFieldLokasi(
  page,
  labelText
) {
  try {
    const label =
      page
        .getByText(
          labelText,
          {
            exact: false
          }
        )
        .first();

    const labelTerlihat =
      await label
        .isVisible({
          timeout: 500
        })
        .catch(() => false);

    if (!labelTerlihat) {
      return null;
    }

    const kandidat =
      label.locator(
        'xpath=following::input[1] | following::*[@role="textbox"][1] | following::*[contains(@class,"input") or contains(@class,"select")][1]'
      ).first();

    const adaKandidat =
      await kandidat
        .isVisible({
          timeout: 500
        })
        .catch(() => false);

    if (!adaKandidat) {
      return null;
    }

    const nilaiInput =
      await kandidat
        .inputValue()
        .catch(() => null);

    if (nilaiInput) {
      return nilaiInput.trim();
    }

    const teks =
      await kandidat
        .innerText()
        .catch(() => null);

    return teks
      ? teks.trim()
      : null;
  } catch (_) {
    return null;
  }
}

async function tanganiPopupPengaturanPelayanan(
  page
) {
  for (
    let percobaanTotal = 1;
    percobaanTotal <= 3;
    percobaanTotal++
  ) {
    console.log('');
    console.log(
      `Memeriksa popup Pengaturan Pelayanan (percobaan ${percobaanTotal}/3)...`
    );

    const title =
      page
        .getByText(
          'Pengaturan Pelayanan',
          {
            exact: true
          }
        )
        .first();

    let popupMuncul =
      false;

    try {
      popupMuncul =
        await title.isVisible({
          timeout: 2000
        });
    } catch (_) {}

    if (!popupMuncul) {
      console.log(
        'Popup Pengaturan Pelayanan tidak muncul.'
      );

      return true;
    }

    console.log(
      'Popup Pengaturan Pelayanan ditemukan.'
    );

    await tungguOverlayHilang(
      page
    );

    try {
      const puskesmas =
        page
          .getByText(
            'Puskesmas',
            {
              exact: true
            }
          )
          .first();

      if (
        await puskesmas.isVisible({
          timeout: 700
        })
      ) {
        await puskesmas.click();

        console.log(
          '✓ Puskesmas dipilih.'
        );

        await page.waitForTimeout(
          300
        );
      }
    } catch (_) {}

    const simpan =
      page
        .getByRole(
          'button',
          {
            name:
              /^Simpan$/i
          }
        )
        .first();

    try {
      const memuatData =
        page
          .getByText(
            /Memuat data/i
          )
          .first();

      const adaMemuatData =
        await memuatData
          .isVisible({
            timeout: 1000
          })
          .catch(
            () => false
          );

      if (adaMemuatData) {
        console.log(
          'Menunggu data lokasi selesai dimuat...'
        );

        await memuatData
          .waitFor({
            state: 'hidden',
            timeout: 20000
          })
          .catch(
            () => {}
          );
      }
    } catch (_) {}

    let berhasilCentang =
      false;

    const labelLokasiSama =
      page
        .getByText(
          'Lokasi sama dengan puskesmas',
          {
            exact: true
          }
        )
        .first();

    // Baca status centang checkbox "Lokasi sama dengan puskesmas":
    // true / false / null (tidak bisa ditentukan).
    const statusCentang = async () => {
      try {
        return await labelLokasiSama.evaluate((el) => {
          let node = el;

          for (let i = 0; i < 5 && node; i++, node = node.parentElement) {
            const inp = node.querySelector('input[type="checkbox"]');

            if (inp) return !!inp.checked;

            const aria = node.querySelector('[role="checkbox"], [aria-checked]');

            if (aria) {
              return aria.getAttribute('aria-checked') === 'true';
            }
          }

          return null;
        });
      } catch (_) {
        return null;
      }
    };

    const klikCentang = async () => {
      // klik kotaknya (elemen sebelum/dalam label), bukan checkbox lain di halaman
      try {
        const kotak = labelLokasiSama.locator(
          'xpath=ancestor::*[self::label or self::div][.//input[@type="checkbox"] or .//*[@role="checkbox"]][1]//*[self::input[@type="checkbox"] or @role="checkbox"][1]'
        ).first();

        if (await kotak.count()) {
          await kotak.click({ force: true, timeout: 1500 });
          return;
        }
      } catch (_) {}

      await labelLokasiSama.click({ force: true, timeout: 1500 }).catch(() => {});
    };

    // Pastikan benar-benar tercentang (jangan sekadar toggle).
    for (let i = 0; i < 4; i++) {
      const st = await statusCentang();

      if (st === true) {
        berhasilCentang = true;
        break;
      }

      await klikCentang();

      await page.waitForTimeout(500);

      if ((await statusCentang()) === true) {
        berhasilCentang = true;
        break;
      }

      // status tak terbaca: cukup satu klik lalu lanjut
      if ((await statusCentang()) === null) {
        berhasilCentang = true;
        break;
      }
    }

    console.log(
      berhasilCentang
        ? '✓ "Lokasi sama dengan puskesmas" tercentang.'
        : '⚠ "Lokasi sama dengan puskesmas" belum tercentang.'
    );

    let simpanAktif =
      false;

    for (
      let percobaan = 0;
      percobaan < 25;
      percobaan++
    ) {
      simpanAktif =
        await simpan
          .isEnabled({
            timeout: 1000
          })
          .catch(
            () => false
          );

      if (simpanAktif) {
        break;
      }

      if (
        percobaan === 0 ||
        percobaan % 5 === 0
      ) {
        console.log(
          `Menunggu tombol Simpan aktif... (percobaan ${percobaan + 1})`
        );
      }

      await page
        .waitForTimeout(
          1000
        )
        .catch(
          () => {}
        );
    }

    // =====================================================
    // RECOVERY: Simpan masih disabled — kemungkinan salah satu
    // field lokasi (mis. Provinsi) gagal ter-populate otomatis.
    // Coba toggle ulang "Lokasi sama dengan puskesmas" untuk
    // memicu ulang pengambilan data lokasi.
    // =====================================================

    if (!simpanAktif) {
      console.log(
        '⚠ Tombol Simpan belum aktif. Mencoba toggle ulang "Lokasi sama dengan puskesmas"...'
      );

      try {
        // siklus hapus-centang lalu centang lagi agar data lokasi dimuat ulang
        if ((await statusCentang()) === true) {
          await klikCentang();
          await page.waitForTimeout(600);
        }

        for (let i = 0; i < 3 && (await statusCentang()) !== true; i++) {
          await klikCentang();
          await page.waitForTimeout(600);
        }

        await tungguOverlayHilang(
          page,
          8000
        );
      } catch (_) {}

      for (
        let percobaan = 0;
        percobaan < 10;
        percobaan++
      ) {
        simpanAktif =
          await simpan
            .isEnabled({
              timeout: 1000
            })
            .catch(
              () => false
            );

        if (simpanAktif) {
          console.log(
            '✓ Tombol Simpan aktif setelah toggle ulang.'
          );

          break;
        }

        await page
          .waitForTimeout(
            1000
          )
          .catch(
            () => {}
          );
      }
    }

    if (!simpanAktif) {
      const nilaiProvinsi =
        await bacaNilaiFieldLokasi(
          page,
          'Provinsi'
        );

      const nilaiKabKota =
        await bacaNilaiFieldLokasi(
          page,
          'Kabupaten/Kota'
        );

      const nilaiKecamatan =
        await bacaNilaiFieldLokasi(
          page,
          'Kecamatan'
        );

      console.log(
        'Diagnostik field lokasi:'
      );

      console.log(
        '  Provinsi:',
        nilaiProvinsi || '(kosong)'
      );

      console.log(
        '  Kabupaten/Kota:',
        nilaiKabKota || '(kosong)'
      );

      console.log(
        '  Kecamatan:',
        nilaiKecamatan || '(kosong)'
      );

      if (percobaanTotal < 3) {
        console.log(
          '⚠ Tombol Simpan tetap belum aktif. Reload halaman Pelayanan lalu mencoba lagi...'
        );

        try {
          await page.reload({
            waitUntil:
              'domcontentloaded',
            timeout:
              30000
          });
        } catch (_) {}

        await page.waitForTimeout(
          2000
        );

        await tungguHydrationAplikasi(
          page,
          8000
        );

        await tungguOverlayHilang(
          page,
          8000
        );

        continue;
      }

      console.log(
        '❌ Tombol Simpan Pengaturan belum aktif setelah menunggu & reload.'
      );

      return false;
    }

    await simpan.scrollIntoViewIfNeeded();

    await tungguOverlayHilang(
      page
    );

    await page.waitForTimeout(
      300
    );

    await simpan.click({
      force: true
    });

    console.log(
      '✓ Tombol Simpan Pengaturan Pelayanan diklik paksa.'
    );

    console.log(
      '✓ Pengaturan Pelayanan disimpan.'
    );

    await page.waitForTimeout(
      1200
    );

    return true;
  }

  console.log(
    '❌ Gagal menangani Pengaturan Pelayanan setelah beberapa percobaan.'
  );

  return false;
}

async function cariPasienPelayanan(
  page,
  nik
) {
  console.log('');
  console.log(
    'Mencari pasien di Pelayanan dengan NIK...'
  );

  // v1.9: jangan pernah mengirim nilai mentah dari antrean ke kolom NIK.
  // Spasi tak terlihat, apostrof Excel, atau karakter pemisah dibuang tepat
  // sebelum input. Hasil akhirnya tetap wajib tepat 16 digit.
  const nikBersih =
    normalisasiNik(nik);

  if (nikBersih.length !== 16) {
    console.log(
      '❌ NIK antrean tidak menjadi 16 digit setelah dinormalisasi.'
    );
    return false;
  }

  let jenisNikAktif =
    false;

  // =====================================================
  // SATUSEHAT kadang menyisakan overlay "Memuat data"
  // yang menutup pointer-events walaupun form di belakang
  // sudah aktif. Karena itu interaksi di halaman Pelayanan
  // diprioritaskan via DOM event, bukan klik mouse biasa.
  // Pola ini mengikuti pendekatan forceInput / clickElement
  // pada CKG Robot publik.
  // =====================================================

  async function klikDom(locator) {
    try {
      if (
        !(await locator.isVisible({
          timeout: 700
        }))
      ) {
        return false;
      }

      return await locator
        .evaluate(
          el => {
            el.dispatchEvent(
              new MouseEvent(
                'click',
                {
                  view: window,
                  bubbles: true,
                  cancelable: true
                }
              )
            );

            return true;
          }
        )
        .catch(() => false);
    } catch (_) {
      return false;
    }
  }

  try {
    const nikAktif =
      page
        .getByText(
          'NIK',
          {
            exact: true
          }
        )
        .first();

    if (
      await nikAktif.isVisible({
        timeout: 700
      })
    ) {
      jenisNikAktif =
        true;

      console.log(
        '✓ Jenis pencarian NIK sudah aktif.'
      );
    }
  } catch (_) {}

  if (
    !jenisNikAktif
  ) {
    try {
      const namaDropdown =
        page
          .getByText(
            'Nama',
            {
              exact: true
            }
          )
          .first();

      if (
        await klikDom(
          namaDropdown
        )
      ) {
        await page.waitForTimeout(
          250
        );

        const nikPilihan =
          page
            .getByText(
              'NIK',
              {
                exact: true
              }
            )
            .last();

        if (
          await klikDom(
            nikPilihan
          )
        ) {
          jenisNikAktif =
            true;

          console.log(
            '✓ Jenis pencarian diubah ke NIK via DOM.'
          );

          await page.waitForTimeout(
            250
          );
        }
      }
    } catch (_) {}
  }

  if (
    !jenisNikAktif
  ) {
    console.log(
      '❌ Dropdown NIK di Pelayanan gagal.'
    );

    return false;
  }

  // Prioritaskan input pencarian yang benar berdasarkan placeholder.
  let inputCari =
    page
      .locator(
        'input[placeholder*="NIK" i]'
      )
      .first();

  let adaInput =
    await inputCari
      .isVisible({
        timeout: 800
      })
      .catch(() => false);

  if (!adaInput) {
    const inputs =
      page.locator(
        'input'
      );

    const count =
      await inputs.count();

    inputCari =
      null;

    for (
      let i = count - 1;
      i >= 0;
      i--
    ) {
      const el =
        inputs.nth(i);

      try {
        if (
          !(await el.isVisible({
            timeout: 200
          }))
        ) {
          continue;
        }

        const type =
          (
            (
              await el.getAttribute(
                'type'
              )
            ) ||
            'text'
          ).toLowerCase();

        if (
          type === 'text' ||
          type === 'search'
        ) {
          inputCari =
            el;

          break;
        }
      } catch (_) {}
    }
  }

  if (!inputCari) {
    console.log(
      '❌ Input pencarian Pelayanan tidak ditemukan.'
    );

    return false;
  }

  try {
    // =====================================================
    // ALUR STABIL DARI ZIP MODULAR LAMA:
    // Native setter + event React. Jangan diganti dengan fill()/type(),
    // karena komponen SATUSEHAT dapat menampilkan nilai tetapi state
    // pencarian/validatornya tidak ikut berubah dengan benar.
    // =====================================================
    const hasilInput =
      await inputCari.evaluate(
        (el, nilai) => {
          const setter =
            Object
              .getOwnPropertyDescriptor(
                HTMLInputElement.prototype,
                'value'
              )
              .set;

          setter.call(
            el,
            String(nilai)
          );

          [
            'input',
            'change',
            'blur',
            'keyup'
          ].forEach(
            namaEvent => {
              el.dispatchEvent(
                new Event(
                  namaEvent,
                  {
                    bubbles: true
                  }
                )
              );
            }
          );

          return el.value;
        },
        nikBersih
      );

    console.log(
      'Nilai NIK di kolom:',
      hasilInput
    );

    if (
      String(hasilInput) !==
      nikBersih
    ) {
      console.log(
        '❌ Nilai NIK di kolom tidak sesuai Excel.'
      );

      return false;
    }

    await page.waitForTimeout(
      400
    );

    // Enter juga dikirim dengan urutan event DOM yang sama seperti
    // implementasi modular stabil.
    await inputCari
      .evaluate(
        el => {
          el.focus();

          const props = {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true
          };

          el.dispatchEvent(
            new KeyboardEvent(
              'keydown',
              props
            )
          );

          el.dispatchEvent(
            new KeyboardEvent(
              'keypress',
              props
            )
          );

          el.dispatchEvent(
            new KeyboardEvent(
              'keyup',
              props
            )
          );
        }
      )
      .catch(() => {});

    console.log(
      '✓ Enter pencarian NIK dikirim via DOM.'
    );

    await page.waitForTimeout(
      1500
    );

    console.log(
      '✓ NIK dicari di Pelayanan.'
    );

    return true;
  } catch (err) {
    console.log(
      '❌ Gagal mencari NIK di Pelayanan:',
      err.message
    );

    return false;
  }
}


async function cariBarisNama(
  page,
  nama
) {
  const namaTarget =
    String(nama)
      .toLowerCase()
      .replace(
        /\s+/g,
        ' '
      )
      .trim();

  const rows =
    page.locator(
      'tbody tr, [role="row"]'
    );

  const count =
    await rows.count();

  for (
    let i = 0;
    i < count;
    i++
  ) {
    const row =
      rows.nth(i);

    try {
      const txt =
        (
          await row.innerText()
        )
          .toLowerCase()
          .replace(
            /\s+/g,
            ' '
          );

      if (
        txt.includes(
          namaTarget
        )
      ) {
        return row;
      }
    } catch (_) {}
  }

  return null;
}

function normalisasiNik(value) {
  return String(value || '')
    .replace(/\D+/g, '');
}

async function cariBarisNik(
  page,
  nik,
  opsi = {}
) {
  const nikTarget =
    normalisasiNik(nik);

  if (nikTarget.length !== 16) {
    console.log(
      '❌ PENGAMAN BARIS: NIK target bukan 16 digit.'
    );
    return null;
  }

  // Tabel React milik ketiga tab tetap dapat berada di DOM walaupun
  // tabnya sedang tersembunyi. Pencarian global tanpa isVisible() membuat
  // baris dari tab lain ikut dihitung, sehingga baris yang tampak di tab
  // aktif justru dianggap tidak unik/tidak ditemukan.
  const selectorBaris =
    'tbody tr, [role="row"], [data-row-key], .ant-table-row';
  const maksPercobaan = 3;
  const jedaMs = 120;

  for (
    let percobaan = 1;
    percobaan <= maksPercobaan;
    percobaan++
  ) {
    // Ambil locator baru pada setiap percobaan agar tidak memakai hasil
    // DOM lama ketika React selesai merender setelah perpindahan tab.
    const rows =
      page.locator(selectorBaris);
    const count =
      await rows.count();
    const cocok = [];
    let jumlahTerlihat = 0;
    let adaNikTercetak = false;
    let adaNamaCocok = false;

    for (
      let i = 0;
      i < count;
      i++
    ) {
      const row =
        rows.nth(i);

      try {
        let terlihat = true;

        // Fallback true hanya dipakai oleh mock unit-test lama yang tidak
        // mempunyai isVisible(); Playwright produksi selalu memilikinya.
        if (
          row &&
          typeof row.isVisible === 'function'
        ) {
          terlihat =
            await row
              .isVisible({ timeout: 100 })
              .catch(() => false);
        }

        if (!terlihat) {
          continue;
        }

        jumlahTerlihat++;

        const text =
          await row.innerText();
        const kandidatNik =
          ekstrakKandidatNik(text);

        if (kandidatNik.size > 0) {
          adaNikTercetak = true;
        }

        if (
          opsi.namaInti &&
          normalisasiNamaDetail(text).includes(opsi.namaInti)
        ) {
          adaNamaCocok = true;
        }

        if (kandidatNik.has(nikTarget)) {
          cocok.push({
            row,
            text: String(text || '')
              .replace(/\s+/g, ' ')
              .trim()
          });
        }
      } catch (_) {}
    }

    // Tabel tidak mencetak NIK, tetapi baris dengan nama pasien sudah tampil:
    // tidak ada gunanya menunggu NIK muncul; pakai pencocokan nama (tetap dijaga unik).
    if (
      cocok.length === 0 &&
      opsi.namaInti &&
      !adaNikTercetak &&
      adaNamaCocok
    ) {
      return null;
    }

    if (
      percobaan === 1 ||
      cocok.length > 0 ||
      percobaan === maksPercobaan
    ) {
      console.log(
        `[DETEKSI BARIS] percobaan ${percobaan}/${maksPercobaan}; seluruh=${count}; terlihat=${jumlahTerlihat}; NIK cocok=${cocok.length}.`
      );
    }

    if (cocok.length === 1) {
      console.log(
        '[DETEKSI BARIS] Baris terlihat yang cocok: ' +
          cocok[0].text.slice(0, 240)
      );
      return cocok[0].row;
    }

    if (cocok.length > 1) {
      console.log(
        `❌ PENGAMAN BARIS: NIK target muncul pada ${cocok.length} baris yang sama-sama terlihat. Tidak ada tombol yang diklik.`
      );
      return null;
    }

    if (percobaan < maksPercobaan) {
      if (
        page &&
        typeof page.waitForTimeout === 'function'
      ) {
        await page
          .waitForTimeout(jedaMs)
          .catch(() => {});
      } else {
        await Promise.resolve();
      }
    }
  }

  console.log(
    '❌ PENGAMAN BARIS: tidak ada baris TERLIHAT dengan NIK target setelah menunggu render tabel.'
  );
  return null;
}

async function cariBarisNamaTerlihat(
  page,
  nama
) {
  const namaInti =
    normalisasiNamaInti(nama);

  if (!namaInti) {
    return null;
  }

  const rows =
    page.locator(
      'tbody tr, [role="row"], [data-row-key], .ant-table-row'
    );
  const count =
    await rows.count();
  const cocok = [];

  for (
    let i = 0;
    i < count;
    i++
  ) {
    const row =
      rows.nth(i);

    try {
      let terlihat = true;

      if (
        row &&
        typeof row.isVisible === 'function'
      ) {
        terlihat =
          await row
            .isVisible({ timeout: 100 })
            .catch(() => false);
      }

      if (!terlihat) {
        continue;
      }

      const text =
        await row.innerText();
      const teksNormal =
        normalisasiNamaDetail(text);

      if (teksNormal.includes(namaInti)) {
        cocok.push(row);
      }
    } catch (_) {}
  }

  if (cocok.length === 1) {
    console.log(
      '⚠ NIK tidak tercetak pada row; memakai satu-satunya row TERLIHAT dengan nama inti yang cocok.'
    );
    return cocok[0];
  }

  if (cocok.length > 1) {
    console.log(
      `❌ PENGAMAN BARIS: nama target cocok pada ${cocok.length} row terlihat. Tidak ada tombol yang diklik.`
    );
  }

  return null;
}

// Cari baris pasien dengan SABAR: setelah tiket diketik / tab diganti, tabel kadang masih menampilkan
// daftar lama atau belum difilter. Ulangi sampai baris ketemu, atau isi tabel sudah stabil (tak berubah
// ~1,8 dtk dan tidak "memuat") -> baru dianggap benar-benar tidak ada di tab ini.
async function cariBarisIdentitas(
  page,
  patient,
  opsi = {}
) {
  const maxMs = opsi.maxMs || 7000;
  const stabilMs = opsi.stabilMs || 1800;
  const kunciTiket = String((patient && patient.nomorTiket) || '').toLowerCase().replace(/\s+/g, '');
  const maxBelumTersaringMs = 14000;
  const mulai = Date.now();
  let prev = null;
  let sejak = Date.now();
  const asli = console.log;

  while (true) {
    let row = null;
    console.log = () => {};
    try {
      row = await cariBarisIdentitasSekali(page, patient);
    } finally {
      console.log = asli;
    }
    if (row) {
      return cariBarisIdentitasSekali(page, patient);   // ulang sekali (bersuara) untuk log + verifikasi
    }

    const belumTersaring = kunciTiket
      ? await page.evaluate((kt) => {
          const baris = [...document.querySelectorAll('tbody tr, [role="row"]')]
            .filter((r) => r.offsetParent !== null && r.querySelector('td, [role="cell"]'))
            .map((r) => (r.innerText || '').toLowerCase().replace(/\s+/g, ''));
          const kosong = baris.some((b) => /tidakditemukan|tidakadadata|belumadadata/.test(b));
          // lebih dari satu baris data dan tak satu pun memuat tiket = daftar penuh, filter belum diterapkan
          return !kosong && baris.length > 1 && !baris.some((b) => b.includes(kt));
        }, kunciTiket).catch(() => false)
      : false;

    const snap = await page.evaluate(() => {
      const t = (document.body ? document.body.innerText : '').toLowerCase();
      const memuat = /memuat data|loading/.test(t);
      const baris = [...document.querySelectorAll('tbody tr, [role="row"]')]
        .filter((r) => r.offsetParent !== null && r.querySelector('td, [role="cell"]'))
        .map((r) => (r.innerText || '').replace(/\s+/g, ' ').trim()).join('#');
      const kosong = /tidak ditemukan|tidak ada data|belum ada data/.test(t);
      return memuat ? 'MEMUAT' : baris + '|' + kosong;
    }).catch(() => 'ERR');

    if (snap !== prev || snap === 'MEMUAT') {
      prev = snap;
      sejak = Date.now();
    }
    if (belumTersaring && Date.now() - mulai < maxBelumTersaringMs) {
      await page.waitForTimeout(300).catch(() => {});
      continue;
    }
    if (Date.now() - mulai >= maxMs || Date.now() - sejak >= stabilMs) {
      return cariBarisIdentitasSekali(page, patient);   // putusan akhir (bersuara)
    }
    await page.waitForTimeout(250).catch(() => {});
  }
}

// Baris tabel TUNGGAL yang terlihat, berisi sel data (bukan baris "tidak ditemukan"), dan memuat nomor tiket.
async function cariBarisTiketTunggal(
  page,
  tiket
) {
  const kunci =
    String(tiket || '')
      .toLowerCase()
      .replace(/\s+/g, '');

  if (!kunci) {
    return null;
  }

  const rows =
    page.locator(
      'tbody tr, [role="row"], .ant-table-row'
    );
  const count =
    await rows.count().catch(() => 0);
  const cocok = [];
  const cuplikan = [];

  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);

    try {
      const terlihat =
        await row
          .isVisible({ timeout: 100 })
          .catch(() => false);

      if (!terlihat) {
        continue;
      }

      const text =
        String(await row.innerText() || '')
          .replace(/\s+/g, ' ')
          .trim();
      cuplikan.push(text.slice(0, 160));

      if (/tidak ditemukan|tidak ada data|belum ada data/i.test(text)) {
        continue;
      }

      const sel =
        await row
          .locator('td, [role="cell"]')
          .count()
          .catch(() => 0);

      if (
        sel >= 3 &&
        text.toLowerCase().replace(/\s+/g, '').includes(kunci)
      ) {
        cocok.push(row);
      }
    } catch (_) {}
  }

  if (cocok.length === 1) {
    return cocok[0];
  }

  if (cuplikan.length) {
    console.log(
      '[DETEKSI BARIS] Baris terlihat (tidak dipilih): ' +
        cuplikan.slice(0, 3).join(' || ')
    );
  }

  return null;
}

async function cariBarisIdentitasSekali(
  page,
  patient
) {
  // NIK adalah kunci utama. Jangan memilih baris dari nama saja: nama
  // dapat sama dan tabel dapat masih memuat hasil pencarian sebelumnya.
  let viaTiket = false;
  let row =
    await cariBarisNik(
      page,
      patient.nik,
      { namaInti: normalisasiNamaInti(patient.namaLengkap) }
    );

  if (!row) {
    // Beberapa versi tabel hanya menampilkan nama/status setelah filter
    // NIK, tanpa mencetak NIK pada row. Fallback ini tetap dibatasi pada
    // row visible dan hanya diterima jika tepat satu nama inti yang cocok.
    row =
      await cariBarisNamaTerlihat(
        page,
        patient.namaLengkap
      );

    // Pengaman tambahan: pencarian di halaman ini memakai NOMOR TIKET (unik). Bila NIK tidak tercetak dan
    // ejaan nama di SATUSEHAT berbeda dari PUSAKA, terima baris TUNGGAL yang memuat nomor tiket itu.
    // Identitas tetap diverifikasi lagi (NIK) di halaman detail sebelum ada yang diisi.
    if (!row) {
      row =
        await cariBarisTiketTunggal(
          page,
          patient.nomorTiket
        );

      if (!row) {
        return null;
      }

      viaTiket = true;
    }
  }

  try {
    if (viaTiket) {
      console.log(
        '⚠ Nama di SATUSEHAT berbeda dari PUSAKA; baris dipilih lewat Nomor Tiket (satu-satunya baris). NIK diverifikasi di halaman detail.'
      );
      return row;
    }

    const rowText =
      await row.innerText();
    const namaTarget =
      normalisasiNamaDetail(
        patient.namaLengkap
      );
    const namaInti =
      normalisasiNamaInti(
        patient.namaLengkap
      );
    const teksNormal =
      normalisasiNamaDetail(
        rowText
      );
    const namaCocok =
      !namaTarget ||
      teksNormal.includes(namaTarget) ||
      (
        namaInti &&
        teksNormal.includes(namaInti)
      );

    if (!namaCocok) {
      console.log(
        '❌ PENGAMAN BARIS: NIK ditemukan, tetapi nama pada baris berbeda. Baris tidak akan diklik.'
      );
      return null;
    }

    console.log(
      '✓ Satu baris pasien ditemukan; NIK dan nama terverifikasi.'
    );
    return row;
  } catch (_) {
    return null;
  }
}

// v1.7: NIK diambil sebagai kelompok 16 digit yang NYATA (utuh pada satu
// kalimat/baris teks), bukan hasil menggabungkan seluruh digit pada
// halaman. Ini mencegah angka tanggal/jumlah/data medis yang kebetulan
// bersebelahan membentuk NIK palsu.
function ekstrakKandidatNik(text) {
  const hasil = new Set();

  if (!text) {
    return hasil;
  }

  // Pola 1: 16 digit berurutan tanpa pemisah, dijaga agar tidak
  // memotong dari/menyambung ke angka lain yang lebih panjang.
  const polaPolos =
    /(?<!\d)\d{16}(?!\d)/g;
  let m;
  while ((m = polaPolos.exec(text))) {
    hasil.add(m[0]);
  }

  // Pola 2: NIK ditampilkan berkelompok 4-4-4-4 dengan pemisah
  // spasi/titik/strip, mis. "1234 5678 9012 3456".
  const polaKelompok =
    /(?<!\d)\d{4}[ .\-]\d{4}[ .\-]\d{4}[ .\-]\d{4}(?!\d)/g;
  while ((m = polaKelompok.exec(text))) {
    hasil.add(normalisasiNik(m[0]));
  }

  return hasil;
}

// v1.7: normalisasi nama untuk pencocokan longgar (huruf kecil, spasi
// dirapikan, tanda baca/gelar ditoleransi) — pola yang sama dengan
// cariBarisNama() yang sudah terbukti bekerja pada tabel Pelayanan.
function normalisasiNamaDetail(nama) {
  return String(nama || '')
    .toLowerCase()
    .replace(/[.,'"()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Untuk verifikasi sekunder pada tabel. Portal kadang menampilkan nama
// tanpa gelar, sedangkan PUSAKA menyimpan nama beserta gelar setelah koma.
// NIK tetap menjadi kunci utama; nama inti hanya mencegah penolakan palsu.
function normalisasiNamaInti(nama) {
  const sebelumGelar =
    String(nama || '')
      .split(',')[0];

  return normalisasiNamaDetail(
    sebelumGelar
  );
}

async function verifikasiIdentitasDetail(
  page,
  patient
) {
  const nikTarget =
    normalisasiNik(
      patient && patient.nik
    );

  if (nikTarget.length !== 16) {
    console.log(
      '❌ PENGAMAN IDENTITAS: NIK antrean PUSAKA tidak valid (bukan 16 digit).'
    );
    return false;
  }

  const namaTarget =
    normalisasiNamaDetail(
      patient && patient.namaLengkap
    );

  let nikLainDitemukan = false;
  let namaTerlihat = false;

  for (const frame of page.frames()) {
    try {
      const text =
        await frame
          .locator('body')
          .innerText({
            timeout: 1500
          });

      const kandidatNik =
        ekstrakKandidatNik(text);

      if (kandidatNik.size > 0) {
        if (kandidatNik.has(nikTarget)) {
          console.log(
            '✓ NIK halaman detail cocok dengan antrean PUSAKA.'
          );
          return true;
        }

        // Frame ini menampilkan NIK 16 digit yang nyata, tetapi
        // berbeda dari target. Ini identitas berbeda yang sebenarnya,
        // bukan sekadar "tidak tampil" — tetap catat dan blokir.
        nikLainDitemukan = true;
        continue;
      }

      if (
        namaTarget &&
        text
          .toLowerCase()
          .replace(/[.,'"()]/g, ' ')
          .replace(/\s+/g, ' ')
          .includes(namaTarget)
      ) {
        namaTerlihat = true;
      }
    } catch (_) {}
  }

  if (nikLainDitemukan) {
    console.log(
      '❌ PENGAMAN IDENTITAS: identitas halaman detail berbeda dengan antrean PUSAKA.'
    );
    return false;
  }

  if (namaTerlihat) {
    console.log(
      '✓ NIK tidak ditampilkan pada detail; nama pasien cocok.'
    );
    return true;
  }

  console.log(
    '❌ PENGAMAN IDENTITAS: NIK pada halaman detail tidak cocok atau tidak dapat diverifikasi.'
  );
  console.log(
    '❌ Pemeriksaan pasien ini dihentikan sebelum pengisian data.'
  );

  return false;
}

// Menunggu tabel Pelayanan berhenti berubah (dipakai setelah pindah tab / pencarian).
async function tungguTabelStabil(
  page,
  { minMs = 150, maxMs = 1500, maksBaris = 1 } = {}
) {
  const mulai = Date.now();
  let prev = null;
  let sama = 0;

  while (Date.now() - mulai < maxMs) {
    const sig = await page
      .evaluate(() => {
        const rows = [...document.querySelectorAll('tbody tr, [role="row"]')]
          .filter((r) => r.offsetParent !== null && r.querySelector('td, [role="cell"]'));
        return { n: rows.length, t: rows.map((r) => r.innerText).join('¶') };
      })
      .catch(() => null);

    if (sig) {
      const kunci = sig.n + '|' + sig.t;
      if (kunci === prev) sama++;
      else { sama = 0; prev = kunci; }
      if (sama >= 2 && Date.now() - mulai >= minMs && sig.n <= maksBaris) return true;
    }

    await page.waitForTimeout(80);
  }

  return false;
}

// Menunggu isi tab Pelayanan benar-benar siap: tidak ada "Memuat data", lalu ada baris data
// atau keterangan kosong ("tidak ditemukan"), dengan kondisi sama pada 3 pembacaan berturut-turut.
async function tungguHasilTab(page, maxMs = 9000) {
  const mulai = Date.now();
  let prev = '';
  let sama = 0;
  while (Date.now() - mulai < maxMs) {
    const st = await page.evaluate(() => {
      const t = (document.body ? document.body.innerText : '').toLowerCase();
      const memuat = /memuat data|loading/.test(t);
      const baris = [...document.querySelectorAll('tbody tr, [role="row"]')]
        .filter((r) => r.offsetParent !== null && r.querySelector('td, [role="cell"]')).length;
      const kosong = /tidak ditemukan|tidak ada data|belum ada data/.test(t);
      return { memuat, baris, kosong };
    }).catch(() => null);
    if (st && !st.memuat && (st.baris > 0 || st.kosong)) {
      const k = st.baris + '|' + st.kosong;
      if (k === prev) sama++; else { sama = 0; prev = k; }
      if (sama >= 2) return true;
    } else {
      sama = 0;
      prev = '';
    }
    await page.waitForTimeout(120);
  }
  return false;
}

async function klikTab(
  page,
  namaTab
) {
  const tab =
    page
      .getByText(
        namaTab,
        {
          exact: true
        }
      )
      .first();

  try {
    if (
      await tab.isVisible({
        timeout: 1000
      })
    ) {
      // DOM click agar tetap bekerja bila overlay stale
      // menutup pointer-events.
      const diklik =
        await tab
          .evaluate(
            el => {
              el.dispatchEvent(
                new MouseEvent(
                  'click',
                  {
                    view: window,
                    bubbles: true,
                    cancelable: true
                  }
                )
              );

              return true;
            }
          )
          .catch(
            () => false
          );

      if (!diklik) {
        return false;
      }

      console.log(
        `✓ Membuka tab ${namaTab} via DOM.`
      );

      await tungguTabelStabil(page, { minMs: 150, maxMs: 1500, maksBaris: 1 });
      // Tabel kosong sesaat saat data tab baru masih dimuat: tunggu sampai ada baris data
      // ATAU pesan "tidak ditemukan" benar-benar tampil (bukan sekadar tabel kosong sementara).
      await tungguHasilTab(page, 9000);

      return true;
    }
  } catch (_) {}

  return false;
}


// =====================================================
// PATCH v1.1 (BUGFIX KLIK "MULAI"):
//
// Sebelumnya, dispatchEvent(new MouseEvent('click')) dianggap
// otomatis berhasil begitu berhasil dikirim ke DOM. Ini TIDAK
// membuktikan bahwa aplikasi React benar-benar memproses klik
// tersebut dan melakukan navigasi ke halaman detail.
//
// Sekarang tombol "Mulai" DICARI HANYA di dalam row pasien yang
// sudah ditemukan (tidak ada locator/tombol global), lalu:
//   1) klik browser Playwright asli (scrollIntoViewIfNeeded + click())
//   2) fallback click({ force: true }) bila click biasa gagal terkirim
//   3) dispatchEvent DOM hanya sebagai fallback TERAKHIR
// Setelah setiap klik, hasilnya diverifikasi nyata (URL berubah dari
// /ckg-pelayanan, ATAU tab/popup baru muncul, ATAU halaman detail
// sudah terdeteksi) sebelum dianggap berhasil. Jika klik pertama
// tidak menghasilkan perubahan, diulang HANYA pada tombol Mulai di
// row yang sama (tidak pernah mencari tombol pasien lain).
// =====================================================

async function tungguKonfirmasiNavigasiMulai(
  page,
  urlSebelum,
  jumlahTabSebelum,
  batasMs
) {
  const waktuMulai =
    Date.now();

  while (
    Date.now() - waktuMulai <
    batasMs
  ) {
    const urlBerubah =
      page.url() !==
      urlSebelum;

    if (urlBerubah) {
      return true;
    }

    const jumlahTabSekarang =
      page
        .context()
        .pages()
        .length;

    if (
      jumlahTabSekarang >
      jumlahTabSebelum
    ) {
      return true;
    }

    const indikatorDetail =
      await indikatorHalamanDetailTerlihat(
        page
      ).catch(
        () => null
      );

    if (indikatorDetail) {
      return true;
    }

    await page.waitForTimeout(
      100
    );
  }

  return false;
}

async function klikMulaiTabel(
  row
) {
  const kandidat = [
    row.getByRole(
      'button',
      {
        name:
          /^Mulai$/i
      }
    ),

    row.locator(
      'button',
      {
        hasText:
          /^Mulai$/i
      }
    ),

    row
      .locator(
        'button, a, [role="button"]'
      )
      .filter({
        hasText:
          /^Mulai$/i
      })
  ];

  let tombol = null;

  for (
    const loc
    of kandidat
  ) {
    try {
      const el =
        loc.first();

      if (
        await el.isVisible({
          timeout: 800
        }).catch(
          () => false
        )
      ) {
        tombol = el;

        break;
      }
    } catch (_) {}
  }

  if (!tombol) {
    console.log(
      '❌ Tombol Mulai di tabel tidak ditemukan.'
    );

    return false;
  }

  const page =
    row.page();

  const urlSebelum =
    page.url();

  const jumlahTabSebelum =
    page
      .context()
      .pages()
      .length;

  const cobaKlikBrowser =
    async opsi => {
      try {
        await tombol
          .scrollIntoViewIfNeeded();

        await tombol.click(
          opsi
        );

        return true;
      } catch (_) {
        return false;
      }
    };

  const cekNavigasi =
    batasMs =>
      tungguKonfirmasiNavigasiMulai(
        page,
        urlSebelum,
        jumlahTabSebelum,
        batasMs
      );

  // Percobaan 1: klik browser biasa, fallback force jika gagal terkirim.
  let terkirim =
    await cobaKlikBrowser({
      timeout: 5000
    });

  if (!terkirim) {
    terkirim =
      await cobaKlikBrowser({
        timeout: 5000,
        force: true
      });
  }

  if (terkirim) {
    console.log(
      '✓ Tombol Mulai pada baris pasien diklik dengan klik browser.'
    );

    if (
      await cekNavigasi(4000)
    ) {
      console.log(
        '✓ Navigasi detail terkonfirmasi.'
      );

      return true;
    }

    console.log(
      '⚠ Klik browser terkirim tetapi belum ada perubahan. Mengulang pada tombol Mulai yang sama...'
    );

    // Percobaan ulang: HANYA pada tombol Mulai di row pasien yang sama.
    terkirim =
      await cobaKlikBrowser({
        timeout: 5000,
        force: true
      });

    if (
      terkirim &&
      (await cekNavigasi(5000))
    ) {
      console.log(
        '✓ Navigasi detail terkonfirmasi pada percobaan ulang.'
      );

      return true;
    }
  }

  // Fallback terakhir: dispatchEvent DOM (perilaku lama), tetap
  // diverifikasi sebelum dianggap berhasil.
  console.log(
    '⚠ Klik browser belum menghasilkan navigasi. Mencoba fallback dispatchEvent DOM...'
  );

  const diklikDom =
    await tombol
      .evaluate(
        node => {
          node.dispatchEvent(
            new MouseEvent(
              'click',
              {
                view: window,
                bubbles: true,
                cancelable: true
              }
            )
          );

          return true;
        }
      )
      .catch(
        () => false
      );

  if (
    diklikDom &&
    (await cekNavigasi(5000))
  ) {
    console.log(
      '✓ Tombol Mulai pada baris pasien diklik via DOM (fallback) dan navigasi terkonfirmasi.'
    );

    return true;
  }

  console.log(
    '❌ Klik Mulai terkirim tetapi tidak menghasilkan navigasi.'
  );

  return false;
}

async function klikAksiPasienTidakDipakaiV17(
  page,
  row,
  nik
) {
  // Jalur lama tetap dicoba lebih dahulu karena sudah terbukti bekerja
  // pada tampilan tabel SATUSEHAT sebelumnya.
  if (
    await klikMulaiTabel(
      row,
      false
    )
  ) {
    return true;
  }

  const nikTarget =
    normalisasiNik(nik);

  if (nikTarget.length !== 16) {
    console.log(
      '❌ NIK target tidak valid. Tombol aksi tidak akan diklik.'
    );
    return false;
  }

  // Pada beberapa versi halaman, tombol aksi bukan anak langsung <tr>.
  // Cari container terdekat yang memuat NIK target, lalu klik hanya aksi
  // aman di container itu. Ini mencegah tombol milik pasien lain terpilih.
  const hasil =
    await page
      .evaluate(
        targetNik => {
          const digits = value =>
            String(value || '')
              .replace(/\D+/g, '');

          const terlihat = element => {
            if (!element) return false;
            const style =
              window.getComputedStyle(element);
            const rect =
              element.getBoundingClientRect();
            return (
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              Number(style.opacity || 1) !== 0 &&
              rect.width > 0 &&
              rect.height > 0
            );
          };

          const labelAksi = element =>
            [
              element.innerText,
              element.textContent,
              element.getAttribute('aria-label'),
              element.getAttribute('title'),
              element.getAttribute('data-testid')
            ]
              .filter(Boolean)
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim()
              .toLowerCase();

          const polaAksi =
            /(^|\s)(mulai|lanjutkan|buka|detail|periksa)(\s|$)/i;
          const polaBahaya =
            /(hapus|delete|batal|batalkan|selesai|keluar|logout)/i;
          const selectorAksi =
            'button, a, [role="button"], [onclick]';

          document
            .querySelectorAll('[data-pusaka-ckg-action]')
            .forEach(
              element =>
                element.removeAttribute(
                  'data-pusaka-ckg-action'
                )
            );

          const tandaiAksi = element => {
            element.setAttribute(
              'data-pusaka-ckg-action',
              'target'
            );
            element.scrollIntoView({
              block: 'center',
              inline: 'center'
            });
          };

          const semuaContainer =
            Array.from(
              document.querySelectorAll(
                'tbody tr, [role="row"], [data-row-key], .ant-table-row'
              )
            );

          let identitas =
            semuaContainer.find(
              element =>
                digits(element.innerText)
                  .includes(targetNik)
            );

          if (!identitas) {
            const semuaElemen =
              Array.from(
                document.querySelectorAll(
                  'td, [role="cell"], div, span'
                )
              );
            identitas =
              semuaElemen.find(
                element =>
                  terlihat(element) &&
                  digits(element.innerText) === targetNik
              );
          }

          if (!identitas) {
            return {
              ok: false,
              reason: 'NIK_TIDAK_ADA_DI_CONTAINER'
            };
          }

          let scope = identitas;

          for (
            let tingkat = 0;
            scope && tingkat < 8;
            tingkat++, scope = scope.parentElement
          ) {
            const angkaScope =
              digits(scope.innerText);

            if (!angkaScope.includes(targetNik)) {
              continue;
            }

            const kandidat =
              Array.from(
                scope.querySelectorAll(selectorAksi)
              )
                .filter(terlihat)
                .filter(
                  element =>
                    !element.disabled &&
                    element.getAttribute('aria-disabled') !== 'true'
                );

            const aksiBernama =
              kandidat.filter(
                element => {
                  const label =
                    labelAksi(element);
                  return (
                    polaAksi.test(label) &&
                    !polaBahaya.test(label)
                  );
                }
              );

            if (aksiBernama.length === 1) {
              tandaiAksi(
                aksiBernama[0]
              );
              return {
                ok: true,
                method: 'CONTAINER_BERNAMA',
                label: labelAksi(aksiBernama[0])
              };
            }

            // Bila tombol hanya berupa ikon, izinkan satu-satunya aksi
            // nonbahaya pada container pasien yang sudah terverifikasi.
            const aksiAman =
              kandidat.filter(
                element =>
                  !polaBahaya.test(
                    labelAksi(element)
                  )
              );

            if (aksiAman.length === 1) {
              tandaiAksi(
                aksiAman[0]
              );
              return {
                ok: true,
                method: 'CONTAINER_TUNGGAL',
                label: labelAksi(aksiAman[0]) || 'ikon aksi'
              };
            }
          }

          // Fallback terakhir hanya berlaku saat hasil pencarian benar-benar
          // menyisakan satu aksi bernama dan NIK target ada pada halaman.
          if (
            !digits(document.body.innerText)
              .includes(targetNik)
          ) {
            return {
              ok: false,
              reason: 'NIK_TIDAK_ADA_DI_HALAMAN'
            };
          }

          const aksiGlobal =
            Array.from(
              document.querySelectorAll(selectorAksi)
            )
              .filter(terlihat)
              .filter(
                element => {
                  const label =
                    labelAksi(element);
                  return (
                    !element.disabled &&
                    element.getAttribute('aria-disabled') !== 'true' &&
                    polaAksi.test(label) &&
                    !polaBahaya.test(label)
                  );
                }
              );

          if (aksiGlobal.length === 1) {
            tandaiAksi(
              aksiGlobal[0]
            );
            return {
              ok: true,
              method: 'GLOBAL_TUNGGAL',
              label: labelAksi(aksiGlobal[0])
            };
          }

          return {
            ok: false,
            reason:
              `AKSI_AMAN_TIDAK_TUNGGAL_${aksiGlobal.length}`
          };
        },
        nikTarget
      )
      .catch(
        error => ({
          ok: false,
          reason:
            `EVALUATE_${error.message}`
        })
      );

  if (hasil.ok) {
    const target =
      page
        .locator(
          '[data-pusaka-ckg-action="target"]'
        )
        .first();

    let diklik = false;

    try {
      await target
        .scrollIntoViewIfNeeded();
      await target.click({
        timeout: 5000
      });
      diklik = true;
    } catch (_) {
      try {
        await target.click({
          force: true,
          timeout: 3000
        });
        diklik = true;
      } catch (_) {}
    }

    if (!diklik) {
      console.log(
        '❌ Target aksi ditemukan, tetapi klik browser gagal.'
      );
      return false;
    }

    console.log(
      `✓ Target aksi pasien diklik dengan klik browser (${hasil.method}: ${hasil.label}).`
    );

    if (
      hasil.method ===
      'CONTAINER_TUNGGAL'
    ) {
      // Ikon tunggal adalah pembuka menu. Setelah ikon diklik, jangan
      // mencari selector lain: tunggu teks persis "Mulai", lalu klik.
      const teksMulai =
        page.getByText(
          /^\s*Mulai\s*$/i
        );

      let tombolMulai = null;

      for (
        let tunggu = 0;
        tunggu < 12;
        tunggu++
      ) {
        const jumlah =
          await teksMulai.count();

        for (
          let i = jumlah - 1;
          i >= 0;
          i--
        ) {
          const kandidat =
            teksMulai.nth(i);

          if (
            await kandidat
              .isVisible({
                timeout: 150
              })
              .catch(() => false)
          ) {
            tombolMulai =
              kandidat;
            break;
          }
        }

        if (tombolMulai) {
          break;
        }

        await page.waitForTimeout(
          200
        );
      }

      if (!tombolMulai) {
        console.log(
          '❌ Menu terbuka, tetapi tulisan Mulai belum ditemukan.'
        );
        return false;
      }

      let mulaiDiklik = false;

      try {
        await tombolMulai.click({
          timeout: 5000
        });
        mulaiDiklik = true;
      } catch (_) {
        try {
          await tombolMulai.click({
            force: true,
            timeout: 3000
          });
          mulaiDiklik = true;
        } catch (_) {}
      }

      if (!mulaiDiklik) {
        console.log(
          '❌ Tulisan Mulai ditemukan, tetapi gagal diklik.'
        );
        return false;
      }

      console.log(
        '✓ Menu Mulai diklik langsung.'
      );
    }

    return true;
  }

  console.log(
    '❌ Tombol aksi pasien tidak ditemukan secara aman.'
  );
  console.log(
    `Diagnostik tombol: ${hasil.reason}`
  );

  return false;
}

// v1.8: aksi pasien hanya boleh berasal dari baris yang memuat NIK exact.
// Fungsi lama di atas sengaja tidak dipanggil lagi karena dapat naik ke
// container tabel dan akhirnya mengambil ikon milik pasien lain.
async function klikAksiPasien(
  page,
  row,
  nik
) {
  const nikTarget =
    normalisasiNik(nik);

  if (nikTarget.length !== 16) {
    console.log(
      '❌ NIK target tidak valid. Tombol aksi tidak akan diklik.'
    );
    return false;
  }

  // Verifikasi ulang tepat sebelum klik agar locator stale tidak pernah
  // diwariskan menjadi klik pada pasien berikutnya.
  const rowText =
    await row
      .innerText()
      .catch(() => '');

  if (
    !ekstrakKandidatNik(rowText)
      .has(nikTarget)
  ) {
    console.log(
      '❌ PENGAMAN AKSI: NIK tidak ada pada baris yang sama dengan tombol.'
    );
    return false;
  }

  // Bila tombol Mulai memang tertulis langsung pada row, jalur ini paling
  // sederhana dan tetap sepenuhnya terikat pada row target.
  if (
    await klikMulaiTabel(
      row,
      false
    )
  ) {
    return true;
  }

  // Untuk tampilan yang memakai ikon tiga-titik, prioritaskan cell aksi
  // terakhir. Fallback terakhir masih di dalam row yang sama, bukan pada
  // ancestor/container/global. Harus tepat satu kandidat terlihat.
  const daftarSelector = [
    'td:last-child button, td:last-child a, td:last-child [role="button"]',
    '[role="cell"]:last-child button, [role="cell"]:last-child a, [role="cell"]:last-child [role="button"]',
    'button, a, [role="button"]'
  ];

  let target = null;

  for (const selector of daftarSelector) {
    const daftar =
      row.locator(selector);
    const terlihat = [];
    const jumlah =
      await daftar.count();

    for (
      let i = 0;
      i < jumlah;
      i++
    ) {
      const el = daftar.nth(i);

      if (
        await el
          .isVisible({
            timeout: 150
          })
          .catch(() => false)
      ) {
        terlihat.push(el);
      }
    }

    if (terlihat.length === 1) {
      target = terlihat[0];
      break;
    }

    if (terlihat.length > 1) {
      console.log(
        `❌ PENGAMAN AKSI: ada ${terlihat.length} tombol di baris target; bot tidak menebak.`
      );
      return false;
    }
  }

  if (!target) {
    console.log(
      '❌ Tombol/ikon aksi tidak ditemukan di dalam baris pasien target.'
    );
    return false;
  }

  const teksMulaiGlobal =
    page.getByText(
      /^\s*Mulai\s*$/i
    );
  let mulaiTerlihatSebelum = 0;
  const jumlahMulaiSebelum =
    await teksMulaiGlobal.count();

  for (
    let i = 0;
    i < jumlahMulaiSebelum;
    i++
  ) {
    if (
      await teksMulaiGlobal
        .nth(i)
        .isVisible({ timeout: 100 })
        .catch(() => false)
    ) {
      mulaiTerlihatSebelum++;
    }
  }

  if (mulaiTerlihatSebelum > 0) {
    console.log(
      '❌ PENGAMAN AKSI: menu Mulai sudah terbuka sebelum ikon target diklik.'
    );
    return false;
  }

  let ikonDiklik = false;

  try {
    await target.scrollIntoViewIfNeeded();
    await target.click({
      timeout: 5000
    });
    ikonDiklik = true;
  } catch (_) {
    try {
      await target.click({
        force: true,
        timeout: 3000
      });
      ikonDiklik = true;
    } catch (_) {}
  }

  if (!ikonDiklik) {
    console.log(
      '❌ Ikon aksi pada baris target ditemukan, tetapi gagal diklik.'
    );
    return false;
  }

  console.log(
    '✓ Ikon aksi diklik dari baris dengan NIK target yang sama.'
  );

  // Menu SATUSEHAT dapat berupa div/span tanpa role. Karena sebelum klik
  // sudah dipastikan tidak ada teks Mulai terlihat, tepat satu teks Mulai
  // yang baru muncul sekarang pasti berasal dari ikon row target.
  const menuMulai =
    teksMulaiGlobal;

  let tombolMulai = null;

  for (
    let tunggu = 0;
    tunggu < 12;
    tunggu++
  ) {
    const terlihat = [];
    const jumlah =
      await menuMulai.count();

    for (
      let i = 0;
      i < jumlah;
      i++
    ) {
      const kandidat =
        menuMulai.nth(i);

      if (
        await kandidat
          .isVisible({
            timeout: 150
          })
          .catch(() => false)
      ) {
        terlihat.push(kandidat);
      }
    }

    if (terlihat.length === 1) {
      tombolMulai = terlihat[0];
      break;
    }

    if (terlihat.length > 1) {
      console.log(
        '❌ PENGAMAN AKSI: lebih dari satu menu Mulai terlihat.'
      );
      return false;
    }

    await page.waitForTimeout(
      200
    );
  }

  if (!tombolMulai) {
    console.log(
      '❌ Menu Mulai tidak muncul dari ikon pada baris pasien target.'
    );
    return false;
  }

  let mulaiDiklik = false;

  try {
    await tombolMulai.click({
      timeout: 5000
    });
    mulaiDiklik = true;
  } catch (_) {
    try {
      await tombolMulai.click({
        force: true,
        timeout: 3000
      });
      mulaiDiklik = true;
    } catch (_) {}
  }

  if (!mulaiDiklik) {
    console.log(
      '❌ Menu Mulai ditemukan, tetapi gagal diklik.'
    );
    return false;
  }

  console.log(
    '✓ Menu Mulai dari baris pasien target diklik.'
  );

  return true;
}


// =====================================================
// HELPER: tunggu overlay/loading di halaman detail hilang.
// Polling pendek, tidak menunggu selamanya.
// =====================================================
async function tungguOverlayDetailHilang(
  page,
  maxMs = 4000
) {
  const polaOverlay = [
    /Memuat data/i,
    /^Loading/i,
    /Sedang memuat/i,
    /Mohon tunggu/i
  ];

  const mulai =
    Date.now();

  while (
    Date.now() - mulai <
    maxMs
  ) {
    let overlayAda =
      false;

    for (
      const pola
      of polaOverlay
    ) {
      try {
        const el =
          page
            .getByText(
              pola
            )
            .first();

        const terlihat =
          await el
            .isVisible({
              timeout: 300
            })
            .catch(
              () => false
            );

        if (terlihat) {
          overlayAda =
            true;

          break;
        }
      } catch (_) {}
    }

    if (!overlayAda) {
      return true;
    }

    await page.waitForTimeout(
      150
    );
  }

  return false;
}

// =====================================================
// HELPER: cek indikator NYATA bahwa halaman detail sudah
// terisi konten (bukan lagi skeleton/kosong).
// "Demografi Dewasa Perempuan" hanya salah satu opsi,
// BUKAN satu-satunya syarat.
// =====================================================
async function indikatorHalamanDetailTerlihat(
  page
) {
  const daftarIndikator = [
    {
      label: 'Pemeriksaan Mandiri',
      cari: () =>
        page
          .getByText(
            /Pemeriksaan Mandiri/i
          )
          .first()
    },
    {
      label: 'Pelayanan oleh Nakes',
      cari: () =>
        page
          .getByText(
            /Pelayanan oleh Nakes/i
          )
          .first()
    },
    {
      label: 'Jumlah Pemeriksaan',
      cari: () =>
        page
          .getByText(
            /Jumlah\s+Pemeriksaan/i
          )
          .first()
    },
    {
      label: 'Demografi Dewasa Perempuan',
      cari: () =>
        page
          .getByText(
            'Demografi Dewasa Perempuan',
            { exact: true }
          )
          .first()
    },
    {
      label: 'identitas NIK',
      cari: () =>
        page
          .getByText(
            /NIK\s*[:\-]/i
          )
          .first()
    },
    {
      label: 'tombol Selesaikan Layanan',
      cari: () =>
        page
          .getByRole(
            'button',
            {
              name:
                /Selesaikan Layanan/i
            }
          )
          .first()
    },
    {
      label: 'indikator "Mulai Pemeriksaan"',
      cari: () =>
        page
          .getByText(
            /Mulai Pemeriksaan/i
          )
          .first()
    }
  ];

  for (
    const item
    of daftarIndikator
  ) {
    try {
      const el =
        item.cari();

      const terlihat =
        await el
          .isVisible({
            timeout: 400
          })
          .catch(
            () => false
          );

      if (terlihat) {
        return item.label;
      }
    } catch (_) {}
  }

  return null;
}

// Diagnosa: simpan gambar layar + teks + daftar tab saat halaman detail tidak terbuka setelah klik Mulai.
async function dumpDetailTidakTerbuka(page) {
  try {
    const fs = require('fs');
    const path = require('path');
    const dir = path.resolve('debug_dewasa');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await page.screenshot({ path: path.join(dir, `${stamp}_detail_tidak_terbuka.png`), fullPage: false }).catch(() => {});
    const teks = await page.locator('body').innerText({ timeout: 2000 }).catch(() => '');
    const tab = page.context().pages().map((p) => p.url()).join('\n');
    fs.writeFileSync(path.join(dir, `${stamp}_detail_tidak_terbuka.txt`), `URL: ${page.url()}\n\nTAB:\n${tab}\n\n${teks}`, 'utf8');
    console.log('[DIAGNOSA] Detail tidak terbuka; gambar layar & teks disimpan di debug_dewasa (' + stamp + '_detail_tidak_terbuka). Tab terbuka: ' + page.context().pages().length);
  } catch (_) {}
}

// Klik "Mulai" membuka detail di TAB YANG SAMA (tanpa popup). Jangan menunggu event popup sampai 8 dtk:
// lanjut begitu URL berubah ke detail-pemeriksaan; popup tetap diterima bila memang muncul.
async function tungguPopupAtauUrlDetail(page, popupPromise, batasMs = 8000) {
  const mulai = Date.now();
  let popup = null;
  let selesai = false;
  popupPromise.then((p) => { popup = p; selesai = true; });
  while (Date.now() - mulai < batasMs) {
    if (popup) return popup;
    if (/detail-pemeriksaan/i.test(page.url())) return null;
    if (selesai) return popup;
    await new Promise((r) => setTimeout(r, 100));
  }
  return popup;
}

async function tungguHalamanDetail(
  page
) {
  console.log(
    'Menunggu halaman detail pemeriksaan...'
  );

  const totalMaksMs =
    30000;

  const waktuMulai =
    Date.now();

  let urlSudahValid =
    false;

  while (
    Date.now() - waktuMulai <
    totalMaksMs
  ) {
    const url =
      page.url();

    const urlValid =
      /detail-pemeriksaan/i.test(
        url
      );

    if (urlValid) {
      if (!urlSudahValid) {
        urlSudahValid =
          true;

        console.log(
          '✓ URL detail terdeteksi.'
        );

        console.log(
          'Menunggu konten detail...'
        );
      }

      await tungguOverlayDetailHilang(
        page,
        3000
      );

      const indikator =
        await indikatorHalamanDetailTerlihat(
          page
        );

      if (indikator) {
        if (
          indikator ===
          'Pemeriksaan Mandiri'
        ) {
          console.log(
            '✓ Pemeriksaan Mandiri terdeteksi.'
          );
        } else if (
          indikator ===
          'Pelayanan oleh Nakes'
        ) {
          console.log(
            '✓ Pelayanan oleh Nakes sudah terlihat.'
          );

          console.log(
            '✓ Halaman detail siap tanpa menunggu Demografi.'
          );
        } else if (
          indikator ===
          'Demografi Dewasa Perempuan'
        ) {
          console.log(
            '✓ Demografi Dewasa Perempuan terdeteksi.'
          );
        } else {
          console.log(
            `✓ Halaman detail siap (indikator: ${indikator}).`
          );
        }

        await page.waitForTimeout(
          150
        );

        console.log(
          '✓ Halaman detail pemeriksaan siap.'
        );

        return true;
      }
    }

    await page.waitForTimeout(
      200
    );
  }

  if (!urlSudahValid) {
    await dumpDetailTidakTerbuka(page);

    console.log(
      '❌ Halaman detail pemeriksaan tidak terdeteksi.'
    );

    console.log(
      'URL saat ini:',
      page.url()
    );

    return false;
  }

  // =====================================================
  // FALLBACK: URL sudah valid tapi tidak ada satupun
  // indikator teks yang terdeteksi dalam waktu polling.
  // Cek ulang lewat cekFormPemeriksaanSudahAktif (>=2
  // indikator kuat) sebelum benar-benar menyerah, karena
  // render React kadang lambat / teks sedikit berbeda.
  // =====================================================
  const formAktif =
    await cekFormPemeriksaanSudahAktif(
      page
    ).catch(
      () => false
    );

  if (formAktif) {
    console.log(
      '⚠ Demografi belum muncul tetapi halaman detail valid.'
    );

    console.log(
      'Melanjutkan proses.'
    );

    return true;
  }

  console.log(
    '❌ Halaman detail pemeriksaan tidak terdeteksi.'
  );

  console.log(
    'URL saat ini:',
    page.url()
  );

  return false;
}

async function cekFormPemeriksaanSudahAktif(
  page
) {
  try {
    const bodyText =
      (
        await page
          .locator('body')
          .innerText()
      )
        .replace(
          /\s+/g,
          ' '
        )
        .trim();

    const indikatorKuat = [
      /Pemeriksaan Mandiri/i,
      /Jumlah Pemeriksaan/i,
      /Demografi Dewasa/i,
      /Input Data/i,
      /Mulai Tatalaksana/i
    ];

    let jumlahCocok =
      0;

    for (
      const regex
      of indikatorKuat
    ) {
      if (
        regex.test(
          bodyText
        )
      ) {
        jumlahCocok++;
      }
    }

    if (
      jumlahCocok >= 2
    ) {
      console.log(
        `✓ Form pemeriksaan aktif terdeteksi (${jumlahCocok} indikator cocok).`
      );

      return true;
    }
  } catch (_) {}

  return false;
}

async function cariTombolMulaiPemeriksaan(
  page
) {
  const frames =
    page.frames();

  for (
    const frame
    of frames
  ) {
    const kandidat = [
      frame.getByRole(
        'button',
        {
          name:
            /Mulai Pemeriksaan/i
        }
      ),

      frame.getByText(
        'Mulai Pemeriksaan',
        {
          exact: true
        }
      ),

      frame.locator(
        'button',
        {
          hasText:
            /Mulai Pemeriksaan/i
        }
      ),

      frame.locator(
        'a',
        {
          hasText:
            /Mulai Pemeriksaan/i
        }
      ),

      frame
        .locator(
          '[role="button"]'
        )
        .filter({
          hasText:
            /Mulai Pemeriksaan/i
        }),

      frame
        .locator(
          'div, span, p'
        )
        .filter({
          hasText:
            /^Mulai Pemeriksaan$/i
        })
    ];

    for (
      const loc
      of kandidat
    ) {
      try {
        const el =
          loc.first();

        if (
          (await el.count()) > 0 &&
          await el.isVisible({
            timeout: 500
          })
        ) {
          return {
            frame,
            locator:
              el
          };
        }
      } catch (_) {}
    }
  }

  return null;
}

async function klikAtauDeteksiMulaiPemeriksaan(
  page
) {
  console.log('');
  console.log(
    'Memeriksa status halaman detail pemeriksaan...'
  );

  if (
    await cekFormPemeriksaanSudahAktif(
      page
    )
  ) {
    console.log(
      '✓ Tombol Mulai Pemeriksaan tidak perlu dicari.'
    );

    console.log(
      '✓ Pasien sudah berada di form pemeriksaan aktif.'
    );

    return {
      status:
        'FORM_SUDAH_AKTIF'
    };
  }

  console.log(
    'Form belum terdeteksi aktif. Mencari tombol Mulai Pemeriksaan...'
  );

  const ditemukan =
    await cariTombolMulaiPemeriksaan(
      page
    );

  if (
    ditemukan
  ) {
    console.log(
      '✓ Tombol Mulai Pemeriksaan ditemukan.'
    );

    try {
      await ditemukan.locator.scrollIntoViewIfNeeded();
    } catch (_) {}

    let clicked =
      false;

    try {
      await ditemukan.locator.click({
        timeout: 2000
      });

      clicked =
        true;
    } catch (_) {
      try {
        await ditemukan.locator.click({
          force: true,
          timeout: 2000
        });

        clicked =
          true;
      } catch (_) {}
    }

    if (
      !clicked
    ) {
      console.log(
        '❌ Tombol ditemukan tetapi gagal diklik.'
      );

      return {
        status:
          'ERROR_MULAI_PEMERIKSAAN'
      };
    }

    console.log(
      '✓ Mulai Pemeriksaan berhasil diklik.'
    );

    await page.waitForTimeout(
      1800
    );

    if (
      await cekFormPemeriksaanSudahAktif(
        page
      )
    ) {
      console.log(
        '✓ Setelah klik, form pemeriksaan aktif.'
      );

      return {
        status:
          'MULAI_PEMERIKSAAN'
      };
    }

    console.log(
      '⚠ Klik sudah dikirim tetapi form belum terdeteksi aktif.'
    );

    return {
      status:
        'MULAI_TAPI_BELUM_TERVERIFIKASI'
    };
  }

  console.log(
    'Tombol Mulai Pemeriksaan tidak ada di DOM.'
  );

  console.log(
    'Melakukan pengecekan ulang apakah halaman sudah merupakan form pemeriksaan...'
  );

  await page.waitForTimeout(
    700
  );

  if (
    await cekFormPemeriksaanSudahAktif(
      page
    )
  ) {
    console.log(
      '✓ Form pemeriksaan ternyata sudah aktif.'
    );

    console.log(
      '✓ Ini BUKAN error selector.'
    );

    return {
      status:
        'FORM_SUDAH_AKTIF'
    };
  }

  console.log(
    '❌ Tombol tidak ada dan form pemeriksaan juga belum terdeteksi.'
  );

  console.log(
    'URL saat ini:',
    page.url()
  );

  return {
    status:
      'ERROR_DETAIL_TIDAK_JELAS'
  };
}


// === PAKET BALITA: hook agar tahap Mulai Pemeriksaan bisa diganti (popup tanggal) ===
let hookMulai = (page) => klikAtauDeteksiMulaiPemeriksaan(page);
function aturHookMulai(fn) { hookMulai = fn; }

async function prosesPasienPelayanan(
  page,
  patient
) {
  const nama =
    patient &&
    patient.namaLengkap;

  if (!nama) {
    return {
      status:
        'ERROR_NAMA_PASIEN',
      page
    };
  }

  console.log('');
  console.log(
    'Memeriksa status pasien...'
  );

  await klikTab(
    page,
    'Belum Pemeriksaan'
  );

  // PATCH (fix nama bergelar/tanda baca tidak terdeteksi): cariBarisNama()
  // mencocokkan nama APA ADANYA (hanya huruf kecil + spasi dirapikan),
  // tanpa menoleransi tanda baca gelar seperti "S.Kep., Ners." vs
  // "S.kep.,Ners.". Baris pasien di tabel bisa saja tampil dengan format
  // tanda baca sedikit berbeda dari data PUSAKA, membuat pasien yang
  // SEBENARNYA ADA di tabel dianggap tidak ditemukan.
  //
  // cariBarisIdentitas() sudah ada di file ini (mencocokkan lewat NIK
  // sebagai kunci utama, dengan nama sebagai pengaman tambahan lewat
  // normalisasiNamaDetail() yang menoleransi tanda baca) tetapi belum
  // pernah dipakai di sini. NIK jauh lebih stabil daripada nama bergelar,
  // jadi dipakai di sini menggantikan cariBarisNama().
  let row =
    await cariBarisIdentitas(
      page,
      patient
    );

  // PATCH (tombol Mulai tidak ada di Belum Pemeriksaan): bila baris ditemukan tetapi
  // tombol "Mulai" tidak bisa diklik (mis. tabel masih menampilkan baris dari tab lain,
  // atau pasien sebenarnya sudah Sedang/Selesai Pemeriksaan), JANGAN langsung gagal:
  // lanjut memeriksa tab Sedang Pemeriksaan lalu Selesai Pemeriksaan.
  let popupPromiseMulai = null;
  let okMulai = false;
  if (row) {
    console.log(
      '✓ Pasien ditemukan di Belum Pemeriksaan.'
    );

    popupPromiseMulai =
      page
        .waitForEvent(
          'popup',
          { timeout: 8000 }
        )
        .catch(() => null);

    okMulai =
      await klikMulaiTabel(
        row
      );

    if (!okMulai) {
      console.log(
        '⚠ Tombol "Mulai" tidak ditemukan di Belum Pemeriksaan — memeriksa tab Sedang/Selesai Pemeriksaan...'
      );
      row = null;
    }
  }

  if (row && okMulai) {

    // Bila klik "Mulai" berpindah halaman di TAB YANG SAMA tidak akan ada popup:
    // jangan menunggu batas waktu 8 detik untuk popup yang tidak pernah datang.
    const popupMulai =
      /detail-pemeriksaan/i.test(page.url())
        ? null
        : await tungguPopupAtauUrlDetail(page, popupPromiseMulai);

    let formTabPage =
      page;

    if (popupMulai) {
      console.log(
        '⚠ Klik "Mulai" membuka TAB BARU. URL tab baru: ' +
          popupMulai.url()
      );

      await popupMulai
        .waitForLoadState(
          'domcontentloaded'
        )
        .catch(() => {});

      formTabPage =
        popupMulai;
    }

    let detailOk =
      await tungguHalamanDetail(
        formTabPage
      );

    if (
      !detailOk &&
      !popupMulai
    ) {
      const semuaTab =
        page.context().pages();

      const tabBaru =
        semuaTab.find(
          p =>
            p !== page &&
            !p.isClosed()
        );

      if (tabBaru) {
        console.log(
          '⚠ Ditemukan TAB TAMBAHAN di browser. URL: ' +
            tabBaru.url()
        );

        await tabBaru
          .waitForLoadState(
            'domcontentloaded'
          )
          .catch(() => {});

        detailOk =
          await tungguHalamanDetail(
            tabBaru
          );

        if (detailOk) {
          formTabPage =
            tabBaru;
        }
      }
    }

    if (!detailOk) {
      return {
        status:
          'ERROR_DETAIL',
        page:
          formTabPage
      };
    }

    if (
      !(await verifikasiIdentitasDetail(
        formTabPage,
        patient
      ))
    ) {
      return {
        status:
          'ERROR_IDENTITAS_DETAIL',
        page:
          formTabPage
      };
    }

    console.log(
      'Melanjutkan proses di tab:',
      formTabPage.url()
    );

    const hasilDetail =
      await hookMulai(formTabPage, patient);

    return {
      ...hasilDetail,
      page:
        formTabPage
    };
  }

  console.log(
    'Pasien tidak ada di Belum Pemeriksaan.'
  );

  await klikTab(
    page,
    'Sedang Pemeriksaan'
  );

  row =
    await cariBarisIdentitas(
      page,
      patient
    );

  if (row) {
    console.log(
      '✓ Pasien ditemukan di Sedang Pemeriksaan.'
    );

    console.log(
      '✓ Pemeriksaan sebelumnya sudah dimulai.'
    );

    console.log(
      'Membuka kembali detail pemeriksaan dari tab Sedang Pemeriksaan...'
    );

    // Di tab Sedang Pemeriksaan tombol pada baris pasien tetap
    // bernama "Mulai". Tombol ini BUKAN memulai episode baru;
    // fungsinya membuka kembali halaman detail pemeriksaan.
    const popupPromiseSedang =
      page
        .waitForEvent(
          'popup',
          { timeout: 8000 }
        )
        .catch(() => null);

    const okBukaDetail =
      await klikMulaiTabel(
        row
      );

    if (!okBukaDetail) {
      return {
        status:
          'ERROR_BUKA_DETAIL_SEDANG',
        page
      };
    }

    const popupSedang =
      /detail-pemeriksaan/i.test(page.url())
        ? null
        : await tungguPopupAtauUrlDetail(page, popupPromiseSedang);

    let formTabPage =
      page;

    if (popupSedang) {
      console.log(
        '⚠ Tombol "Mulai" pada Sedang Pemeriksaan membuka TAB BARU. URL: ' +
          popupSedang.url()
      );

      await popupSedang
        .waitForLoadState(
          'domcontentloaded'
        )
        .catch(() => {});

      formTabPage =
        popupSedang;
    }

    let detailOk =
      await tungguHalamanDetail(
        formTabPage
      );

    // Jaga-jaga aplikasi membuka tab baru tanpa event popup
    // terbaca tepat waktu.
    if (
      !detailOk &&
      !popupSedang
    ) {
      const semuaTab =
        page.context().pages();

      const tabDetail =
        semuaTab.find(
          p =>
            p !== page &&
            !p.isClosed() &&
            /detail-pemeriksaan/i.test(
              p.url()
            )
        );

      if (tabDetail) {
        console.log(
          '⚠ Ditemukan tab detail tambahan. URL: ' +
            tabDetail.url()
        );

        await tabDetail
          .waitForLoadState(
            'domcontentloaded'
          )
          .catch(() => {});

        detailOk =
          await tungguHalamanDetail(
            tabDetail
          );

        if (detailOk) {
          formTabPage =
            tabDetail;
        }
      }
    }

    if (!detailOk) {
      console.log(
        '❌ Pasien Sedang Pemeriksaan ditemukan, tetapi halaman detail gagal dibuka.'
      );

      return {
        status:
          'ERROR_DETAIL_SEDANG',
        page:
          formTabPage
      };
    }

    if (
      !(await verifikasiIdentitasDetail(
        formTabPage,
        patient
      ))
    ) {
      return {
        status:
          'ERROR_IDENTITAS_DETAIL',
        page:
          formTabPage
      };
    }

    console.log(
      '✓ Detail pasien Sedang Pemeriksaan berhasil dibuka.'
    );

    console.log(
      'Melanjutkan proses di tab:',
      formTabPage.url()
    );

    // Karena pasien sudah Sedang Pemeriksaan, fungsi ini mestinya
    // mendeteksi form sudah aktif dan mengembalikan FORM_SUDAH_AKTIF.
    // Jika SATUSEHAT menampilkan kondisi berbeda, helper lama tetap
    // menangani percabangannya.
    const hasilDetail =
      await hookMulai(formTabPage, patient);

    return {
      ...hasilDetail,
      page:
        formTabPage
    };
  }

  console.log(
    'Pasien tidak ada di Sedang Pemeriksaan.'
  );

  await klikTab(
    page,
    'Selesai Pemeriksaan'
  );

  row =
    await cariBarisIdentitas(
      page,
      patient
    );

  if (row) {
    console.log(
      '✓ Pasien ditemukan di Selesai Pemeriksaan.'
    );

    console.log(
      '✓ Pasien sudah selesai diperiksa.'
    );

    return {
      status:
        'SELESAI'
    };
  }

  console.log(
    '❌ Pasien tidak ditemukan pada ketiga tab Pelayanan.'
  );

  return {
    status:
      'TIDAK_DITEMUKAN'
  };
}

module.exports = {
  aturHookMulai,
  halamanPelayananSudahSiap,
  bukaPelayanan,
  bacaNilaiFieldLokasi,
  tanganiPopupPengaturanPelayanan,
  cariPasienPelayanan,
  cariBarisNama,
  normalisasiNik,
  cariBarisNik,
  cariBarisIdentitas,
  verifikasiIdentitasDetail,
  ekstrakKandidatNik,
  normalisasiNamaDetail,
  klikTab,
  klikMulaiTabel,
  klikAksiPasien,
  tungguHalamanDetail,
  cekFormPemeriksaanSudahAktif,
  cariTombolMulaiPemeriksaan,
  klikAtauDeteksiMulaiPemeriksaan,
  prosesPasienPelayanan
};

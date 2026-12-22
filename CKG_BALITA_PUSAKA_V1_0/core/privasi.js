async function tanganiPopupPrivasiASIK(page) {
  console.log('');
  console.log(
    'Memeriksa popup Privasi ASIK...'
  );

  await page.waitForTimeout(
    1600
  );

  const teks =
    page
      .getByText(
        /SAYA TELAH MEMBACA DAN MENGERTI/i
      )
      .first();

  const setuju =
    page
      .getByRole(
        'button',
        {
          name:
            /^Setuju$/i
        }
      )
      .first();

  let popupAda = false;

  try {
    popupAda =
      (await teks.count()) > 0 ||
      (await setuju.count()) > 0;
  } catch (_) {}

  if (!popupAda) {
    console.log(
      'Popup Privasi tidak muncul.'
    );

    return true;
  }

  console.log(
    'Popup Privasi ditemukan.'
  );

  for (
    let n = 0;
    n < 6;
    n++
  ) {
    try {
      await page.evaluate(
        () => {
          const nodes =
            Array.from(
              document.querySelectorAll('*')
            );

          for (
            const el
            of nodes
          ) {
            const cs =
              getComputedStyle(el);

            if (
              el.scrollHeight >
                el.clientHeight + 80 &&
              (
                cs.overflowY === 'auto' ||
                cs.overflowY === 'scroll'
              )
            ) {
              const txt =
                el.innerText || '';

              if (
                /Privasi|Ketentuan|Pengguna|Data Pribadi/i.test(
                  txt
                )
              ) {
                el.scrollTop =
                  el.scrollHeight;

                el.dispatchEvent(
                  new Event(
                    'scroll',
                    {
                      bubbles: true
                    }
                  )
                );
              }
            }
          }
        }
      );
    } catch (_) {}

    await page.waitForTimeout(
      300
    );
  }

  try {
    await teks.scrollIntoViewIfNeeded();
  } catch (_) {}

  const checkboxSelectors = [
    '[role="checkbox"]',
    'input[type="checkbox"]',
    '[aria-checked]',
    '[class*="checkbox" i]'
  ];

  let aktif = false;

  for (
    const selector
    of checkboxSelectors
  ) {
    const boxes =
      page.locator(
        selector
      );

    const n =
      await boxes.count();

    for (
      let i = n - 1;
      i >= 0;
      i--
    ) {
      const cb =
        boxes.nth(i);

      try {
        if (
          !(await cb.isVisible({
            timeout: 200
          }))
        ) {
          continue;
        }

        await cb.click({
          force: true,
          timeout: 1200
        });

        await page.waitForTimeout(
          250
        );

        if (
          await setuju.isEnabled()
        ) {
          aktif = true;
          break;
        }
      } catch (_) {}
    }

    if (aktif) {
      break;
    }
  }

  if (!aktif) {
    try {
      const box =
        await teks.boundingBox();

      if (box) {
        await page.mouse.click(
          box.x - 20,
          box.y + 10
        );

        await page.waitForTimeout(
          400
        );

        aktif =
          await setuju.isEnabled();
      }
    } catch (_) {}
  }

  if (!aktif) {
    console.log(
      '❌ Checkbox Privasi gagal.'
    );

    return false;
  }

  console.log(
    '✓ Checkbox Privasi tercentang.'
  );

  await setuju.click();

  console.log(
    '✓ Setuju berhasil diklik.'
  );

  await page.waitForTimeout(
    1200
  );

  return true;
}

module.exports = {
  tanganiPopupPrivasiASIK
};

const { chromium } = require('playwright');

async function buatBrowser() {
  const browser =
    await chromium.launch({
      headless: false,
      channel: 'chrome',
      slowMo: 250,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--start-maximized'
      ]
    });

  const context =
    await browser.newContext({
      viewport: null,
      locale: 'id-ID',
      timezoneId: 'Asia/Jakarta',

      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',

      extraHTTPHeaders: {
        'Accept-Language':
          'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });

  await context.addInitScript(
    () => {
      Object.defineProperty(
        navigator,
        'webdriver',
        {
          get: () => undefined
        }
      );

      Object.defineProperty(
        navigator,
        'plugins',
        {
          get: () => [1, 2, 3, 4, 5]
        }
      );

      Object.defineProperty(
        navigator,
        'languages',
        {
          get: () => [
            'id-ID',
            'id',
            'en-US',
            'en'
          ]
        }
      );

      window.chrome =
        window.chrome ||
        {
          runtime: {}
        };
    }
  );

  const page =
    await context.newPage();

  page.setDefaultTimeout(
    10000
  );

  return {
    browser,
    context,
    page
  };
}

module.exports = {
  buatBrowser
};

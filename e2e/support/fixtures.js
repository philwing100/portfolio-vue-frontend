// Playwright fixtures for UI tests.
//   mockApi – a fresh in-browser fake backend (see ./mock-api.js), attached before the page loads
//   login   – login(page?, opts) stores a token the mock API accepts, before the app boots
const base = require('@playwright/test');
const { MockApi, makeToken } = require('./mock-api');

const test = base.test.extend({
  mockApi: async ({ page }, use) => {
    const api = new MockApi();
    await api.attach(page);
    await use(api);
  },

  login: async ({ page, mockApi }, use) => {
    await use(async (opts = {}) => {
      const token = mockApi.allow(makeToken(opts));
      await page.addInitScript((t) => {
        if (!sessionStorage.getItem('__e2e_token_set')) {
          localStorage.setItem('token', t);
          sessionStorage.setItem('__e2e_token_set', '1');
        }
      }, token);
      return token;
    });
  },
});

/** Local YYYY-MM-DD for a Date (the app keys days by local date). */
function ymd(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

module.exports = { test, expect: base.expect, makeToken, ymd };

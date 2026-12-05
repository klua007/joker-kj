'use strict';

const assert = require('assert');
const uiSettings = require('../apps/core/uiSettings');

const mem = new Map();
const fakeStore = {
  getBool(key, fallback = false) {
    if (!mem.has(key)) return !!fallback;
    return ['1', 'true', 'yes', 'on'].includes(String(mem.get(key)).toLowerCase());
  },
  set(key, value) {
    mem.set(String(key), String(value));
  },
  unset(key) {
    mem.delete(String(key));
  },
};

uiSettings._setStoreForTest(fakeStore);

assert.deepStrictEqual(
  uiSettings.policy('akinator'),
  { app: 'akinator', html: true, buttons: true, text: true }
);

uiSettings.setEnabled('akinator', 'html', false);
assert.strictEqual(uiSettings.policy('akinator').html, false);
assert.strictEqual(uiSettings.policy('akinator').buttons, true);
assert.strictEqual(uiSettings.policy('akinator').text, true);

uiSettings.setEnabled('akinator', 'botões', false);
assert.strictEqual(uiSettings.policy('akinator').buttons, false);

uiSettings.setPolicy('akinator', { html: true, buttons: false });
assert.strictEqual(uiSettings.policy('akinator').html, true);
assert.strictEqual(uiSettings.policy('akinator').buttons, false);

uiSettings.reset('akinator', 'buttons');
assert.strictEqual(uiSettings.policy('akinator').buttons, true);

uiSettings.reset('akinator');
assert.deepStrictEqual(
  uiSettings.policy('akinator'),
  { app: 'akinator', html: true, buttons: true, text: true }
);

assert.throws(() => uiSettings.policy('../x'), /inválido/);
assert.throws(() => uiSettings.setEnabled('akinator', 'video', true), /inválido/);

uiSettings._setStoreForTest(null);
console.log('✅ akinatorUiSettings.test.js: OK');

// Static checks of the Android and desktop shells.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const require = createRequire(import.meta.url);
const lib = require('../../desktop/lib.cjs');
const site = JSON.parse(read('config/site.json')).url;

test('one site address for every shell', () => {
  assert.match(site, /^https:\/\/[a-z0-9.-]+$/);
  assert.equal(JSON.parse(read('desktop/site.json')).url, site);
  const cap = JSON.parse(read('capacitor.config.json'));
  assert.equal(cap.server.url, `${site}/app/`);
  assert.match(cap.android.appendUserAgent, /^GananetApp\/\d+\.\d+\.\d+$/);
  assert.ok(read('app-shell/index.html').includes(`${site}/app/`));
});
test('Android: only the INTERNET permission, no backups of app data, no cleartext', () => {
  const m = read('android/app/src/main/AndroidManifest.xml');
  assert.deepEqual([...m.matchAll(/uses-permission android:name="([^"]+)"/g)].map((x) => x[1]), ['android.permission.INTERNET']);
  assert.match(m, /android:allowBackup="false"/); assert.match(m, /android:usesCleartextTraffic="false"/);
});
test('Android: versionCode grows with the version, signing comes from the environment only', () => {
  const g = read('android/app/build.gradle');
  assert.match(g, /vParts\[0\] \* 10000 \+ vParts\[1\] \* 100 \+ vParts\[2\]/);
  assert.match(g, /System\.getenv\('GL_KEYSTORE_PASSWORD'\)/);
  assert.doesNotMatch(g, /storePassword\s+['"]/);
});
test('desktop: only the site stays in the window; WhatsApp, phone and mail go to the system; nothing else', () => {
  assert.ok(lib.isSiteUrl(`${site}/app/#/results`)); assert.ok(!lib.isSiteUrl('https://evil.example/app/')); assert.ok(!lib.isSiteUrl(`${site}.evil.example/`));
  for (const u of ['https://wa.me/972501234567?text=x', 'tel:0501234567', 'mailto:ib@ib-fix.com']) assert.ok(lib.isExternalLink(u), u);
  for (const u of ['file:///etc/passwd', 'javascript:alert(1)', 'http://insecure.example', 'smb://x', '']) assert.ok(!lib.isExternalLink(u), u);
  assert.ok(!lib.allowPermission('media', `${site}/app/`)); assert.ok(!lib.allowPermission('geolocation', `${site}/app/`)); assert.ok(!lib.allowPermission('notifications', `${site}/app/`));
});
test('desktop: update mode and the version the site sees', () => {
  assert.equal(lib.updateMode({ isPackaged: false, platform: 'linux' }), 'none');
  assert.equal(lib.updateMode({ isPackaged: true, platform: 'win32' }), 'auto');
  assert.equal(lib.updateMode({ isPackaged: true, platform: 'linux', appImage: '/x.AppImage' }), 'auto');
  assert.equal(lib.updateMode({ isPackaged: true, platform: 'linux' }), 'deb-banner');
  assert.equal(lib.userAgentSuffix('1.2.3', 'auto'), ' GananetDesktop/1.2.3');
  assert.equal(lib.userAgentSuffix('1.2.3', 'deb-banner'), ' GananetDesktop/1.2.3 deb');
});
test('versions agree', () => {
  assert.equal(JSON.parse(read('desktop/package.json')).build.publish[0].repo, 'ganenet-lahayom');
  assert.match(JSON.parse(read('package.json')).version, /^\d+\.\d+\.\d+$/);
});

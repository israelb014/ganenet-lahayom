// Pure helpers of the Electron shell (no Electron imports) – unit tested in tests/unit/desktop.test.mjs.
const SITE = require('./site.json').url.replace(/\/$/, '');
const START = `${SITE}/app/`;

/** URLs that stay inside the app window (everything else opens in the system browser). */
function isSiteUrl(url) { try { return new URL(url).origin === SITE; } catch { return false; } }
/** Links the shell hands to the OS: web pages (WhatsApp, downloads), phone and mail. Nothing else (file:, javascript:, custom schemes). */
const isExternalLink = (url) => /^https:\/\//i.test(String(url || '')) || /^(mailto|tel):[^\s]*$/i.test(String(url || ''));
/** Which updater a build uses: electron-updater for exe/AppImage, an in-app banner for .deb, none in dev. */
function updateMode({ isPackaged, platform, appImage }) {
  if (!isPackaged) return 'none';
  if (platform === 'linux' && !appImage) return 'deb-banner';
  return 'auto';
}
/** What the site sees: "GananetDesktop/1.0.0" (+ " deb" when the build cannot update itself). */
const userAgentSuffix = (version, mode) => ` GananetDesktop/${version}${mode === 'deb-banner' ? ' deb' : ''}`;
/** The site needs no device permission at all (no camera, microphone, location, notifications). */
const allowPermission = (permission, url) => isSiteUrl(url) && permission === 'clipboard-sanitized-write';

module.exports = { SITE, START, isSiteUrl, isExternalLink, updateMode, userAgentSuffix, allowPermission };

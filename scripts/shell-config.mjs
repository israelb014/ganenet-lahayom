// Writes the shell configs from the single source config/site.json + the version:
//   capacitor.config.json (Android), app-shell/index.html, desktop/site.json.
// The shells load the live site, and add "GananetApp/<version>" / "GananetDesktop/<version>" to the user agent so the site can offer shell updates.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const site = JSON.parse(readFileSync(join(root, 'config/site.json'), 'utf8')).url.replace(/\/$/, '');
const version = (process.env.APP_VERSION || JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version).replace(/^v/, '');
if (!/^https:\/\/[a-z0-9.-]+$/.test(site)) throw new Error('config/site.json: bad url');
writeFileSync(join(root, 'capacitor.config.json'), JSON.stringify({
  appId: 'com.ibfix.ganenet', appName: 'גננת להיום', webDir: 'app-shell',
  server: { url: `${site}/app/`, errorPath: 'offline.html', androidScheme: 'https' },
  android: { backgroundColor: '#FBF6EF', allowMixedContent: false, appendUserAgent: `GananetApp/${version}` },
}, null, 2) + '\n');
mkdirSync(join(root, 'app-shell'), { recursive: true });
writeFileSync(join(root, 'app-shell/index.html'), `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${site}/app/"><title>גננת להיום</title></head><body></body></html>\n`);
writeFileSync(join(root, 'desktop/site.json'), JSON.stringify({ url: site }) + '\n');
console.log(`shell config: ${site} v${version}`);

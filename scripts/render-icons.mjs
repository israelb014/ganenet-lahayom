// Renders every icon from one definition (the seven-dots mark) with Playwright Chromium. Usage: node scripts/render-icons.mjs  (Node 20+)
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
/** Seven dots, Sunday on the right: five green, one terracotta ("today"), Saturday hollow. span = part of the width the row takes. */
function mark({ bg = '#FBF6EF', rx = 0, span = 0.74, glow = true } = {}) {
  const S = 512; const step = (S * span) / 6; const r = step * 0.36; const x0 = S / 2 + (S * span) / 2;
  const dots = [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const x = (x0 - i * step).toFixed(1);
    return i === 6 ? `<circle cx="${x}" cy="256" r="${(r - 4).toFixed(1)}" fill="none" stroke="#B9BDC7" stroke-width="8"/>` : `<circle cx="${x}" cy="256" r="${r.toFixed(1)}" fill="${i === 2 ? '#D9603B' : '#2FA36B'}"/>`;
  }).join('');
  const g = glow ? '<defs><radialGradient id="g" cx="0" cy="0" r="1"><stop offset="0" stop-color="#F9C9A8" stop-opacity=".75"/><stop offset="1" stop-color="#F9C9A8" stop-opacity="0"/></radialGradient></defs>' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${g}${bg ? `<rect width="512" height="512" rx="${rx}" fill="${bg}"/>` : ''}${glow ? `<rect width="512" height="512" rx="${rx}" fill="url(#g)"/>` : ''}${dots}</svg>`;
}
const icon = mark({ rx: 112 }); const full = mark({}); const fg = mark({ bg: '', span: 0.46, glow: false });
writeFileSync(join(root, 'public/icons/icon.svg'), icon);

const b = await chromium.launch(); const page = await b.newPage();
async function render(out, w, h, html) {
  mkdirSync(dirname(join(root, out)), { recursive: true });
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0;width:${w}px;height:${h}px;overflow:hidden;background:transparent">${html}</body></html>`);
  await page.screenshot({ path: join(root, out), omitBackground: true });
}
const at = (svg, size, style = '') => svg.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block;${style}" `);
await render('public/icons/icon-192.png', 192, 192, at(icon, 192));
await render('public/icons/icon-512.png', 512, 512, at(icon, 512));
await render('public/icons/maskable-512.png', 512, 512, at(mark({ span: 0.56 }), 512));
await render('desktop/build/icon.png', 512, 512, at(icon, 512));
for (const s of [16, 32, 48, 64, 128, 256, 512]) await render(`desktop/build/icons/${s}x${s}.png`, s, s, at(icon, s));
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const splash = (w, h) => `<div style="width:${w}px;height:${h}px;background:#FBF6EF;display:grid;place-items:center">${at(icon, Math.round(Math.min(w, h) * 0.34))}</div>`;
for (const [d, k] of Object.entries(dens)) {
  const dir = `android/app/src/main/res/mipmap-${d}`;
  await render(`${dir}/ic_launcher.png`, 48 * k, 48 * k, at(icon, 48 * k));
  await render(`${dir}/ic_launcher_round.png`, 48 * k, 48 * k, `<div style="width:${48 * k}px;height:${48 * k}px;border-radius:50%;overflow:hidden">${at(full, 48 * k)}</div>`);
  await render(`${dir}/ic_launcher_foreground.png`, 108 * k, 108 * k, at(fg, 108 * k));
  await render(`android/app/src/main/res/drawable-port-${d}/splash.png`, 320 * k, 480 * k, splash(320 * k, 480 * k));
  await render(`android/app/src/main/res/drawable-land-${d}/splash.png`, 480 * k, 320 * k, splash(480 * k, 320 * k));
}
await render('android/app/src/main/res/drawable/splash.png', 480, 320, splash(480, 320));
await b.close();
console.log('icons rendered');

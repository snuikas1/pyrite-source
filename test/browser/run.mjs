// npm run test:browser: proofs (c) and (d) in headless Chromium (Playwright finds the browser through
// PLAYWRIGHT_BROWSERS_PATH; PYRITE_CHROMIUM names another executable). Builds dist/extension first.
// (c) popup screenshots of both builds, pixel for pixel; (d) the page's pill and panel, DOM and pixels; and both
// folders loaded unpacked as real extensions. Arguments popup, page or load run one part.
import { chromium } from 'playwright-core';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildExtension } from '../../scripts/build.mjs';
import { popupLine, popupProof } from './popup.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const shipped = resolve(process.env.PYRITE_SHIPPED ?? join(root, 'shipped', '0.2.23'));
await buildExtension();
const builds = { shipped: join(shipped, 'extension'), rebuilt: join(root, 'dist', 'extension') };
// flags for deterministic drawing: without them the panel's rounded corners now and then antialias differently
// between two runs of the same build (seen as 13 pixels off by 1-2 levels)
const DETERMINISTIC = ['--run-all-compositor-stages-before-draw', '--disable-partial-raster', '--disable-threaded-animation', '--disable-threaded-scrolling', '--disable-checker-imaging', '--disable-gpu'];
// a pixel-only difference is retaken once; the first take of any snapshot that differed is kept under
// test/out/browser/runs/<this run's id>/
const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`;
const browser = await chromium.launch({ args: DETERMINISTIC, ...(process.env.PYRITE_CHROMIUM ? { executablePath: process.env.PYRITE_CHROMIUM } : {}) });
console.log(`Chromium ${browser.version()}`);
let ok = 0;
let total = 0;
const only = process.argv.slice(2);
if (only.length === 0 || only.includes('popup')) {
  for (const r of await popupProof(browser, builds, root, runId)) {
    total++;
    const { pass, text } = popupLine(r);
    if (pass) ok++;
    console.log(text);
  }
  // 0.3.4: the control, the news-date line left visible: the comparison must flag it
  const { popupControl } = await import('./popup.mjs');
  const c = await popupControl(browser, builds, root);
  total++;
  if (c.pass) ok++;
  console.log(`${c.pass ? 'PASS' : 'FAIL'} control ${c.text}`);
}
if (only.length === 0 || only.includes('page')) {
  const { pageControl, pageProof } = await import('./page.mjs');
  for (const r of await pageProof(browser, builds, root, runId)) {
    total++;
    if (r.pass) ok++;
    console.log(`${r.pass ? 'SAME' : 'DIFF'} page ${r.name}: ${r.detail}`);
  }
  // 0.3.4: the control, the news-date line left visible: the comparison must flag it
  const c = await pageControl(browser, builds, root);
  total++;
  if (c.pass) ok++;
  console.log(`${c.pass ? 'PASS' : 'FAIL'} control page ${c.name}: ${c.detail}`);
}
// the deep-check hotkey on the page (item 10), new build only
if (only.length === 0 || only.includes('hotkey')) {
  const { hotkeyProof } = await import('./hotkey.mjs');
  for (const r of await hotkeyProof(browser, builds.rebuilt, root)) {
    total++;
    if (r.pass) ok++;
    console.log(`${r.pass ? 'PASS' : 'FAIL'} hotkey ${r.name}: ${r.detail}`);
  }
}
// the popup's Model and Effort pickers (0.3.2), new build only
if (only.length === 0 || only.includes('picks')) {
  const { picksProof } = await import('./picks.mjs');
  for (const r of await picksProof(browser, builds.rebuilt, root)) {
    total++;
    if (r.pass) ok++;
    console.log(`${r.pass ? 'PASS' : 'FAIL'} picks ${r.name}: ${r.detail}`);
  }
}
await browser.close();
// both folders loaded unpacked as real extensions (full Chromium, new headless mode)
if (only.length === 0 || only.includes('load')) {
  const { loadExtension } = await import('./load.mjs');
  const loaded = {};
  for (const [build, dir] of Object.entries(builds)) loaded[build] = await loadExtension(dir);
  total++;
  const { POPUP_TEXT_ADDED } = await import('./expected.mjs');
  const { VERSION, PERMISSIONS } = await import('../changes.mjs');
  // the popup's text, less what a 0.3.0 item added on purpose
  let text = loaded.rebuilt.popupText;
  const added = [];
  for (const [piece, item] of POPUP_TEXT_ADDED) {
    if (text.includes(piece)) {
      text = text.replace(piece, '');
      added.push(`"${piece}" (item ${item})`);
    }
  }
  const s = loaded.shipped;
  const r = loaded.rebuilt;
  const hk = r.hotkey ?? null;
  const checks = [
    ['hotkey command read', hk?.command?.name === 'deep-check' && hk.command.description === 'Deep check the coin open on axiom.trade'],
    ['hotkey Alt+Shift+P once assigned', hk?.assigned === 'Alt+Shift+P' && hk.row === 'HotkeyAlt+Shift+Pchange'],
    ['Hotkey button opens the shortcut page', hk?.opens === 'chrome://extensions/shortcuts'],
    ['extension ID', r.id === 'hegfbajilkihmgclmnajpkhckogfplni' && r.id === s.id],
    ['service worker', r.worker === s.worker],
    [`version ${VERSION}`, r.version === VERSION],
    ['permissions', JSON.stringify(r.permissions) === JSON.stringify(PERMISSIONS) && JSON.stringify(r.permissions) === JSON.stringify(s.permissions)],
    ['popup text', text === s.popupText],
    ['no page errors', r.errors.length === 0 && s.errors.length === 0],
  ];
  const pass = checks.every(([, good]) => good);
  if (pass) ok++;
  const { hotkey: _h, ...rest } = r;
  console.log(`${pass ? 'SAME' : 'DIFF'} load unpacked: extension ID ${r.id}, service worker ${r.worker.replace(/^.*\//, '')} running, version ${r.version}, permissions ${r.permissions.join(' and ')}, popup text the same as 0.2.23's${added.length ? ` plus ${added.join(', ')}` : ''}; hotkey: command "${hk?.command?.description}" (suggested key as read: "${hk?.command?.shortcut}"), ${hk?.assigned} once assigned, the Hotkey button opens ${hk?.opens}${pass ? '' : `\n  failed: ${checks.filter(([, g]) => !g).map(([n]) => n).join(', ')}\n  shipped ${JSON.stringify(s)}\n  rebuilt ${JSON.stringify(r)}`}`);
}
console.log(`${ok}/${total}`);
process.exit(ok === total && total > 0 ? 0 : 1);

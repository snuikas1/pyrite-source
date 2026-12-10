// Proof (c): the popup of both builds, rendered by test/render-test (its stub: one finished scan and a deep check
// done or running) in headless Chromium, on a frozen clock, in the three themes. Screenshots must match pixel for
// pixel. Saves them in test/out/browser/.
// A pixel-only difference (DOM identical, no page errors) is rendered again once for both builds: SAME only if the
// retake is pixel-identical, and the line says so. The first take of any snapshot that differed is kept under
// test/out/browser/runs/<run id>/ so the next run can't overwrite it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { POPUP_HIDE } from './expected.mjs';
import { pixelDiff, serve } from './lib.mjs';

const CLOCK = new Date('2026-10-16T10:00:00Z');
const STATES = ['done', 'running'];
const THEMES = ['paper', 'night', 'dark'];

async function render(browser, dir, root, state, theme, hide = []) {
  const page = await browser.newPage({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 1 });
  await page.clock.setFixedTime(CLOCK);
  await serve(page, 'http://pyrite.test', dir, {
    '/test.html': join(root, 'test', 'render-test', 'test.html'),
    '/stub.js': join(root, 'test', 'render-test', 'stub.js'),
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://pyrite.test/test.html?state=${state}&theme=${theme}`);
  await page.waitForSelector('.popup');
  await page.waitForTimeout(400);
  await page.evaluate(() => document.fonts.ready);
  // the 0.3.0 additions hidden (new build only), so the rest must match 0.2.23 pixel for pixel
  const hidden = hide.length === 0 ? 0 : await page.evaluate((selectors) => {
    const style = document.createElement('style');
    style.textContent = `${selectors.join(', ')} { display: none !important; }`;
    document.head.append(style);
    return document.querySelectorAll(selectors.join(', ')).length;
  }, hide);
  const png = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
  const html = await page.evaluate((selectors) => {
    const copy = document.body.cloneNode(true);
    if (selectors.length) copy.querySelectorAll(selectors.join(', ')).forEach((e) => e.remove());
    return copy.innerHTML;
  }, hide);
  // 0.3.4: the news-date lines drawn (the stub's finished check has a news date)
  const news = await page.evaluate(() => document.querySelectorAll('.deep-news').length);
  await page.close();
  return { png, errors, html, hidden, news };
}

export async function popupProof(browser, builds, root, runId = 'run') {
  const out = join(root, 'test', 'out', 'browser');
  const kept = join(out, 'runs', runId);
  mkdirSync(out, { recursive: true });
  const shots = {};
  for (const [build, dir] of Object.entries(builds)) {
    for (const state of STATES) {
      for (const theme of THEMES) {
        const shot = await render(browser, dir, root, state, theme, build === 'shipped' ? [] : POPUP_HIDE.map(([s]) => s));
        writeFileSync(join(out, `popup-${state}-${theme}.${build}.png`), shot.png);
        shots[`${state}-${theme}`] ??= { state, theme };
        shots[`${state}-${theme}`][build] = shot;
      }
    }
  }
  const page = await browser.newPage();
  const results = [];
  for (const [name, s] of Object.entries(shots)) {
    const d = await pixelDiff(page, s.shipped.png, s.rebuilt.png);
    const htmlSame = s.shipped.html === s.rebuilt.html;
    const errors = [...s.shipped.errors, ...s.rebuilt.errors];
    const result = { name, ...d, htmlSame, errors, retake: null, kept: null, hidden: s.rebuilt.hidden, news: s.rebuilt.news };
    if (!d.same) {
      mkdirSync(kept, { recursive: true });
      for (const build of Object.keys(builds)) writeFileSync(join(kept, `popup-${name}.${build}.take1.png`), s[build].png);
      result.kept = kept;
    }
    // pixels only: render both builds once more
    if (!d.same && htmlSame && errors.length === 0) {
      const again = {};
      for (const [build, dir] of Object.entries(builds)) again[build] = await render(browser, dir, root, s.state, s.theme, build === 'shipped' ? [] : POPUP_HIDE.map(([x]) => x));
      const d2 = await pixelDiff(page, again.shipped.png, again.rebuilt.png);
      const html2 = again.shipped.html === again.rebuilt.html && again.shipped.html === s.shipped.html;
      const errors2 = [...again.shipped.errors, ...again.rebuilt.errors];
      for (const build of Object.keys(builds)) writeFileSync(join(kept, `popup-${name}.${build}.take2.png`), again[build].png);
      result.retake = { ...d2, htmlSame: html2, errors: errors2 };
    }
    results.push(result);
  }
  await page.close();
  return results;
}

// the line run.mjs prints for one popup result
export function popupLine(r) {
  const retakeSame = r.retake !== null && r.retake.same && r.retake.htmlSame && r.retake.errors.length === 0;
  const pass = (r.same || retakeSame) && r.htmlSame && r.errors.length === 0;
  let pixels = r.same ? 'pixels identical' : `${r.differing} pixels differ`;
  if (r.retake !== null) pixels = retakeSame ? `same after one retake (first take: ${r.differing} pixels differed)` : `${r.differing} pixels differ, retake: ${r.retake.same ? 'pixels identical' : `${r.retake.differing} pixels differ`}${r.retake.htmlSame ? '' : ', DOM differs'}`;
  const kept = r.kept ? `, kept in ${r.kept.replace(/^.*?test\/out\//, 'test/out/')}` : '';
  const hidden = r.hidden ? ` (with ${r.hidden} element${r.hidden === 1 ? '' : 's'} 0.3.0 adds hidden${r.news ? `, the news-date line among them` : ''})` : '';
  return { pass, text: `${pass ? 'SAME' : 'DIFF'} popup ${r.name}: ${pixels}, DOM ${r.htmlSame ? 'identical' : 'differs'}${hidden}${r.errors.length ? `, page errors: ${r.errors.join('; ')}` : ''}${kept}` };
}

// 0.3.4, the control: the finished check in Paper again with every POPUP_HIDE element hidden but the news-date line.
// The comparison must flag it (DOM and pixels), or hiding the line proves nothing.
export async function popupControl(browser, builds, root) {
  const hide = POPUP_HIDE.map(([s]) => s).filter((s) => s !== '.deep-news');
  const shipped = await render(browser, builds.shipped, root, 'done', 'paper', []);
  const rebuilt = await render(browser, builds.rebuilt, root, 'done', 'paper', hide);
  const page = await browser.newPage();
  const d = await pixelDiff(page, shipped.png, rebuilt.png);
  await page.close();
  const flagged = !d.same && shipped.html !== rebuilt.html;
  return {
    pass: flagged && rebuilt.news === 1 && shipped.news === 0,
    text: `popup done-paper, the news-date line not hidden: ${rebuilt.news} line drawn (0.2.23: ${shipped.news}); the comparison ${flagged ? 'flags it' : 'MISSES it'}: DOM ${shipped.html === rebuilt.html ? 'identical' : 'differs'}, ${d.same ? 'pixels identical' : `${d.differing} pixels differ`}`,
  };
}

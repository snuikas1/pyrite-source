// 0.3.2: the popup's Model and Effort pickers, new build only, rendered as the popup proof renders it
// (test/render-test, its stub: Claude ready on Sonnet 5.5 at high, one finished deep check that ran on "Sonnet 5.5 ·
// high"). With nothing picked the bridge's defaults show pressed; stored picks show pressed instead; a click saves the
// pick in local storage; both rows fit the popup's width; the deep check's foot names the effort. Screenshots go to
// test/out/browser/picks-*.png.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from './lib.mjs';

const CLOCK = new Date('2026-10-16T10:00:00Z');

async function open(browser, dir, root, query, theme) {
  const page = await browser.newPage({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 1 });
  await page.clock.setFixedTime(CLOCK);
  await serve(page, 'http://pyrite.test', dir, {
    '/test.html': join(root, 'test', 'render-test', 'test.html'),
    '/stub.js': join(root, 'test', 'render-test', 'stub.js'),
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://pyrite.test/test.html?state=done&theme=${theme}${query}`);
  await page.waitForSelector('.popup .deep-picks');
  await page.waitForTimeout(300);
  return { page, errors };
}

// the pressed button's word in each row, and whether each row fits inside the popup
const read = (page) =>
  page.evaluate(() => {
    const rows = [...document.querySelectorAll('.popup .row:has(> .deep-picks)')];
    const popup = document.querySelector('.popup').getBoundingClientRect();
    return rows.map((row) => {
      const box = row.querySelector('.deep-picks');
      const right = Math.max(...[...box.children].map((b) => b.getBoundingClientRect().right));
      return {
        name: row.querySelector('.name').textContent,
        pressed: [...box.children].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent),
        fits: right <= popup.right && box.scrollWidth <= box.clientWidth + 1,
      };
    });
  });

export async function picksProof(browser, dir, root) {
  const out = join(root, 'test', 'out', 'browser');
  mkdirSync(out, { recursive: true });
  const results = [];
  const add = (name, pass, detail, errors) => results.push({ name, pass: pass && errors.length === 0, detail: `${detail}${errors.length ? `; page errors: ${errors.join('; ')}` : ''}` });
  for (const theme of ['paper', 'night', 'dark']) {
    const { page, errors } = await open(browser, dir, root, '', theme);
    const rows = await read(page);
    writeFileSync(join(out, `picks-defaults-${theme}.png`), await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' }));
    const want = [
      { name: 'Model', pressed: ['Sonnet'], fits: true },
      { name: 'Effort', pressed: ['high'], fits: true },
    ];
    add(`nothing picked (${theme})`, JSON.stringify(rows) === JSON.stringify(want), `rows ${JSON.stringify(rows)}`, errors);
    if (theme === 'paper') {
      const foot = await page.evaluate(() => [...document.querySelectorAll('.deep-foot-model')].map((e) => [e.textContent, e.querySelector('.deep-foot-effort')?.textContent ?? null]));
      add('the foot names the effort', JSON.stringify(foot) === JSON.stringify([['Sonnet 5.5 · high · 44 s', ' · high']]), `foot ${JSON.stringify(foot)}`, errors);
      // a click saves the pick; the stub's storage holds it
      await page.click('.popup .deep-picks button[aria-label="deep check model claude-haiku-5-5"]');
      await page.click('.popup .deep-picks button[aria-label="deep check effort low"]');
      const saved = await page.evaluate(() => chrome.storage.local.get(['deepModel', 'deepEffort']));
      add('a click saves the pick', saved.deepModel === 'claude-haiku-5-5' && saved.deepEffort === 'low', `stored ${JSON.stringify(saved)}`, errors);
    }
    await page.close();
  }
  const { page, errors } = await open(browser, dir, root, '&deepModel=claude-opus-5-5&deepEffort=max', 'paper');
  const rows = await read(page);
  writeFileSync(join(out, 'picks-opus-max-paper.png'), await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' }));
  add('stored picks show pressed', JSON.stringify(rows.map((r) => r.pressed)) === JSON.stringify([['Opus'], ['max']]), `rows ${JSON.stringify(rows)}`, errors);
  await page.close();
  return results;
}

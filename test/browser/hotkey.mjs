// The deep-check hotkey on the page (item 10): the new build's content script on the test axiom.trade page (as in
// page.mjs), fed a read coin. A { type: 'hotkey' } message from the background starts the deep check (a `deep` post)
// on a coin without one, and only opens the panel on a coin with one. Alt+Shift+P typed on the page itself makes the
// content script do nothing: the hotkey comes only through the browser's command.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from './lib.mjs';

const MINT = '6PoggvnwbZ283TU7ncMZaZrv5wJofnfjCrgPN78Vpump';

export async function hotkeyProof(browser, dir, root) {
  const out = join(root, 'test', 'out', 'browser');
  mkdirSync(out, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date('2026-10-16T10:00:00Z') });
  await page.addInitScript({ content: `${readFileSync(join(root, 'test', 'browser', 'page-stub.js'), 'utf8')}({ storage: { local: {}, session: {} } });` });
  writeFileSync(join(out, 'hotkey-page.html'), '<!DOCTYPE html><html><body><input id="buy" placeholder="amount"><script src="/__ext/content-scripts/content.js"></script></body></html>');
  await serve(page, 'https://axiom.trade', dir, { [`/meme/${MINT}`]: join(out, 'hotkey-page.html'), '/__ext/content-scripts/content.js': join(dir, 'content-scripts', 'content.js') });
  await page.goto(`https://axiom.trade/meme/${MINT}`);
  await page.evaluate(() => {
    window.pageKeys = [];
    addEventListener('keydown', (e) => window.pageKeys.push(`${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.code}`));
  });
  await page.clock.runFor(1000);
  const scanId = await page.evaluate(() => globalThis.__pyrite.posts.find((p) => p.message.type === 'coin')?.message.scanId);
  const deliver = (m) => page.evaluate((x) => globalThis.__pyrite.deliver(x), m);
  const posts = () => page.evaluate(() => globalThis.__pyrite.posts.map((p) => p.message));
  const panelOpen = () => page.evaluate(() => globalThis.__pyrite.roots[0]?.querySelector('.panel')?.hidden === false);
  await deliver({ type: 'stage', message: { mint: MINT, scanId, stage: 'links', rows: [{ key: 'site', row: 'site', slot1: { state: 'no_site' }, receipts: [] }] } });
  await deliver({ type: 'end', scanId, failed: false });
  await page.clock.runFor(500);
  const results = [];
  // 1. typed on the page: the content script does nothing with it
  await page.click('#buy');
  await page.keyboard.press('Alt+Shift+KeyP');
  await page.clock.runFor(300);
  const typed = (await posts()).filter((m) => m.type === 'deep').length;
  results.push({ name: 'Alt+Shift+P typed on the page', pass: typed === 0 && !(await panelOpen()), detail: `content script posted ${typed} deep requests, panel ${(await panelOpen()) ? 'opened' : 'closed'}; the page itself saw ${JSON.stringify(await page.evaluate(() => window.pageKeys.filter((k) => k.endsWith('KeyP'))))}` });
  // 2. the background's hotkey on a coin without a deep check: one deep request, as the magnifier sends
  await deliver({ type: 'hotkey' });
  await page.clock.runFor(300);
  const sent = (await posts()).filter((m) => m.type === 'deep');
  results.push({ name: 'hotkey on a coin with no deep check', pass: sent.length === 1 && sent[0].scanId === scanId, detail: `deep requests: ${JSON.stringify(sent)}` });
  // 3. once it has an answer: the hotkey only opens the panel
  await deliver({ type: 'deep', mint: MINT, deep: { mint: MINT, ticker: 'GTAVI', startedAt: Date.parse('2026-10-16T10:00:01Z'), state: 'done', ms: 30000, result: { story: 'partly_holds_up', facts: [], summary: 'The story partly holds up: x.', redFlags: [], tech: null, storyLink: null } } });
  await page.clock.runFor(300);
  const before = (await posts()).filter((m) => m.type === 'deep').length;
  await deliver({ type: 'hotkey' });
  await page.clock.runFor(300);
  const after = (await posts()).filter((m) => m.type === 'deep').length;
  results.push({ name: 'hotkey on a coin with an answer', pass: after === before && (await panelOpen()), detail: `new deep requests ${after - before}, panel ${(await panelOpen()) ? 'open' : 'closed'}` });
  for (const r of results) if (errors.length) (r.pass = false), (r.detail += `; page errors: ${errors.join('; ')}`);
  await page.close();
  return results;
}

// Drives the installed Pyrite bridge the way Edge does (native messaging frames over stdio),
// sends one deep check, and times every message. Usage: node harness.mjs <lookups 12|24> <out.json>
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const lookups = Number(process.argv[2] ?? 12);
const outFile = process.argv[3] ?? join(here, `run-${lookups}.json`);
const app = process.env.PYRITE_APP ?? join(process.env.LOCALAPPDATA, 'Pyrite', 'app');
const nodeExe = join(process.env.LOCALAPPDATA, 'Pyrite', 'app', 'node', 'node.exe');
const ORIGIN = 'chrome-extension://hegfbajilkihmgclmnajpkhckogfplni/';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const site = readFileSync(join(here, 'data', 'site.html'), 'utf8');
const siteText = site.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 6000);
const xu = JSON.parse(readFileSync(join(here, 'data', 'xuser.json'), 'utf8')).user ?? {};
const desc = `There's a meme coin in GTA 6 called "Dacity Coin" in the new leak.`;
// EVIDENCE_FILE=<file>: another coin's whole <deep_check> input instead of the built-in test coin
const fromFile = process.env.EVIDENCE_FILE ? readFileSync(process.env.EVIDENCE_FILE, 'utf8').replace(/lookup_limit="\d+"/, `lookup_limit="${lookups}"`) : null;
const first = fromFile ?? `<deep_check lookup_limit="${lookups}" onchain_fees="off">
<claims></claims>
<evidence>
<html url="https://examplecoinpg.site/">${esc(siteText)}</html>
<x_bio handle="ExampleCoinPg" name="${esc(xu.name ?? '')}" joined="${esc(xu.joined ?? '')}" followers="${xu.followers ?? 0}">${esc(xu.description ?? '')}</x_bio>
<metadata_description>${esc(desc)}</metadata_description>
<onchain>mint 6PoggvnwbZ283TU7ncMZaZrv5wJofnfjCrgPN78Vpump; name GTAVI AudaCity; symbol DACITY; launched on pump.fun 2026-10-15, graduated to PumpSwap</onchain>
</evidence>
<story_evidence>
<coin_market launchpad="pump.fun" platform="pumpswap" quote="SOL"></coin_market>
<coin_links>https://examplecoinpg.site https://x.com/ExampleCoinPg https://t.me/ExampleCoinPg</coin_links>
</story_evidence>
</deep_check>`;
// SETTLE_FROM=<a run's json>: the extension's settle pass (background.js Bi), the first answer and its
// unclear facts added inside the same input
const prior = process.env.SETTLE_FROM ? JSON.parse(readFileSync(process.env.SETTLE_FROM, 'utf8')).answer : null;
const escA = (s) => s.replace(/<(?=[/!?A-Za-z])/g, '&lt;');
const evidence = prior === null ? first : first.replace(/<\/deep_check>$/, `<settle>\n<first_answer>\n${escA(JSON.stringify(prior))}\n</first_answer>\n${escA(`Facts your first answer left unclear: ${prior.facts.filter((f) => f.opinion === 'unclear').map((f) => f.fact).join('; ')}`)}\n</settle>\n</deep_check>`);

const t0 = Date.now();
const log = [];
const at = () => ((Date.now() - t0) / 1000).toFixed(1);
const note = (what) => { const line = `${at()}s ${what}`; log.push(line); console.log(line); };

const frame = (m) => { const b = Buffer.from(JSON.stringify(m)); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); return Buffer.concat([h, b]); };
const p = spawn(nodeExe, [join(app, 'bridge', 'pyrite-bridge.mjs'), ORIGIN], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
let buf = Buffer.alloc(0);
let sent = false;
let tSent = 0;
let result = null;
const items = [];
p.stdout.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= 4) {
    const n = buf.readUInt32LE(0);
    if (buf.length < 4 + n) break;
    const m = JSON.parse(buf.subarray(4, 4 + n).toString('utf8'));
    buf = buf.subarray(4 + n);
    if (m.type === 'state') note(`state ${m.state}${m.detail ? ` (${m.detail})` : ''} model=${m.model} effort=${m.effort}`);
    if (m.type === 'state' && m.state === 'ready' && !sent) {
      sent = true; tSent = Date.now();
      note(`SEND deep (${lookups} lookups, ${Buffer.byteLength(evidence)} bytes)`);
      p.stdin.write(frame({ type: 'deep', id: 'h1', evidence, lookups }));
    }
    if (m.type === 'deep_progress') note(`lookup ${m.kind}: ${m.text}`);
    if (m.type === 'deep_item') { items.push(m.item); note(`FACT #${m.index} [${m.item.about}/${m.item.opinion}] ${m.item.fact}`); }
    if (m.type === 'failed') { note(`FAILED ${m.reason}`); finish(); }
    if (m.type === 'deep_result') { result = m; note(`RESULT after ${((Date.now() - tSent) / 1000).toFixed(1)}s from send`); finish(); }
  }
});
p.stdin.write(frame({ type: 'on' }));
setTimeout(() => { note('HARNESS TIMEOUT'); finish(); }, 420_000).unref();

// 0.2.13's quote rule, re-stated: a quote must be in the evidence (pieces split on an ellipsis each must be);
// a missing quote is kept; an empty one is dropped.
function quoteOk(q) {
  if (q === undefined) return true;
  if (typeof q !== 'string' || q.trim() === '') return false;
  const norm = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').toLowerCase();
  const ev = norm(evidence);
  return q.split(/…|\.\.\./).map((s) => norm(s).trim()).filter(Boolean).every((s) => ev.includes(s));
}

function finish() {
  const so = result?.structured_output;
  const facts = so?.facts ?? [];
  const kept = facts.filter((f) => quoteOk(f.quote));
  const out = {
    lookups, totalSeconds: tSent ? (Date.now() - tSent) / 1000 : null, usage: result?.usage, planUsage: result?.planUsage, lookupsUsed: result?.lookups,
    factsReturned: facts.length, factsKeptByQuoteRule: kept.length, storyFactsKept: kept.filter((f) => f.about === 'story').length,
    dropped: facts.filter((f) => !quoteOk(f.quote)).map((f) => ({ fact: f.fact, quote: f.quote })),
    answer: so ?? null, log,
  };
  writeFileSync(outFile, JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ ...out, answer: undefined, log: undefined }, null, 2));
  console.log('SUMMARY:', so?.summary);
  p.stdin.end();
  setTimeout(() => process.exit(0), 3000);
}

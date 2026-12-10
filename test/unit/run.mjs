// Unit tests for the 0.3.0 items. Each test/unit/*.test.mjs exports `cases`: [{ name, item, run(t) }], where `item`
// names the step-2 item whose change the case checks (null for behaviour that must not change). Every case runs on
// both targets (lib.mjs): on 'new' every case must pass; on '0.2.23' a case with an item must fail (the change is
// new) and a case without one must pass (it was already so). Usage: node test/unit/run.mjs [file filter]
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as lib from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const filter = process.argv[2];
const files = readdirSync(here).filter((f) => f.endsWith('.test.mjs') && (!filter || f.includes(filter))).sort();
let good = 0;
let total = 0;
for (const file of files) {
  const { cases } = await import(pathToFileURL(join(here, file)).href);
  const res = { new: [], '0.2.23': [] };
  for (const target of ['new', '0.2.23']) {
    for (const c of cases) {
      let error = null;
      try {
        await c.run({ target, ...lib });
      } catch (e) {
        error = e;
      }
      res[target].push({ c, error });
    }
  }
  const newFails = res.new.filter((r) => r.error !== null);
  // on 0.2.23: changed cases must fail, unchanged ones pass
  const oldWrong = res['0.2.23'].filter((r) => (r.c.item == null) !== (r.error === null));
  const changed = cases.filter((c) => c.item != null);
  const items = [...new Set(changed.map((c) => c.item))].join(', ');
  total++;
  const pass = newFails.length === 0 && oldWrong.length === 0;
  if (pass) good++;
  console.log(
    `${pass ? 'PASS' : 'FAIL'} ${file.replace('.test.mjs', '')}: new ${cases.length - newFails.length}/${cases.length}; 0.2.23 fails ${res['0.2.23'].filter((r) => r.error !== null).length}/${cases.length}` +
      ` (expected: the ${changed.length} changed by item ${items || '-'})`,
  );
  for (const r of newFails) console.log(`  new FAIL ${r.c.name}: ${r.error?.stack?.split('\n').slice(0, 2).join(' ') ?? r.error}`);
  for (const r of oldWrong) console.log(`  0.2.23 ${r.error === null ? 'passes' : 'FAILS'} ${r.c.name}${r.c.item == null ? ' (should pass)' : ` (should fail: item ${r.c.item})`}${r.error ? `: ${String(r.error.message ?? r.error).slice(0, 200)}` : ''}`);
  if (process.env.UNIT_VERBOSE) for (const r of res.new) console.log(`  ${r.error ? 'FAIL' : 'ok  '} ${r.c.name}`);
}
console.log(`${good}/${total}`);
process.exit(good === total && total > 0 ? 0 : 1);

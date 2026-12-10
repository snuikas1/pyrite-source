// Bundles one src/ module for a test, with some of the modules it imports swapped for fakes, the way the shipped
// tests cut a function out of a built file and handed it fakes for the names it uses. Writes test/out/<name>.mjs
// and imports it.
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolvePlugin } from '../../scripts/build.mjs';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL = 'real:';

// fakes: { 'src/…/module.js': 'module source' }. A fake's source may import `real:src/…/module.js` to reach the
// module it stands in for (for the exports it leaves alone).
export async function bundleWithFakes(name, entry, fakes = {}, { patch = {} } = {}) {
  const fakePaths = new Map(Object.entries(fakes).map(([p, code]) => [join(root, p), code]));
  const patches = new Map(Object.entries(patch).map(([p, edits]) => [join(root, p), edits]));
  const fakePlugin = {
    name: 'test-fakes',
    setup(b) {
      b.onResolve({ filter: /^real:/ }, (args) => ({ path: join(root, args.path.slice(REAL.length)) }));
      b.onResolve({ filter: /^\.\.?\// }, (args) => {
        if (args.namespace === 'fake') return { path: resolve(dirname(args.importer), args.path) };
        const path = resolve(args.resolveDir, args.path);
        return fakePaths.has(path) ? { path, namespace: 'fake' } : undefined;
      });
      b.onLoad({ filter: /.*/, namespace: 'fake' }, (args) => ({ contents: fakePaths.get(args.path), loader: 'js', resolveDir: root }));
      // patch: { 'src/…/module.js': [[exact text, replacement], …] }: each text must occur exactly once
      b.onLoad({ filter: /\.js$/ }, async (args) => {
        const edits = patches.get(args.path);
        if (edits === undefined) return undefined;
        const { readFileSync } = await import('node:fs');
        let code = readFileSync(args.path, 'utf8');
        for (const [from, to] of edits) {
          if (code.split(from).length !== 2) throw new Error(`patch: ${from} not found once in ${args.path}`);
          code = code.replace(from, to);
        }
        return { contents: code, loader: 'js' };
      });
    },
  };
  const outfile = join(root, 'test', 'out', `${name}.mjs`);
  mkdirSync(dirname(outfile), { recursive: true });
  await build({
    entryPoints: [join(root, entry)],
    outfile,
    bundle: true,
    format: 'esm',
    target: 'esnext',
    charset: 'utf8',
    logLevel: 'warning',
    plugins: [fakePlugin, resolvePlugin()],
  });
  return import(pathToFileURL(outfile).href);
}

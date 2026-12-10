// npm run build: bundles src/ into dist/extension/, the folder Edge loads unpacked.
// Three bundles, laid out as the 0.2.23 release: background.js (the service worker), content-scripts/content.js
// (the pill and panel on axiom.trade) and chunks/popup-s249gfzF.js (the popup page's script; popup.html names it).
// The background and content entries are WXT's own entry wrappers (vendor/wxt/virtual/), fed the values WXT's
// build gave them; static files come from src/public/ unchanged.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'extension');

// Bare and virtual specifiers the WXT runtime and Pyrite's source import, mapped to files in this repo.
const resolutions = {
  'wxt/browser': 'vendor/wxt/browser.mjs',
  '@wxt-dev/browser': 'vendor/wxt-dev-browser/index.mjs',
  'wxt/utils/define-background': 'vendor/wxt/utils/define-background.mjs',
  'wxt/utils/define-content-script': 'vendor/wxt/utils/define-content-script.mjs',
  'wxt/utils/content-script-context': 'vendor/wxt/utils/content-script-context.mjs',
  'wxt/utils/match-patterns': 'vendor/wxt/utils/match-patterns.mjs',
  'virtual:wxt-plugins': 'vendor/wxt/virtual/wxt-plugins.mjs',
  'vite/modulepreload-polyfill': 'vendor/vite/modulepreload-polyfill.js',
  'virtual:user-background-entrypoint': 'src/background/index.js',
  'virtual:user-content-script-isolated-world-entrypoint': 'src/content/index.js',
};

export const resolvePlugin = (extra = {}) => ({
  name: 'pyrite-resolve',
  setup(b) {
    const map = { ...resolutions, ...extra };
    const filter = new RegExp(`^(?:${Object.keys(map).map((k) => k.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})$`);
    b.onResolve({ filter }, (args) => ({ path: join(root, map[args.path]) }));
  },
});

// The build's own time, for the popup's Copy report: now, or SOURCE_DATE_EPOCH (seconds) when it is set, so a
// rebuild of the same commit can give the same bytes.
const BUILD_TIME = new Date(process.env.SOURCE_DATE_EPOCH ? Number(process.env.SOURCE_DATE_EPOCH) * 1000 : Date.now()).toISOString();

// import.meta.env as WXT set it for this build. MODE is not "production": the shipped build's WXT logger prints.
const env = (entrypoint) => ({
  'import.meta.env.MODE': '"development"',
  'import.meta.env.COMMAND': '"build"',
  'import.meta.env.MANIFEST_VERSION': '3',
  'import.meta.env.ENTRYPOINT': JSON.stringify(entrypoint),
  'import.meta.env.BUILD_TIME': JSON.stringify(BUILD_TIME),
});

export const bundles = [
  { entry: 'vendor/wxt/virtual/background-entrypoint.mjs', outfile: 'background.js', format: 'iife', define: env('background') },
  {
    entry: 'vendor/wxt/virtual/content-script-isolated-world-entrypoint.mjs',
    outfile: 'content-scripts/content.js',
    format: 'iife',
    define: env('content'),
  },
  { entry: 'src/popup/index.js', outfile: 'chunks/popup-s249gfzF.js', format: 'esm', define: env('popup') },
];

export function options(bundle, extra = {}) {
  return {
    entryPoints: [join(root, bundle.entry)],
    outfile: join(out, bundle.outfile),
    bundle: true,
    format: bundle.format,
    target: 'esnext',
    charset: 'utf8',
    minify: false,
    legalComments: 'none',
    define: bundle.define,
    plugins: [resolvePlugin()],
    logLevel: 'warning',
    ...extra,
  };
}

export async function buildExtension() {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const b of bundles) await build(options(b));
  cpSync(join(root, 'src', 'public'), out, { recursive: true });
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = await buildExtension();
  console.log(`built ${dir}`);
}

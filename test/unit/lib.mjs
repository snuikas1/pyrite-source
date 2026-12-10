// What a unit test reaches, for either target: 'new' (this checkout) or '0.2.23' (the tree the git tag rebuild-0.2.23
// holds, proven identical to the shipped build; extracted once into test/out/v0223/). bundle() builds one src/ module
// of that tree (with fakes for some of its imports), bridge() imports that target's pyrite-bridge.mjs.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, win32 } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { resolvePlugin } from '../../scripts/build.mjs';
import { claudePath } from '../fake-claude/exe.mjs';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TAG = 'rebuild-0.2.23';

let extracted = null;
export function oldTree() {
  if (extracted !== null) return extracted;
  const dir = join(root, 'test', 'out', 'v0223');
  const stamp = join(dir, '.tag');
  const sha = execFileSync('git', ['rev-parse', `${TAG}^{commit}`], { cwd: root, encoding: 'utf8' }).trim();
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== sha) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const tar = execFileSync('git', ['archive', '--format=tar', sha, 'src', 'release-files', 'test/data'], { cwd: root, maxBuffer: 1 << 28 });
    if (process.platform === 'win32') {
      // Windows has no sh, and Git Bash's GNU tar reads C:\… as a remote host: Windows' own tar, archive on stdin
      execFileSync(win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-x', '-f', '-', '-C', dir], { input: tar });
      writeFileSync(stamp, sha);
    } else {
      execFileSync('tar', ['-x', '-C', dir], { input: tar });
      execFileSync('sh', ['-c', `printf %s ${sha} > "${stamp}"`]);
    }
  }
  extracted = dir;
  return dir;
}

export const baseOf = (target) => (target === 'new' ? root : oldTree());

let n = 0;
// Bundles `entry` (a path under src/) of the target's tree as an ES module and imports it. fakes: { 'src/…': source }
// stand in for modules the entry imports (a fake may import `real:src/…` for the module it replaces).
export async function bundle(target, entry, fakes = {}) {
  const base = baseOf(target);
  if (!existsSync(join(base, entry))) throw new Error(`${entry} does not exist in ${target}`);
  const fakePaths = new Map(Object.entries(fakes).map(([p, code]) => [join(base, p), code]));
  const plugin = {
    name: 'unit-fakes',
    setup(b) {
      b.onResolve({ filter: /^real:/ }, (args) => ({ path: join(base, args.path.slice(5)) }));
      b.onResolve({ filter: /^\.\.?\// }, (args) => {
        if (args.namespace === 'fake') return { path: resolve(dirname(args.importer), args.path) };
        const path = resolve(args.resolveDir, args.path);
        return fakePaths.has(path) ? { path, namespace: 'fake' } : undefined;
      });
      b.onLoad({ filter: /.*/, namespace: 'fake' }, (args) => ({ contents: fakePaths.get(args.path), loader: 'js', resolveDir: base }));
    },
  };
  const outfile = join(root, 'test', 'out', 'unit', `${target}-${entry.replace(/[/\\.]/g, '_')}-${++n}.mjs`);
  mkdirSync(dirname(outfile), { recursive: true });
  await build({ entryPoints: [join(base, entry)], outfile, bundle: true, format: 'esm', target: 'esnext', charset: 'utf8', logLevel: 'silent', plugins: [plugin, resolvePlugin()] });
  return import(pathToFileURL(outfile).href);
}

export const bridgePath = (target) => (target === 'new' ? join(root, 'release-files', 'bridge', 'pyrite-bridge.mjs') : join(root, 'shipped', '0.2.23', 'bridge', 'pyrite-bridge.mjs'));
export const bridge = (target) => import(pathToFileURL(bridgePath(target)).href);
export const releaseFile = (target, path) => (target === 'new' ? join(root, 'release-files', path) : join(root, 'shipped', '0.2.23', path));

export function eq(actual, expected, what = 'value') {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${what}: got ${a}, want ${b}`);
}

export function ok(cond, what) {
  if (!cond) throw new Error(what);
}

// One deep check through the target's real bridge, run as Edge runs it, with test/fake-claude/claude.mjs as its
// `claude` acting out `scenario` (see that file). Resolves with every message the bridge sent, the fake's log lines,
// and the final deep_result or failed message.
// patch: [[exact text, replacement], …] makes a copy of the bridge (beside a copy of its utils/claude), as the
// bridge's own comment says its unit tests do to shorten its times.
export async function deepThroughBridge(target, scenario, { evidence = '<deep_check coin="solana:x">test</deep_check>', lookups = 24, timeoutMs = 20000, patch = null } = {}) {
  const { mkdtempSync, writeFileSync, readFileSync: read, existsSync: exists, mkdirSync: mk, cpSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { startBridge } = await import('../exam/bridge-client.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'pyrite-unit-'));
  const cwd = join(dir, 'cwd');
  const home = join(dir, 'home');
  mk(cwd, { recursive: true });
  mk(home, { recursive: true });
  writeFileSync(join(cwd, 'fake-scenario.json'), JSON.stringify({ scenarios: [scenario] }));
  let bridgeFile = bridgePath(target);
  if (patch !== null) {
    let code = read(bridgeFile, 'utf8');
    for (const [from, to] of patch) {
      if (code.split(from).length !== 2) throw new Error(`patch: ${from} not found once`);
      code = code.replace(from, to);
    }
    mk(join(dir, 'app', 'bridge'), { recursive: true });
    cpSync(join(dirname(bridgeFile), '..', 'utils'), join(dir, 'app', 'utils'), { recursive: true });
    bridgeFile = join(dir, 'app', 'bridge', 'pyrite-bridge.mjs');
    writeFileSync(bridgeFile, code);
  }
  const b = await startBridge({ bridge: bridgeFile, claude: claudePath(join(root, 'test', 'fake-claude', 'claude.mjs')), cwd, env: { HOME: home, USERPROFILE: home } });
  try {
    b.send({ type: 'on' });
    await b.next((m) => m.type === 'state' && m.state === 'ready', timeoutMs, true);
    b.send({ type: 'deep', id: 'unit-1', evidence, lookups });
    const end = await b.next((m) => (m.type === 'deep_result' || m.type === 'failed') && m.id === 'unit-1', timeoutMs, true);
    // the retired child exits once its stdin closes; give its last log lines a moment
    await new Promise((r) => setTimeout(r, 150));
    const log = exists(join(cwd, 'fake-log.jsonl')) ? read(join(cwd, 'fake-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    return { end, messages: b.messages.map((m) => m.msg), log };
  } finally {
    await b.close();
  }
}

// 0.3.26: the story check's answer (deep-schema.json)
export const FAKE_ANSWER = {
  proof: [],
  verdict: 'no_proof',
  why: '',
  summary: 'The coin says a zoo named its giraffe Pump; nothing found yet.',
  news_date: null,
  coin_address_url: null,
};

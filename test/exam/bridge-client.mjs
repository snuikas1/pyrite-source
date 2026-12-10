// Starts pyrite-bridge.mjs as Edge starts it (node, the extension's origin as its argument, native-messaging frames
// over stdin and stdout: a 4-byte little-endian length, then JSON) and talks to it. Plain Node, no packages: the exam
// runs this on a test PC with Pyrite's own node.exe.
//   const b = await startBridge({ bridge, claude, node?, model?, cwd?, env? })
//   b.send(msg); await b.next((m) => m.type === 'state' && m.state === 'ready', 60000); b.messages; await b.close()
// The bridge reads its config from PYRITE_CONFIG: a temp config.json names `claude` (the path given) and a temp cwd,
// so an installed Pyrite's config is never read or touched.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const ORIGIN = 'chrome-extension://hegfbajilkihmgclmnajpkhckogfplni/';

export function frame(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length, 0);
  return Buffer.concat([head, body]);
}

export async function startBridge({ bridge, claude, node = process.execPath, model = 'claude-sonnet-5-5', cwd = null, env = {} }) {
  const dir = mkdtempSync(join(tmpdir(), 'pyrite-bridge-'));
  const config = join(dir, 'config.json');
  writeFileSync(config, JSON.stringify({ node, claude, cwd: cwd ?? join(dir, 'cwd'), model }));
  const child = spawn(node, [bridge, ORIGIN], { env: { ...process.env, ...env, PYRITE_CONFIG: config }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const messages = [];
  const waiters = [];
  let stderr = '';
  let pending = Buffer.alloc(0);
  child.stderr.on('data', (d) => (stderr += d));
  child.stdout.on('data', (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= 4) {
      const len = pending.readUInt32LE(0);
      if (pending.length < 4 + len) break;
      const msg = JSON.parse(pending.subarray(4, 4 + len).toString('utf8'));
      pending = pending.subarray(4 + len);
      messages.push({ at: Date.now(), msg });
      for (const w of [...waiters]) {
        if (w.pred(msg)) {
          waiters.splice(waiters.indexOf(w), 1);
          w.resolve(msg);
        }
      }
    }
  });
  const exited = new Promise((resolve) => child.on('close', resolve));
  return {
    child,
    messages,
    stderr: () => stderr,
    send: (msg) => child.stdin.write(frame(msg)),
    // the first message from now on (or already received, when `seen` is true) that `pred` accepts
    next: (pred, ms = 60000, seen = false) =>
      new Promise((resolve, reject) => {
        const old = seen ? messages.find((m) => pred(m.msg)) : undefined;
        if (old) return resolve(old.msg);
        const w = { pred, resolve };
        waiters.push(w);
        setTimeout(() => {
          const i = waiters.indexOf(w);
          if (i >= 0) {
            waiters.splice(i, 1);
            reject(new Error(`bridge: nothing matched within ${ms} ms; last messages ${JSON.stringify(messages.slice(-3).map((m) => m.msg))}; stderr ${stderr.slice(0, 300)}`));
          }
        }, ms);
      }),
    close: async () => {
      child.stdin.end();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      if (child.exitCode === null) child.kill('SIGKILL');
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

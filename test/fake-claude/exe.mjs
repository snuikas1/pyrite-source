// What a test hands the bridge as its `claude` to run test/fake-claude/claude.mjs. The bridge starts `claude` with
// shell:false: on POSIX the script's shebang runs it, so claudePath() gives the script itself back unchanged. On
// Windows only a real .exe starts that way (a .mjs gives EFTYPE, and the bridge refuses .cmd, .bat and .ps1 shims), so
// claudePath() gives a small .exe (shim.cs) that runs the script under this node with the same arguments, stdio and
// exit code. It is compiled once per node and script path, with the C# compiler that ships with Windows (.NET
// Framework 4), into test/out/fake-claude/; nothing is installed.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');

export function claudePath(script) {
  return process.platform === 'win32' ? shimExe(process.execPath, script) : script;
}

function shimExe(node, script) {
  // a verbatim C# string; a Windows path holds no double quote, doubled here all the same
  const literal = (s) => `@"${s.replace(/"/g, '""')}"`;
  const paths = `static class Paths\n{\n    public const string Node = ${literal(node)};\n    public const string Script = ${literal(script)};\n}\n`;
  const shim = readFileSync(join(here, 'shim.cs'), 'utf8');
  const hash = createHash('sha256').update(shim).update('\0').update(paths).digest('hex').slice(0, 16);
  const dir = join(root, 'test', 'out', 'fake-claude');
  const exe = join(dir, `claude-${hash}.exe`);
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `build-${process.pid}-${hash}`);
  writeFileSync(`${tmp}-paths.cs`, paths);
  const framework = win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET');
  const csc = [win32.join(framework, 'Framework64', 'v4.0.30319', 'csc.exe'), win32.join(framework, 'Framework', 'v4.0.30319', 'csc.exe')].find((f) => existsSync(f));
  if (csc === undefined) throw new Error(`fake claude: no C# compiler at ${framework}\\Framework64\\v4.0.30319\\csc.exe`);
  try {
    execFileSync(csc, ['/nologo', '/target:exe', '/optimize+', `/out:${tmp}.exe`, join(here, 'shim.cs'), `${tmp}-paths.cs`], { encoding: 'utf8', stdio: 'pipe', windowsHide: true });
  } catch (e) {
    throw new Error(`fake claude: csc failed: ${e.stdout ?? ''}${e.stderr ?? ''}${e.message}`);
  } finally {
    rmSync(`${tmp}-paths.cs`, { force: true });
  }
  // another process may have built the same one meanwhile
  try {
    renameSync(`${tmp}.exe`, exe);
  } catch (e) {
    rmSync(`${tmp}.exe`, { force: true });
    if (!existsSync(exe)) throw e;
  }
  return exe;
}

// The bridge's --selftest on Windows also runs its install checks (packageChecks: the Chrome and Edge registrations and
// the app copy beside the config), which a temp config folder never passes, whatever claude is. selftestOnWindows()
// takes those lines out, after checking that they are exactly these three and that the exit code agrees with every
// line printed (0 only when all passed). `names` is the other lines' names ('PASS node', …), as a POSIX run prints
// them; `problem` is null when the install lines and the exit code are as they should be.
export const INSTALL_CHECKS = ['Chrome registration', 'Edge registration', 'app copy'];
export function selftestOnWindows(stdout, status) {
  const lines = stdout.trim().split('\n');
  const what = (l) => l.split(':')[0].replace(/^(PASS|FAIL) /, '');
  const install = lines.filter((l) => INSTALL_CHECKS.includes(what(l))).map(what);
  const names = lines.filter((l) => !INSTALL_CHECKS.includes(what(l))).map((l) => l.split(':')[0]);
  const problems = [];
  if (install.join() !== INSTALL_CHECKS.join()) problems.push(`install checks ${JSON.stringify(install)}, want ${JSON.stringify(INSTALL_CHECKS)}`);
  const exit = lines.every((l) => l.startsWith('PASS ')) ? 0 : 1;
  if (status !== exit) problems.push(`exit ${status}, want ${exit} for these lines`);
  return { names, problem: problems.length > 0 ? problems.join('; ') : null };
}

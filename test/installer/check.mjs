// 0.3.6, items 7, 8 and 9 (the maintainer's notes, open bugs re-checked on 0.3.5): the installers, run on this PC without
// installing anything.
//   item 8  the Windows -DryRun runs for real, from a package folder built in a temp folder, with LOCALAPPDATA and
//           USERPROFILE pointed at empty temp folders: it must exit 0, say "dry run: nothing installed" (never "Pyrite
//           helper installed."), report its checks and the paths it would write, and leave the temp folders empty,
//           the clipboard and Pyrite's two registry keys as they were. The Mac --dry-run likewise, with HOME a temp
//           folder (Git Bash's sh runs it).
//   item 7  the login wait (Wait-Login) gives up after its limit on a process that does not end, and returns at once
//           on one that does; the Mac script has no login wait (it never runs claude past --version).
//   item 9  the model fallback is Claude Code's own default: a probe with no --model, its model read from the answer
//           (Get-ProbeModel, on the real answer of such a probe on this PC, test/fixtures/installer/probe-default.json),
//           never the pinned model asked twice.
// Prints N/N; exit 1 on any failure. Windows only (it runs Windows PowerShell); elsewhere it says so and exits 0.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ps1 = readFileSync(join(root, 'release-files', 'bridge', 'install-windows.ps1'), 'utf8');
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: ${String(detail).slice(0, 1500)}`}`);
};
if (process.platform !== 'win32') {
  console.log('skipped: Windows PowerShell is needed');
  process.exit(0);
}
const powershell = (args, env = process.env, timeout = 120000) => spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], { encoding: 'utf8', env, timeout });
const files = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }) : []);
const regKeys = ['HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.pyrite.bridge', 'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.pyrite.bridge'];
const regState = () => regKeys.map((k) => spawnSync('reg.exe', ['query', k, '/ve'], { encoding: 'utf8' }).stdout.trim());
const clipboard = () => powershell(['-Command', 'Get-Clipboard -Raw']).stdout;
// a function of the script, with what it reads, run on its own
const fnText = (name) => {
  const start = ps1.indexOf(`function ${name}(`);
  const end = ps1.indexOf('\n}\n', start);
  if (start < 0 || end < 0) throw new Error(`no function ${name}`);
  return ps1.slice(start, end + 3);
};

const tmp = mkdtempSync(join(tmpdir(), 'pyrite-installer-'));
try {
  // the package as the zip unpacks it: bridge, utils, extension (the build's)
  const pkg = join(tmp, 'pkg');
  cpSync(join(root, 'release-files', 'bridge'), join(pkg, 'bridge'), { recursive: true });
  cpSync(join(root, 'release-files', 'utils'), join(pkg, 'utils'), { recursive: true });
  if (!existsSync(join(root, 'dist', 'extension', 'manifest.json'))) throw new Error('dist/extension is missing: npm run build first');
  cpSync(join(root, 'dist', 'extension'), join(pkg, 'extension'), { recursive: true });
  const local = join(tmp, 'local');
  const home = join(tmp, 'home');
  mkdirSync(local);
  mkdirSync(home);
  // what Windows PowerShell itself leaves in an empty LOCALAPPDATA and USERPROFILE (its caches), measured on a run that
  // does nothing: the dry run may leave only that
  const bare = { local: join(tmp, 'bare-local'), home: join(tmp, 'bare-home') };
  mkdirSync(bare.local);
  mkdirSync(bare.home);
  powershell(['-Command', 'exit 0'], { ...process.env, LOCALAPPDATA: bare.local, USERPROFILE: bare.home });
  const own = { local: new Set(files(bare.local)), home: new Set(files(bare.home)) };
  const added = (dir, base) => files(dir).filter((f) => !base.has(f));
  // item 8: the dry run, claude not there
  const reg0 = regState();
  const clip0 = clipboard();
  const env = { ...process.env, LOCALAPPDATA: local, USERPROFILE: home };
  const dry = powershell(['-File', join(pkg, 'bridge', 'install-windows.ps1'), '-DryRun'], env);
  const out = dry.stdout + dry.stderr;
  check('the dry run exits 0 and ends "dry run: nothing installed", never "Pyrite helper installed."', dry.status === 0 && /dry run: nothing installed\s*$/.test(dry.stdout) && !/Pyrite helper installed/.test(out), out);
  check('it reports what it could check: the Node.js and Claude Code downloads answer, claude.exe not found', /would download https:\/\/nodejs\.org\/dist\/v[\d.]+\/node-v[\d.]+-win-x64\.zip .*: (reachable \(HTTP 200\)|NOT reachable)/.test(out) && /claude {3}not at .*claude\.exe; would run Anthropic's installer: irm https:\/\/claude\.ai\/install\.ps1 \| iex: (reachable \(HTTP \d+\)|NOT reachable)/.test(out), out);
  check('it names every path it would write: the app copy, the cwd, config.json, the .bat, the manifest, both registry keys', [`would copy ${pkg} -> ${join(local, 'Pyrite', 'app')}`, `would create ${join(local, 'Pyrite', 'cwd')}`, `would write ${join(local, 'Pyrite', 'config.json')}`, `would write ${join(local, 'Pyrite', 'app', 'bridge', 'pyrite-bridge.bat')}`, `would write ${join(local, 'Pyrite', 'com.pyrite.bridge.json')}`, 'would set HKCU:\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.pyrite.bridge (default)', 'would set HKCU:\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.pyrite.bridge (default)', 'would put in the clipboard: '].every((line) => out.includes(line)), out);
  check('it changed nothing: the temp LOCALAPPDATA and USERPROFILE hold only what PowerShell itself leaves there, the registry keys and the clipboard as they were', added(local, own.local).length === 0 && added(home, own.home).length === 0 && JSON.stringify(regState()) === JSON.stringify(reg0) && clipboard() === clip0, JSON.stringify({ own, local: added(local, own.local), home: added(home, own.home), reg: [reg0, regState()] }));
  check('no temp dry-run folder is made any more', !/pyrite-dry-run-/.test(ps1) && !/GetTempPath\(\)\) \('pyrite-dry-run/.test(ps1), 'the old temp folder');
  // with a claude.exe there (a placeholder: the dry run never runs it)
  mkdirSync(join(home, '.local', 'bin'), { recursive: true });
  writeFileSync(join(home, '.local', 'bin', 'claude.exe'), '');
  const found = powershell(['-File', join(pkg, 'bridge', 'install-windows.ps1'), '-DryRun'], env);
  check('with claude.exe in place it says so, and still runs no claude probe', found.status === 0 && found.stdout.includes(`claude   ${join(home, '.local', 'bin', 'claude.exe')} (found)`) && found.stdout.includes('would probe: claude.exe -p --model claude-sonnet-5-5 --max-turns 1, then with no --model') && added(local, own.local).length === 0, found.stdout.slice(-600));
  rmSync(join(home, '.local'), { recursive: true });

  // item 7: the login wait, on a process that does not end and on one that does
  const wait = powershell(['-Command', `${fnText('Wait-Login')}
$p = Start-Process -FilePath powershell.exe -ArgumentList '-NoProfile','-Command','Start-Sleep 30' -PassThru -WindowStyle Hidden
$t = [Diagnostics.Stopwatch]::StartNew(); $r = Wait-Login $p 2; $ms = $t.ElapsedMilliseconds
try { $p.Kill() } catch { }
$q = Start-Process -FilePath cmd.exe -ArgumentList '/c','exit 0' -PassThru -WindowStyle Hidden
$t2 = [Diagnostics.Stopwatch]::StartNew(); $r2 = Wait-Login $q 600; $ms2 = $t2.ElapsedMilliseconds
Write-Output "$r $ms $r2 $ms2"`]);
  const [gaveUp, gaveUpMs, ended, endedMs] = wait.stdout.trim().split(/\s+/);
  check('the login wait gives up after its limit (2 s here) on a window that stays open, and returns at once when it closes', gaveUp === 'False' && Number(gaveUpMs) >= 1900 && Number(gaveUpMs) < 6000 && ended === 'True' && Number(endedMs) < 5000, wait.stdout + wait.stderr);
  check('the installer uses it with its limit and stops with a clear message (default 10 min)', /\[int\]\$LoginWaitSeconds = 600/.test(ps1) && /if \(-not \(Wait-Login \$Login \$LoginWaitSeconds\)\) \{\s*Stop-Install \('The Claude login window was still open after/.test(ps1) && !/\$Login\.WaitForExit\(\)/.test(ps1), 'the call');

  // item 9: the fallback model
  const probe = readFileSync(join(root, 'test', 'fixtures', 'installer', 'probe-default.json'), 'utf8');
  const two = JSON.stringify({ modelUsage: { 'claude-haiku-5-5': { outputTokens: 1 }, 'claude-opus-5-5': { outputTokens: 40 } } });
  const patternLine = /^\$ModelPattern = '.+'$/m.exec(ps1)?.[0] ?? '';
  const model = powershell(['-Command', `${patternLine}
${fnText('Get-ProbeModel')}
$a = Get-ProbeModel $env:PROBE_ONE; $b = Get-ProbeModel $env:PROBE_TWO; $c = Get-ProbeModel 'not json'; $d = Get-ProbeModel '{"modelUsage":{}}'; $e = Get-ProbeModel '{"modelUsage":{"-rm":{"outputTokens":3}}}'
Write-Output "$a|$b|$([string]::IsNullOrEmpty($c))|$([string]::IsNullOrEmpty($d))|$([string]::IsNullOrEmpty($e))"`], { ...process.env, PROBE_ONE: probe, PROBE_TWO: two });
  check("the fallback's model is read from the probe's answer: this PC's real default (claude-opus-5-5), the busiest of two, none from junk or a name the bridge refuses", model.stdout.trim() === 'claude-opus-5-5|claude-opus-5-5|True|True|True', model.stdout + model.stderr);
  check('the fallback probe has no --model and asks for JSON; the pinned model is never the fallback', /\$Second = Invoke-Probe @\('--output-format', 'json'\)/.test(ps1) && !/\$Fallback/.test(ps1) && /Claude Code''s own default/.test(ps1), 'the fallback');
  // the same answers as the bridge's MODEL on names it takes and refuses, the script's pattern run by .NET itself
  const bridgeModel = new RegExp(/const MODEL = \/(.+)\/;/.exec(readFileSync(join(root, 'release-files', 'bridge', 'pyrite-bridge.mjs'), 'utf8'))?.[1] ?? '^$');
  const samples = ['claude-sonnet-5-5', 'claude-opus-5-5[1m]', 'sonnet', 'default', 'a.b_c-d', '-rm', '', ' claude', 'claude sonnet', 'x'.repeat(64), 'x'.repeat(65), 'claude;rm'];
  const net = powershell(['-Command', `${patternLine}\n$env:SAMPLES.Split([char]10) | ForEach-Object { if ($_ -cmatch $ModelPattern) { 'T' } else { 'F' } }`], { ...process.env, SAMPLES: samples.join('\n') });
  const netAnswers = net.stdout.trim().split(/\s+/).join('');
  check("the script's model pattern answers as the bridge's own (MODEL) on 12 names", netAnswers === samples.map((s) => (bridgeModel.test(s) ? 'T' : 'F')).join(''), `${netAnswers} vs ${samples.map((s) => (bridgeModel.test(s) ? 'T' : 'F')).join('')} ${net.stderr}`);

  // the Mac script, through Git Bash's sh
  const sh = ['C:\\Program Files\\Git\\bin\\sh.exe', 'C:\\Program Files\\Git\\usr\\bin\\sh.exe'].find(existsSync);
  if (sh === undefined) {
    check('Git Bash sh found for the Mac script', false, 'no sh.exe');
  } else {
    const mac = join(root, 'release-files', 'bridge', 'install-mac.sh');
    const syntax = spawnSync(sh, ['-n', mac], { encoding: 'utf8' });
    const machome = join(tmp, 'machome');
    mkdirSync(join(machome, 'bin'), { recursive: true });
    // node and claude stand-ins that answer --version (the script checks both run)
    writeFileSync(join(machome, 'bin', 'claude'), '#!/bin/sh\necho 2.1.0\n');
    const nodeDir = dirname(process.execPath).replace(/\\/g, '/').replace(/^([A-Za-z]):/, (m, d) => `/${d.toLowerCase()}`);
    const binDir = join(machome, 'bin').replace(/\\/g, '/').replace(/^([A-Za-z]):/, (m, d) => `/${d.toLowerCase()}`);
    const run = spawnSync(sh, [mac, '--dry-run'], { encoding: 'utf8', env: { ...process.env, HOME: binDir.replace(/\/bin$/, ''), PATH: `${binDir}:${nodeDir}:/usr/bin:/bin` } });
    const left = files(machome).filter((f) => !/^bin/.test(f));
    check('Mac: sh -n passes; --dry-run ends "dry run: nothing installed", says what it would write and writes nothing', syntax.status === 0 && run.status === 0 && /dry run: nothing installed\s*$/.test(run.stdout) && /would write .*Library\/Application Support\/Pyrite\/config\.json/.test(run.stdout) && /would write .*NativeMessagingHosts\/com\.pyrite\.bridge\.json/.test(run.stdout) && left.length === 0, `${syntax.stderr}\n${run.stdout}\n${run.stderr}\nleft: ${JSON.stringify(left)}`);
    check('Mac: no login wait and no model fallback to fix (it runs claude only as --version)', !/claude"? +-p\b|--model|login/i.test(readFileSync(mac, 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')), 'a claude run in the Mac script');
  }
} catch (error) {
  check('the installer checks ran', false, error.stack);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
const good = results.filter(Boolean).length;
console.log(`${good}/${results.length}`);
process.exit(good === results.length ? 0 : 1);

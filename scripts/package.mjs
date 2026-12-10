// npm run package: builds the extension and writes dist/pyrite-trial.zip with the same entries, in the same order
// and with the same file modes as the 0.2.23 release zip (made with Windows' tar.exe): directory entries
// included, each directory's files before the contents of its subdirectories, the last subdirectory first.
// The extension comes from dist/extension/, everything else from release-files/ (byte-identical to 0.2.23).
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { buildExtension } from './build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// top-level entries in the order tar.exe was given them
const TOP = [
  ['extension', join(root, 'dist', 'extension')],
  ['bridge', join(root, 'release-files', 'bridge')],
  ['utils', join(root, 'release-files', 'utils')],
  ['READ-ME-FIRST.txt', join(root, 'release-files', 'READ-ME-FIRST.txt')],
  ['Install Pyrite.cmd', join(root, 'release-files', 'Install Pyrite.cmd')],
  ['CLAUDE.md', join(root, 'release-files', 'CLAUDE.md')],
  ['THIRD-PARTY-NOTICES.md', join(root, 'release-files', 'THIRD-PARTY-NOTICES.md')],
];
const EXECUTABLE = new Set(['Install Pyrite.cmd']);

export function zipEntries() {
  const entries = [];
  const walk = (name, file) => {
    if (!statSync(file).isDirectory()) {
      entries.push({ name, file, dir: false, mode: EXECUTABLE.has(name) ? 0o100777 : 0o100666 });
      return;
    }
    entries.push({ name: `${name}/`, dir: true, mode: 0o40777 });
    const later = [];
    for (const child of readdirSync(file).sort()) {
      const path = join(file, child);
      if (statSync(path).isDirectory()) {
        entries.push({ name: `${name}/${child}/`, dir: true, mode: 0o40777 });
        later.push([`${name}/${child}`, path]);
      } else walk(`${name}/${child}`, path);
    }
    for (const [n, p] of later.reverse()) walkContents(n, p);
  };
  const walkContents = (name, file) => {
    const later = [];
    for (const child of readdirSync(file).sort()) {
      const path = join(file, child);
      if (statSync(path).isDirectory()) {
        entries.push({ name: `${name}/${child}/`, dir: true, mode: 0o40777 });
        later.push([`${name}/${child}`, path]);
      } else entries.push({ name: `${name}/${child}`, file: path, dir: false, mode: 0o100666 });
    }
    for (const [n, p] of later.reverse()) walkContents(n, p);
  };
  for (const [name, file] of TOP) walk(name, file);
  return entries;
}

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export function writeZip(entries, out, when = new Date()) {
  const { time, date } = dosTime(when);
  const local = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = e.dir ? Buffer.alloc(0) : readFileSync(e.file);
    const packed = e.dir ? data : deflateRawSync(data, { level: 9 });
    const method = e.dir ? 0 : 8;
    const crc = e.dir ? 0 : crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0, 6);
    head.writeUInt16LE(method, 8);
    head.writeUInt16LE(time, 10);
    head.writeUInt16LE(date, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(0, 28);
    local.push(head, name, packed);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE((3 << 8) | 20, 4); // made by Unix, zip 2.0
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0, 8);
    c.writeUInt16LE(method, 10);
    c.writeUInt16LE(time, 12);
    c.writeUInt16LE(date, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE((e.mode << 16) >>> 0, 38);
    c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += head.length + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.concat([...local, dir, end]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildExtension();
  const out = join(root, 'dist', 'pyrite-trial.zip');
  const entries = zipEntries();
  // entry times: now, or SOURCE_DATE_EPOCH (seconds) when it is set, as the build's own time, so the same commit
  // packs to the same bytes (zip times are local time: give the same TZ too)
  writeZip(entries, out, process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000) : new Date());
  console.log(`wrote ${out}: ${entries.length} entries`);
}

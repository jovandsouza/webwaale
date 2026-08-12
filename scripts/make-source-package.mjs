/**
 * Creates a clean, shareable source archive for external review.
 *
 *   npm run package:source
 *
 * Produces webwaale-source-package.zip (Git-ignored) containing the full
 * project source WITHOUT: node_modules, build output, local databases,
 * .env files, logs, Git metadata, or the archive itself. Safe to hand to
 * another engineer/AI for an independent audit.
 *
 * Implemented as a pure-Node ZIP writer (deflate + CRC32) so it works on any
 * platform without depending on the system `tar`/`zip` binaries.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFile = path.join(root, 'webwaale-source-package.zip');

const EXCLUDED_DIRS = new Set(['.git', 'node_modules', 'dist', 'data', 'coverage', '.vscode', '.idea']);
const EXCLUDED_PATTERNS = [/.env/, /\.local$/, /\.log$/, /webwaale-source-package\.(zip|tar\.gz)$/, /\.DS_Store$/, /^Thumbs\.db$/];

function shouldExclude(rel) {
  const parts = rel.split('/');
  if (parts.some((p) => EXCLUDED_DIRS.has(p))) return true;
  return EXCLUDED_PATTERNS.some((re) => re.test(rel));
}

// --- CRC32 (standard zip algorithm) ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

// --- Collect files ---
const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).split(path.sep).join('/');
    if (shouldExclude(rel)) continue;
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile()) files.push({ full, rel, data: fs.readFileSync(full) });
  }
}
walk(root);
files.sort((a, b) => a.rel.localeCompare(b.rel));

if (files.length === 0) {
  console.error('No files collected — aborting.');
  process.exit(1);
}

// --- Write zip ---
const chunks = [];
const central = [];
let offset = 0;

for (const f of files) {
  const name = Buffer.from(f.rel, 'utf8');
  const comp = zlib.deflateRawSync(f.data);
  const crc = crc32(f.data);
  const { time, date } = dosDateTime(fs.statSync(f.full).mtime);

  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0x0800, 6); // UTF-8 names
  localHeader.writeUInt16LE(8, 8); // deflate
  localHeader.writeUInt16LE(time, 10);
  localHeader.writeUInt16LE(date, 12);
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(comp.length, 18);
  localHeader.writeUInt32LE(f.data.length, 22);
  localHeader.writeUInt16LE(name.length, 26);
  localHeader.writeUInt16LE(0, 28);
  chunks.push(localHeader, name, comp);

  central.push({ name, crc, compSize: comp.length, uncompSize: f.data.length, offset, time, date });
  offset += 30 + name.length + comp.length;
}

const centralStart = offset;
for (const c of central) {
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(20, 4);
  entry.writeUInt16LE(20, 6);
  entry.writeUInt16LE(0x0800, 8);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt16LE(c.time, 12);
  entry.writeUInt16LE(c.date, 14);
  entry.writeUInt32LE(c.crc, 16);
  entry.writeUInt32LE(c.compSize, 20);
  entry.writeUInt32LE(c.uncompSize, 24);
  entry.writeUInt16LE(c.name.length, 28);
  entry.writeUInt32LE(c.offset, 42);
  chunks.push(entry, c.name);
  offset += 46 + c.name.length;
}

const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(central.length, 8);
eocd.writeUInt16LE(central.length, 10);
eocd.writeUInt32LE(offset - centralStart, 12);
eocd.writeUInt32LE(centralStart, 16);
chunks.push(eocd);

fs.writeFileSync(outFile, Buffer.concat(chunks));
console.log(`Created ${outFile} (${files.length} files, ${(Buffer.concat(chunks).length / 1024).toFixed(1)} kB)`);
console.log('No secrets included: no .env, no databases, no node_modules, no build output.');

#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Version-pinned platform patch manager for official DeepSeek Harness installations.
// Usage:
//   node scripts/dsh-patches.mjs verify --version 0.3.0-rc.3 [--dsh-root /usr/local/lib/node_modules/@deepseek-ai/dsh]
//   node scripts/dsh-patches.mjs apply  --version 0.3.0-rc.3 [--dsh-root ...] [--backup-dir /root/backup-dsh-patches-0.3.0-rc.3]
//   node scripts/dsh-patches.mjs rollback --version 0.3.0-rc.3 [--dsh-root ...] [--backup-dir ...]
// Exit code 0 means success; any mismatch fails closed without modifying files.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const mode = args[0];
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const version = opt('version', '');
const dshRoot = resolve(opt('dsh-root', '/usr/local/lib/node_modules/@deepseek-ai/dsh'));
const backupDir = resolve(opt('backup-dir', '/root/backup-dsh-patches-' + version));
if (!['apply', 'verify', 'rollback'].includes(mode) || !version) {
  console.error('usage: dsh-patches.mjs apply|verify|rollback --version <official-version> [--dsh-root path] [--backup-dir path]');
  process.exit(2);
}
const patchDir = join(here, '..', 'patches', 'dsh', version);
const manifest = JSON.parse(readFileSync(join(patchDir, 'manifest.json'), 'utf8'));
if (manifest.dshVersion !== version) throw new Error('manifest version mismatch');
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const hostVersion = JSON.parse(readFileSync(join(dshRoot, 'package.json'), 'utf8')).version;
const target = (rel) => join(dshRoot, rel);
function checkHost() {
  if (hostVersion !== manifest.dshVersion) {
    throw new Error(`DSH host version ${hostVersion} does not match pinned patch version ${manifest.dshVersion}; create patches/dsh/${hostVersion}/ before upgrading`);
  }
}
function verifyPatched() {
  checkHost();
  let ok = true;
  for (const f of manifest.files) {
    const actual = sha(target(f.target));
    const good = actual === f.patchedSha256;
    console.log(`${good ? 'OK  ' : 'FAIL'} ${f.target} ${actual.slice(0, 12)}`);
    if (!good) ok = false;
  }
  if (!ok) throw new Error('one or more platform patches are missing or differ from the pinned payload');
  console.log(`verified ${manifest.files.length} platform patches for DSH ${version}`);
}
if (mode === 'verify') { verifyPatched(); process.exit(0); }
if (mode === 'apply') {
  checkHost();
  // Pre-flight every file before touching any target: only pristine official or already-patched hashes are accepted.
  const todo = [];
  for (const f of manifest.files) {
    const actual = sha(target(f.target));
    if (actual === f.patchedSha256) { console.log(`SKIP already patched ${f.target}`); continue; }
    if (actual !== f.officialSha256) throw new Error(`refusing to patch ${f.target}: sha256 ${actual} matches neither official ${f.officialSha256} nor patched ${f.patchedSha256}`);
    if (sha(join(patchDir, f.payload)) !== f.patchedSha256) throw new Error(`payload checksum mismatch for ${f.payload}`);
    todo.push(f);
  }
  mkdirSync(join(backupDir, 'files'), { recursive: true });
  for (const f of todo) {
    const dst = target(f.target);
    const bak = join(backupDir, 'files', f.target);
    mkdirSync(dirname(bak), { recursive: true });
    if (!existsSync(bak)) copyFileSync(dst, bak);
    const tmp = dst + '.dxw-patch.tmp';
    copyFileSync(join(patchDir, f.payload), tmp);
    renameSync(tmp, dst);
    if (sha(dst) !== f.patchedSha256) throw new Error(`post-apply checksum mismatch for ${f.target}`);
    console.log(`PATCHED ${f.target}`);
  }
  writeFileSync(join(backupDir, 'applied.json'), JSON.stringify({ version, appliedAt: new Date().toISOString(), files: manifest.files.map(f => ({ target: f.target, officialSha256: f.officialSha256, patchedSha256: f.patchedSha256 })) }, null, 2) + '\n');
  verifyPatched();
  console.log(`backup of official files: ${join(backupDir, 'files')}`);
  process.exit(0);
}
if (mode === 'rollback') {
  checkHost();
  for (const f of manifest.files) {
    const bak = join(backupDir, 'files', f.target);
    if (!existsSync(bak)) throw new Error(`missing official backup ${bak}; cannot rollback ${f.target}`);
    if (sha(bak) !== f.officialSha256) throw new Error(`backup checksum mismatch for ${f.target}`);
  }
  for (const f of manifest.files) {
    const dst = target(f.target);
    const tmp = dst + '.dxw-rollback.tmp';
    copyFileSync(join(backupDir, 'files', f.target), tmp);
    renameSync(tmp, dst);
    if (sha(dst) !== f.officialSha256) throw new Error(`rollback checksum mismatch for ${f.target}`);
    console.log(`RESTORED ${f.target}`);
  }
  console.log('rollback complete');
}

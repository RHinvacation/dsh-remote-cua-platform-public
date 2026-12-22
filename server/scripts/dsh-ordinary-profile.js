#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/*
 * Per-user ordinary DSH profile safety/ownership helper.
 * Run as the instance's unprivileged OS user before `dsh web` starts.
 *
 * - Keeps the shared, root-owned safety plugin @dxw/dsh-models-settings loaded.
 * - Strips admin-only experimental bundles/rows (auto-review / inspector family).
 * - Never touches other users' homes or any shared installation file.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const username = process.argv[2] || '';
if (!/^dsh_[0-9a-f]{8}$/.test(username)) {
  console.error('[profile-enforce] invalid ordinary username');
  process.exit(2);
}
const home = process.argv[3] || path.join('/home', username);
const profile = path.join(home, '.dsh', 'profiles', 'web');
const pkgPath = path.join(profile, 'package.json');
const patchPath = path.join(profile, 'cordis.patch.yml');
const GUARD = '@dxw/dsh-models-settings';
const GUARD_SRC = '/opt/dsh-plugins/dsh-models-settings';
const YAML = require('/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/yaml');

// 管理员档位策略（由 cloud dsh-auth 以 root 写入；用户只读）。
const POLICY_FILE = path.join('/etc/dsh/plugin-policy', username + '.json');
const HOLDS_FILE = path.join(home, '.dsh', 'plugin-governance-holds.json');
const GOV_ESSENTIAL = new Set([GUARD, '@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']);

function readGovernancePolicy() {
  try {
    const p = JSON.parse(fs.readFileSync(POLICY_FILE, 'utf8'));
    const mode = (p && (p.mode === 'whitelist' || p.mode === 'locked')) ? p.mode : 'self';
    const allowed = new Set(GOV_ESSENTIAL);
    if (Array.isArray(p && p.whitelist)) for (const n of p.whitelist) if (typeof n === 'string' && n) allowed.add(n);
    return { mode, allowed };
  } catch (_) {
    // 没有策略文件时保持默认：每用户自主管理（兼容历史/未治理环境）。
    return { mode: 'self', allowed: new Set(GOV_ESSENTIAL) };
  }
}
function readHolds() {
  try {
    const h = JSON.parse(fs.readFileSync(HOLDS_FILE, 'utf8'));
    return {
      version: 1,
      deps: (h && h.deps && typeof h.deps === 'object' && !Array.isArray(h.deps)) ? h.deps : {},
      bundles: Array.isArray(h && h.bundles) ? h.bundles.filter((x) => typeof x === 'string' && x) : [],
    };
  } catch (_) {
    return { version: 1, deps: {}, bundles: [] };
  }
}
function writeHolds(holds) {
  const empty = Object.keys(holds.deps).length === 0 && holds.bundles.length === 0;
  if (empty) { try { fs.unlinkSync(HOLDS_FILE); } catch (_) {} return; }
  fs.mkdirSync(path.dirname(HOLDS_FILE), { recursive: true });
  atomicWrite(HOLDS_FILE, JSON.stringify(holds, null, 2) + '\n', 0o600);
}

const FORBIDDEN = [
  '@deepseek-ai/dsh-experimental-auto-review',
  '@deepseek-ai/dsh-experimental-inspector-profile',
  '@deepseek-ai/dsh-experimental-inspector',
  '@deepseek-ai/dsh-experimental-session-inspector',
  '@deepseek-ai/dsh-client-ui-slot-inspector',
  '@deepseek-ai/dsh-experimental-client-ui-stats',
];
const PROTECTED_IDS = new Set(['dxw-models-settings', 'ui-settings-models']);

function isForbidden(name) {
  if (typeof name !== 'string') return false;
  return FORBIDDEN.some((n) => name === n || name.startsWith(n + '/'));
}

function atomicWrite(file, content, mode) {
  const tmp = file + '.enforce-' + process.pid + '.tmp';
  fs.writeFileSync(tmp, content, { mode });
  try { fs.chmodSync(tmp, mode); } catch (_) {}
  fs.renameSync(tmp, file);
}

function enforceManifest() {
  if (!fs.existsSync(pkgPath)) {
    // A brand-new profile dir is normally initialized by dsh; do not fabricate it here.
    return;
  }
  const st = fs.statSync(pkgPath);
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const policy = readGovernancePolicy();
  const restrict = policy.mode !== 'self';
  const allowed = (name) => !restrict || GOV_ESSENTIAL.has(name) || policy.allowed.has(name);
  const holds = readHolds();
  let changed = false;
  if (!pkg.dependencies || typeof pkg.dependencies !== 'object' || Array.isArray(pkg.dependencies)) {
    pkg.dependencies = {};
    changed = true;
  }
  for (const name of Object.keys(pkg.dependencies)) {
    if (isForbidden(name)) {
      delete pkg.dependencies[name];
      changed = true;
    }
  }
  const guardSpec = 'link:' + GUARD_SRC;
  if (pkg.dependencies[GUARD] !== guardSpec) {
    pkg.dependencies[GUARD] = guardSpec;
    changed = true;
  }
  if (!pkg.dsh || typeof pkg.dsh !== 'object') { pkg.dsh = {}; changed = true; }
  if (!pkg.dsh.profile || typeof pkg.dsh.profile !== 'object') { pkg.dsh.profile = {}; changed = true; }
  const originalBundles = Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles.slice() : [];
  let bundles = Array.isArray(pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : [];
  bundles = bundles.filter((name) => typeof name === 'string' && !isForbidden(name));

  // 1) 恢复“之前因治理被暂停”的依赖/开关：切回自主档，或该包已被管理员加入白名单。
  let holdsChanged = false;
  for (const [name, spec] of Object.entries(holds.deps)) {
    if (isForbidden(name) || name === GUARD) { delete holds.deps[name]; holdsChanged = true; continue; }
    if (allowed(name)) {
      if (!Object.hasOwn(pkg.dependencies, name)) { pkg.dependencies[name] = spec; changed = true; }
      delete holds.deps[name]; holdsChanged = true;
    }
  }
  for (const name of [...holds.bundles]) {
    if (isForbidden(name) || name === GUARD) {
      holds.bundles = holds.bundles.filter((x) => x !== name); holdsChanged = true; continue;
    }
    if (allowed(name)) {
      if (!bundles.includes(name)) { bundles.push(name); changed = true; }
      holds.bundles = holds.bundles.filter((x) => x !== name); holdsChanged = true;
    }
  }

  // 2) 白名单/锁定档：把不在白名单内的用户依赖与 bundle 启用状态移入 hold（不删除 node_modules，切回或加白后恢复）。
  if (restrict) {
    for (const name of Object.keys(pkg.dependencies)) {
      if (name === GUARD || allowed(name)) continue;
      holds.deps[name] = pkg.dependencies[name];
      delete pkg.dependencies[name];
      changed = true; holdsChanged = true;
    }
    const keptBundles = [];
    for (const name of bundles) {
      if (name === GUARD || allowed(name)) { keptBundles.push(name); continue; }
      if (!holds.bundles.includes(name)) holds.bundles.push(name);
      changed = true; holdsChanged = true;
    }
    bundles = keptBundles;
  }

  // 3) 始终把安全守卫放在 bundle 栈最后；记录与原顺序的差异，确保修复被持久化。
  bundles = bundles.filter((name) => name !== GUARD);
  bundles.push(GUARD);
  pkg.dsh.profile.bundles = bundles;
  if (JSON.stringify(originalBundles) !== JSON.stringify(bundles)) changed = true;

  if (changed || holdsChanged) {
    atomicWrite(pkgPath, JSON.stringify(pkg, null, 2) + '\n', st.mode & 0o777);
    if (holdsChanged) writeHolds(holds);
    const heldDeps = Object.keys(holds.deps).length;
    console.error('[profile-enforce] normalized ordinary profile manifest for ' + username +
      ' (governance=' + policy.mode + ', heldDeps=' + heldDeps + ', heldBundles=' + holds.bundles.length + ')');
  }

  // Ensure the shared safety plugin is linked into this user's own node_modules.
  const scopeDir = path.join(profile, 'node_modules', '@dxw');
  const linkPath = path.join(scopeDir, 'dsh-models-settings');
  let linked = false;
  try {
    const lst = fs.lstatSync(linkPath);
    linked = lst.isSymbolicLink() && fs.readlinkSync(linkPath) === GUARD_SRC;
  } catch (_) {}
  if (!linked) {
    fs.mkdirSync(scopeDir, { recursive: true });
    fs.rmSync(linkPath, { recursive: true, force: true });
    fs.symlinkSync(GUARD_SRC, linkPath, 'dir');
    console.error('[profile-enforce] restored shared safety plugin link for ' + username);
  }
}

function enforceStoreDir() {
  // Profiles are provisioned from a root-built skeleton whose .modules.yaml records
  // the root pnpm store. Each user must use their own store; otherwise pnpm refuses
  // or attempts to write /root during a plugin install/update.
  const file = path.join(profile, 'node_modules', '.modules.yaml');
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  const m = text.match(/^(\s*)"storeDir": "([^"]+)"/m);
  if (!m) return;
  const old = m[2];
  const suffix = old.match(/\/store\/([^/"]+)$/);
  if (!suffix) return;
  const desired = path.join(home, '.local', 'share', 'pnpm', 'store', suffix[1]);
  if (old !== desired) {
    const st = fs.statSync(file);
    const next = text.replace(m[0], m[1] + '"storeDir": "' + desired + '"');
    atomicWrite(file, next, st.mode & 0o777);
    console.error('[profile-enforce] rebound pnpm storeDir to user home for ' + username);
  }
  fs.mkdirSync(desired, { recursive: true });
}

function enforcePatch() {
  if (!fs.existsSync(patchPath)) return;
  let rows;
  try {
    rows = YAML.parse(fs.readFileSync(patchPath, 'utf8'));
  } catch (e) {
    // Keep the file untouched: dsh will report the YAML error itself.
    console.error('[profile-enforce] cordis.patch.yml unreadable, left unchanged');
    return;
  }
  if (!Array.isArray(rows)) return;
  let changed = false;
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) { out.push(row); continue; }
    if (PROTECTED_IDS.has(row.id)) { changed = true; continue; }
    if (isForbidden(row.name) || row.name === GUARD) { changed = true; continue; }
    if (Array.isArray(row.insert)) {
      const kept = row.insert.filter((item) => {
        if (!item || typeof item !== 'object') return true;
        if (isForbidden(item.name) || item.name === GUARD) return false;
        if (PROTECTED_IDS.has(item.id)) return false;
        return true;
      });
      if (kept.length !== row.insert.length) {
        changed = true;
        if (kept.length === 0) continue;
        out.push({ ...row, insert: kept });
        continue;
      }
    }
    out.push(row);
  }
  if (changed) {
    const st = fs.statSync(patchPath);
    atomicWrite(patchPath, YAML.stringify(out), st.mode & 0o777);
    console.error('[profile-enforce] removed protected/incompatible user patch rows for ' + username);
  }
}

enforceManifest();
enforceStoreDir();
enforcePatch();

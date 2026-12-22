// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Lightweight MITNC-1.0 license and dependency guard.
 * Run locally from the repository root with:
 *   node scripts/check-license-guard.mjs
 * The GitHub Actions workflow runs the same command on pull requests.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoName = basename(root);
const PLATFORM_DERIVED = new Set([
  "dsh-governance/connectors.index.js",
  "dsh-governance/plugin-manager.index.js",
  "dsh-governance/schedule.index.js",
  "patches/dsh/0.3.0-rc.3/files/dsh-client-ui-connectors/lib/index.js",
  "patches/dsh/0.3.0-rc.3/files/dsh-deepseek-chat-import/lib/client.js",
  "patches/dsh/0.3.0-rc.3/files/dsh-deepseek-chat-import/lib/index.js",
  "patches/dsh/0.3.0-rc.3/files/dsh-official-bundles/lib/index.js",
  "patches/dsh/0.3.0-rc.3/files/dsh-plugin-manager/lib/index.js",
  "patches/dsh/0.3.0-rc.3/files/dsh-schedule/lib/index.js",
  "remote-cua/provider/dsh-cua-remote/lib/index.js",
  "remote-cua/provider/dsh-cua-remote/cordis.patch.yml",
  "server/dsh-overrides/rc3-account-client.patched.js",
]);
const PLUGIN_DERIVED = new Set([
  "provider/dsh-cua-remote/lib/index.js",
  "provider/dsh-cua-remote/cordis.patch.yml",
]);
const isPlatform = existsSync(join(root, "patches/dsh/0.3.0-rc.3/manifest.json"));
const isPlugin = existsSync(join(root, "provider/dsh-cua-remote/lib/claude-exclusion.js"));
if (!isPlatform && !isPlugin) {
  console.error(`FAIL ${repoName}: not a recognized DSH Remote CUA platform/plugin checkout at ${root}`);
  process.exit(1);
}
const derived = isPlatform ? PLATFORM_DERIVED : PLUGIN_DERIVED;
const errors = [];
const fail = (file, reason) => errors.push(`${file}: ${reason}`);
const isLock = (file) => /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|npm-shrinkwrap\.json)$/.test(file);
const isSource = (file) => {
  if (/\.(js|jsx|mjs|cjs|go|py|sh|ps1|css|yml|yaml|html)$/.test(file)) return true;
  if (/^(bridge\/windows|remote-cua\/bridge|deploy\/windows\/installer)\/go\.mod$/.test(file)) return true;
  if (/^provider\/bin\//.test(file)) return true;
  if (/^server\/scripts\/dsh-remote-cua-(admin|linux|switch|windows)$/.test(file)) return true;
  return false;
};
const forbiddenPackage = (name) => /anthropic|claude/i.test(name) || /^@ai-sdk\/anthropic$/i.test(name);

let files;
try {
  files = execFileSync("git", ["-C", root, "ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
    .trim().split(/\r?\n/).filter(Boolean);
} catch (error) {
  console.error(`FAIL ${repoName}: unable to enumerate repository files with git: ${error.message}`);
  process.exit(1);
}

let sourceCount = 0;
let originalCount = 0;
let derivedCount = 0;
let manifestCount = 0;
for (const rel of [...new Set(files)].sort()) {
  if (/^(\.git|node_modules)\//.test(rel)) continue;
  const full = join(root, rel);
  if (isSource(rel)) {
    sourceCount += 1;
    const text = readFileSync(full, "utf8");
    const head = text.slice(0, 1200);
    const hasMITNC = /SPDX-License-Identifier:\s*LicenseRef-MITNC-1\.0/.test(head);
    const hasUpstream = /SPDX-License-Identifier:\s*(?:MIT|BSD-3-Clause)\b/.test(head);
    if (derived.has(rel)) {
      derivedCount += 1;
      if (!hasUpstream) fail(rel, "upstream-derived file is missing its upstream SPDX header (MIT or BSD-3-Clause)");
      if (hasMITNC) fail(rel, "upstream-derived file must not be marked LicenseRef-MITNC-1.0");
    } else {
      originalCount += 1;
      if (!hasMITNC) fail(rel, "self-developed file is missing SPDX-License-Identifier: LicenseRef-MITNC-1.0");
      if (hasUpstream) fail(rel, "self-developed file must not carry upstream SPDX-License-Identifier: MIT/BSD-3-Clause");
    }
  }
  if (rel === "package.json" || rel.endsWith("/package.json")) {
    manifestCount += 1;
    let pkg;
    try {
      pkg = JSON.parse(readFileSync(full, "utf8"));
    } catch (error) {
      fail(rel, `invalid package.json: ${error.message}`);
      continue;
    }
    if (pkg.private === true && Object.prototype.hasOwnProperty.call(pkg, "license")) {
      fail(rel, 'private package must not declare a "license" field');
    } else if (Object.prototype.hasOwnProperty.call(pkg, "license") && pkg.license !== "SEE LICENSE IN LICENSE") {
      fail(rel, `unexpected package license "${pkg.license}"; use "SEE LICENSE IN LICENSE" (never "MIT")`);
    }
    for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
      const deps = pkg[field] && typeof pkg[field] === "object" ? pkg[field] : {};
      for (const name of Object.keys(deps)) {
        if (forbiddenPackage(name)) fail(rel, `forbidden Anthropic/Claude dependency "${name}" in ${field}`);
      }
    }
  }
  if (isLock(rel)) {
    const text = readFileSync(full, "utf8");
    if (rel.endsWith("package-lock.json") || rel.endsWith("npm-shrinkwrap.json")) {
      let lock;
      try {
        lock = JSON.parse(text);
      } catch (error) {
        fail(rel, `invalid lockfile JSON: ${error.message}`);
        continue;
      }
      const seen = new Set();
      const walk = (value, pathParts, depth) => {
        if (!value || typeof value !== "object" || depth > 5) return;
        for (const [key, item] of Object.entries(value)) {
          const nextPath = pathParts ? `${pathParts} > ${key}` : key;
          const baseKey = key.split("node_modules/").pop();
          if (forbiddenPackage(key) || forbiddenPackage(baseKey)) {
            const marker = `${rel} ${nextPath}`;
            if (!seen.has(marker)) {
              seen.add(marker);
              fail(rel, `forbidden Anthropic/Claude dependency entry "${key}" at ${nextPath}`);
            }
          }
          if (!seen.has(nextPath) && (key === "dependencies" || key === "packages" || key.startsWith("node_modules/"))) {
            walk(item, nextPath, depth + 1);
          }
        }
      };
      walk(lock, "", 0);
    } else {
      const lines = text.split(/\r?\n/);
      lines.forEach((line, index) => {
        if (forbiddenPackage(line)) fail(rel, `forbidden Anthropic/Claude entry at line ${index + 1}: ${line.trim().slice(0, 160)}`);
      });
    }
  }
  // Residual package metadata in any tracked non-lock text file (including newly added files).
  if (!isLock(rel) && !isSource(rel) && /\.(json|jsonc|md|txt|yml|yaml|toml|ini|conf)$/i.test(rel)) {
    const buf = readFileSync(full);
    if (buf.length <= 4 * 1024 * 1024 && !buf.includes(0)) {
      const text = buf.toString("utf8");
      const lines = text.split(/\r?\n/);
      lines.forEach((line, index) => {
        if (/"license"\s*:\s*"MIT"/i.test(line)) fail(rel, `residual "license": "MIT" at line ${index + 1}`);
      });
    }
  }
}

if (errors.length) {
  console.error(`MITNC-1.0 license/dependency guard FAILED for ${repoName}: ${errors.length} issue(s)`);
  for (const error of errors) console.error(`FAIL ${error}`);
  process.exit(1);
}
console.log(`MITNC-1.0 license/dependency guard PASSED for ${repoName}`);
console.log(`  source files checked: ${sourceCount} (self-developed MITNC: ${originalCount}, upstream-derived MIT/BSD: ${derivedCount})`);
console.log(`  package.json manifests checked: ${manifestCount}; Anthropic/Claude dependencies: 0; residual "license": "MIT": 0; SPDX issues: 0`);

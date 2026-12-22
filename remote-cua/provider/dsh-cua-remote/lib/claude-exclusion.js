// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Claude / Anthropic exclusion guard for the DSH Remote CUA provider.
 * Original code by RHinvacation, licensed under MITNC-1.0 (see repository LICENSE).
 * It refuses provider initialization when configuration, environment or MCP
 * client metadata indicates Claude/Anthropic usage. It does not relicense the
 * upstream-derived provider transport.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const CLAUDE_MODEL_PATTERN = /claude|anthropic/i;
export const CLAUDE_MODEL_ALIAS_PATTERN = /(?:^|[^a-z0-9])(?:sonnet|opus|haiku)(?:$|[^a-z0-9])/i;
export const CLAUDE_ENV_PATTERN = /^(?:CLAUDE|CLAUDECODE|ANTHROPIC)(?:_|$)/i;
const ANTHROPIC_DOMAIN = "anthropic.com";

function collectStrings(value, out = [], depth = 0) {
  if (value == null || depth > 5) return out;
  if (typeof value === "string" || typeof value === "number") {
    out.push(String(value));
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1);
    return out;
  }
  if (typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      out.push(key);
      collectStrings(item, out, depth + 1);
    }
  }
  return out;
}

/** Return a reason code when a baseURL targets anthropic.com or a subdomain such as api.anthropic.com. */
export function anthropicBaseUrlReason(value) {
  for (const raw of collectStrings(value)) {
    const input = raw.normalize("NFKC").trim();
    if (!input) continue;
    let host = "";
    try {
      const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : "https://" + input;
      host = new URL(candidate).hostname.toLowerCase().replace(/\.+$/, "");
    } catch {
      // Fall back to a conservative textual host check for malformed values.
    }
    if (host === ANTHROPIC_DOMAIN || host.endsWith("." + ANTHROPIC_DOMAIN)) {
      return "baseURL_host_anthropic_com";
    }
    if (!host) {
      const fallback = input.toLowerCase().match(/(?:^|[\/@\s])((?:[a-z0-9-]+\.)*anthropic\.com)(?=[\/:?#\s]|$)/);
      if (fallback) return "baseURL_host_anthropic_com";
    }
  }
  return null;
}

/** Return a reason code when a model name or alias refers to Claude/Anthropic. */
export function claudeModelReason(value) {
  for (const raw of collectStrings(value)) {
    const model = raw.normalize("NFKC").trim();
    if (!model) continue;
    if (CLAUDE_MODEL_PATTERN.test(model)) return "model_matches_claude_or_anthropic";
    if (CLAUDE_MODEL_ALIAS_PATTERN.test(model)) return "model_alias_sonnet_opus_haiku";
  }
  return null;
}

/** Return sorted Claude Code / Anthropic environment variable names (never their values). */
export function detectClaudeEnvironment(env = process.env) {
  const names = [];
  if (env && typeof env === "object") {
    for (const key of Object.keys(env)) {
      if (CLAUDE_ENV_PATTERN.test(key)) names.push(key);
    }
  }
  return names.sort();
}

/** Parse MCP clientInfo supplied as an object/string or JSON string. */
export function parseMcpClientInfo(value) {
  if (value == null || value === "") return null;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return { name: text };
    }
  }
  return value;
}

/** Return a reason code when MCP clientInfo identifies Claude/Anthropic tooling. */
export function claudeMcpClientInfoReason(value) {
  const info = parseMcpClientInfo(value);
  if (!info) return null;
  for (const text of collectStrings(info)) {
    if (/claude|anthropic/i.test(text.normalize("NFKC"))) return "mcp_client_info_claude_or_anthropic";
  }
  return null;
}

export function defaultClaudeAuditLog(env = process.env) {
  if (env && typeof env.DSH_CUA_CLAUDE_AUDIT_LOG === "string" && env.DSH_CUA_CLAUDE_AUDIT_LOG.trim()) {
    return env.DSH_CUA_CLAUDE_AUDIT_LOG.trim();
  }
  return join(homedir(), ".dsh", "logs", "claude-exclusion-audit.log");
}

/**
 * Normalize guard inputs from the provider config, an environment map and optional MCP clientInfo.
 * Guard is enabled by default; only an explicit claudeExclusion.enabled === false disables it.
 */
export function getClaudeExclusionInputs(config = {}, env = process.env, mcpClientInfo) {
  const cfg = config && typeof config === "object" ? config : {};
  let guard = cfg.claudeExclusion;
  if (guard === false) guard = { enabled: false };
  if (!guard || typeof guard !== "object") guard = {};
  const enabled = guard.enabled !== false;
  const safeEnv = env && typeof env === "object" ? env : {};
  const baseURLs = [cfg.baseURL, cfg.baseUrl, guard.baseURL, guard.baseUrl].filter((v) => v !== undefined && v !== null);
  const models = [cfg.model, guard.model].filter((v) => v !== undefined && v !== null);
  let info = mcpClientInfo;
  let infoSource = "mcp.clientInfo";
  if (info === undefined) {
    info = guard.mcpClientInfo;
    infoSource = "config.claudeExclusion.mcpClientInfo";
  }
  if (info === undefined && cfg.mcpClientInfo !== undefined) {
    info = cfg.mcpClientInfo;
    infoSource = "config.mcpClientInfo";
  }
  if (info === undefined && safeEnv.DSH_MCP_CLIENT_INFO !== undefined) {
    info = safeEnv.DSH_MCP_CLIENT_INFO;
    infoSource = "env.DSH_MCP_CLIENT_INFO";
  }
  if (info === undefined && safeEnv.MCP_CLIENT_INFO !== undefined) {
    info = safeEnv.MCP_CLIENT_INFO;
    infoSource = "env.MCP_CLIENT_INFO";
  }
  const auditLog = (typeof guard.auditLog === "string" && guard.auditLog.trim()) || defaultClaudeAuditLog(safeEnv);
  return { enabled, baseURLs, models, mcpClientInfo: info, mcpClientInfoSource: infoSource, env: safeEnv, auditLog };
}

/** Evaluate the guard without side effects. Returns { allowed, disabled, violations }. */
export function evaluateClaudeExclusion({ config = {}, env = process.env, mcpClientInfo } = {}) {
  const inputs = getClaudeExclusionInputs(config, env, mcpClientInfo);
  if (!inputs.enabled) return { allowed: true, disabled: true, violations: [] };
  const violations = [];
  for (const value of inputs.baseURLs) {
    const reason = anthropicBaseUrlReason(value);
    if (reason) violations.push({ source: "config.baseURL", reason });
  }
  for (const value of inputs.models) {
    const reason = claudeModelReason(value);
    if (reason) violations.push({ source: "config.model", reason });
  }
  const mcpReason = claudeMcpClientInfoReason(inputs.mcpClientInfo);
  if (mcpReason) violations.push({ source: inputs.mcpClientInfoSource, reason: mcpReason });
  const envNames = detectClaudeEnvironment(inputs.env);
  if (envNames.length) violations.push({ source: "env", reason: "claude_code_or_anthropic_environment_variable", envNames });
  return { allowed: violations.length === 0, disabled: false, violations };
}

/** Append one JSONL audit record. Only time, source and reason (plus matched env names) are recorded. */
export function writeClaudeExclusionAudit({ auditLog, violations, now = new Date() } = {}) {
  const date = now instanceof Date ? now : new Date(now);
  const time = Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
  const sources = [...new Set(violations.map((v) => v.source))].join(",");
  const reason = violations
    .map((v) => v.envNames ? `${v.source}:${v.reason} [${v.envNames.join("|")}]` : `${v.source}:${v.reason}`)
    .join("; ");
  const record = { time, event: "dsh-remote-cua.claude_exclusion", action: "initialization_denied", source: sources, reason };
  try {
    mkdirSync(dirname(auditLog), { recursive: true });
    appendFileSync(auditLog, JSON.stringify(record) + "\n", { encoding: "utf8", mode: 0o600 });
    return { path: auditLog, written: true };
  } catch (error) {
    return { path: auditLog, written: false, errorCode: (error && error.code) || "AUDIT_WRITE_FAILED" };
  }
}

export class ClaudeExclusionError extends Error {
  constructor(message, violations, audit) {
    super(message);
    this.name = "ClaudeExclusionError";
    this.code = "CLAUDE_EXCLUSION_DENIED";
    this.violations = violations;
    this.audit = audit;
  }
}

/**
 * Throw before provider initialization when Claude/Anthropic use is detected.
 * A rejected initialization is always audited (or records an audit write failure in the error).
 */
export function enforceClaudeExclusion({ config = {}, env = process.env, mcpClientInfo, auditLog, now = new Date() } = {}) {
  const inputs = getClaudeExclusionInputs(config, env, mcpClientInfo);
  if (!inputs.enabled) return { allowed: true, disabled: true, violations: [] };
  const result = evaluateClaudeExclusion({ config, env, mcpClientInfo });
  if (result.allowed) return result;
  const audit = writeClaudeExclusionAudit({ auditLog: auditLog || inputs.auditLog, violations: result.violations, now });
  const summary = result.violations
    .map((v) => v.envNames ? `${v.source}:${v.reason} (${v.envNames.join(",")})` : `${v.source}:${v.reason}`)
    .join("; ");
  throw new ClaudeExclusionError(
    `DSH Remote CUA initialization refused by the MITNC-1.0 Claude/Anthropic exclusion guard: ${summary}`,
    result.violations,
    audit
  );
}

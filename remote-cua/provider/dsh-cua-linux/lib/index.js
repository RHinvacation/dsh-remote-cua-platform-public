// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/*
 * Remote Linux X11 CUA provider. Uses the official dsh-cua authorization/tool
 * runtime (installCua), with a native JSONL channel tunneled to a paired Linux
 * desktop's green bridge. No model key is used or forwarded here.
 */
import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import Schema from '@deepseek-ai/schemastery';
import { installCua } from '@deepseek-ai/dsh-cua';
import { CuaConfigFields } from '@deepseek-ai/dsh-cua/config';

const CAPABILITIES = {
  platform: 'linux',
  methods: [
    'getCapabilities',
    'listApps',
    'findApps',
    'getApp',
    'launchApp',
    'activate',
    'show',
    'listWindows',
    'getState',
    'screenshot',
    'mouseMove',
    'toggleMouse',
    'click',
    'typeText',
    'paste',
    'pressKey',
    'sendKeyEvent',
    'scroll',
    'drag',
  ],
  appLevelAccessibility: false,
  systemInput: true,
  keyboard: ['window'],
  browser: false,
  coordinateSpace: 'screenshot-pixels',
};

const GUIDANCE = `Linux X11 remote desktop (via xdotool / ffmpeg x11grab). Each application handle maps to an X11 process/class; use cua.listApps() then cua.getApp({selector}) (requires application access approval) to obtain an appHandle. Installed X11 desktop applications (.desktop entries) appear with isRunning=false and are launched on first selection through launchApp after approval; only applications with visible X11 windows can be controlled. listWindows/getState return window geometry and a text summary; there is no native semantic accessibility tree on this provider, so use screenshot and coordinate-based mouse/keyboard input. Coordinates are relative to the latest screenshot of the window. Unsupported: AX tree actions (listActions/getActionSchema/invoke/performAction/setValue/selectText), wayland-native windows, and UAC/secure-desktop equivalents such as the lock screen.`;

const name = 'cua-linux';
const inject = ['computerUse', 'tools', 'systemPrompt', 'subprocess', 'agents'];
const Config = Schema.object({
  ...CuaConfigFields,
  timeoutMs: CuaConfigFields.timeoutMs.default(6e4),
  connectTimeoutMs: CuaConfigFields.connectTimeoutMs.default(6e5),
  screenshotTimeoutMs: CuaConfigFields.screenshotTimeoutMs.default(6e4),
  axTimeoutMs: CuaConfigFields.axTimeoutMs.default(6e4),
  graceMs: CuaConfigFields.graceMs.default(6e4),
});

function makeHandle(child) {
  let closed = false;
  let outcome = null;
  const done = new Promise((resolve) => {
    const finish = (o) => { if (outcome) return; outcome = o; resolve(o); };
    child.once('exit', (code, signal) => finish({ exitCode: code, signal }));
    child.once('error', (error) => finish({ exitCode: null, signal: null, error }));
  });
  const stop = (sig) => { try { child.kill(sig); } catch (_) {} };
  return {
    stdin: child.stdin,
    stdout: child.stdout,
    stderr: child.stderr,
    done,
    close() { if (closed) return; closed = true; try { child.stdin.end(); } catch (_) {} stop('SIGTERM'); },
    waitForClose() { return done.then(() => {}); },
    waitForExit() { return done.then(() => true); },
    terminate() { stop('SIGKILL'); },
  };
}

async function apply(ctx, config) {
  const helperPath = config.helperPath ?? '/usr/local/bin/dsh-remote-cua-linux';
  if (!isAbsolute(helperPath)) throw new Error('Linux CUA helperPath must be absolute');
  const createChannel = (_owner, _native) => {
    const child = spawn(helperPath, ['--native-stdio'], { stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    return makeHandle(child);
  };
  installCua(ctx, config, {
    helperPath,
    createChannel,
    getGuidance: (_kind, _systemInput) => GUIDANCE,
    capabilities: CAPABILITIES,
  });
}

export { Config, apply, inject, name };

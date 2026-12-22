# Changelog

## License update — 2026-12-22

- **License switch effective date:** 2026-12-22 (Asia/Shanghai).
- **Relicensing commit:** `5745ffdc7d91636fddeebd766ea6eaafb4d2d49b` — `docs: adopt MIT + NO CLAUDE License (MITNC-1.0)`. This follow-up commit completes the version-boundary record, per-file SPDX classification and machine-readable TDM opt-out; it does not rewrite history or backfill releases.
- **Last MIT version:** v1.0.1 (and earlier releases remain under the MIT License under which they were distributed; not retroactive, not backfilled).
- **First MITNC version (planned):** v1.1.0.
- **Version boundary:** v1.0.1 and earlier remain under MIT as distributed; from the relicensing commit onward, the `main` branch is licensed under MITNC-1.0; the next release (planned v1.1.0) will be the first MITNC version.
- Original code by RHinvacation is licensed under the **MIT + NO CLAUDE License (MITNC-1.0, SPDX: `LicenseRef-MITNC-1.0`)**, copyright 2026 RHinvacation. MITNC-1.0 is source-available, not an OSI-approved open-source license. Upstream-derived files and third-party components remain under their original licenses (MIT / BSD-3-Clause etc.); see `THIRD_PARTY_NOTICES.md`.
- Self-developed source files carry `SPDX-License-Identifier: LicenseRef-MITNC-1.0`; upstream-derived files carry their own upstream `SPDX-License-Identifier: MIT` and are excluded from MITNC-1.0. Patch payload headers changed only by SPDX comments; their `patchedSha256` and `patchedBytes` values in `patches/dsh/0.3.0-rc.3/manifest.json` were updated accordingly.
- Machine-readable TDM opt-out added: nginx `X-Robots-Tag "noai, noimageai" always`, HTML `<meta name="robots" content="noai, noimageai">`, and `portal/robots.txt` for AI training/crawling user agents.

## v1.0.1 — 2026-12-17

- Remote Windows CUA upgraded to official DeepSeek Harness **0.3.0-rc.3**:
  - official rc3 provider adaptation (remote transport only) with rc3 dependencies;
  - official rc3 Windows helper payload (`dsh-cua-windows.exe` SHA-256 `754b1e24…`) embedded in Bridge;
  - rc3 runtime key and helper hash verification updated;
  - targets the rc3 shared `@deepseek-ai/dsh-cua` runtime (updated computer-use skill/guidance and approval behavior).
- Rebuilt Windows Bridge, `DSHRemoteCUA-Setup-1.0.1.exe`, Windows x64 package, source/server/web packages as v1.0.1.
- Release scripts and bootstrap defaults now point to `v1.0.1`.
- Full cloud DSH host upgraded from `0.3.0-rc.2` to `0.3.0-rc.3` (not only the CUA subpackage); six platform governance/hardening patches reapplied on rc3.
- Optional official subagent plugins `@deepseek-ai/dsh-subagent-claude-code` and `@deepseek-ai/dsh-subagent-codex` upgraded to rc3 in admin, user and skeleton profiles; profile `pnpm-lock.yaml` regenerated with rc3 references.
- Remote Linux X11 CUA provider metadata upgraded to `1.0.1` / rc3 dependencies.
- The ported remote CUA plugin is also published as its own open-source repository: `RHinvacation/dsh-remote-cua`.

## v1.0.0 — 2026-12-16

- Initial release: multi-user DSH platform, Windows/Linux remote CUA Bridge, console/admin UI, DeepSeek open-source portal.

- Signed-out DeepSeek account menu item 登录 removed via rc3-account-client.patched.js.


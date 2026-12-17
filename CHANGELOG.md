# Changelog

## v1.0.1 — 2026-12-17

- Remote Windows CUA upgraded to official DeepSeek Harness **0.3.0-rc.3**:
  - official rc3 provider adaptation (remote transport only) with rc3 dependencies;
  - official rc3 Windows helper payload (`dsh-cua-windows.exe` SHA-256 `754b1e24…`) embedded in Bridge;
  - rc3 runtime key and helper hash verification updated;
  - targets the rc3 shared `@deepseek-ai/dsh-cua` runtime (updated computer-use skill/guidance and approval behavior).
- Rebuilt Windows Bridge, `DSHRemoteCUA-Setup-1.0.1.exe`, Windows x64 package, source/server/web packages as v1.0.1.
- Release scripts and bootstrap defaults now point to `v1.0.1`.
- The ported remote CUA plugin is also published as its own open-source repository: `RHinvacation/dsh-remote-cua`.

## v1.0.0 — 2026-12-16

- Initial release: multi-user DSH platform, Windows/Linux remote CUA Bridge, console/admin UI, DeepSeek open-source portal.

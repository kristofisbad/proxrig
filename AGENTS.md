# ProxRig project instructions

Standalone ProxRig After Effects tool; this repository is the canonical source.

- `ProxRig.jsx`: installable ES3 ExtendScript source and ScriptUI panel.
- `tests/proxrig_smoke.js`: Node structural smoke test (also guards ES3 syntax).
- `tests/ProxRig-SelfTest.jsx`: in-app self-test; it drives the real panel
  through `buildPanel(win, host)` and saves narrow and wide screenshots.
- `tests/ProxRig-Bench.jsx` times script-side evaluation of a 100-target rig.
  Run it after expression changes and compare against the numbers in
  `PLAN.md`. Render-queue and `saveFrameToPng` timing do not work from a
  script in AE 26.5.
- `README.md` is user documentation; `PLAN.md` is the current product contract.

## Invariants

- Keep `PROXRIG_LIBRARY`'s export names and
  `createRigCore(comp, drivers, targets, propertyIds, poseLayer)` (undo-free,
  restores the selection) stable: `after-effects/ae-motion-agent` calls them.
- The marked RigStack section of `ProxRig.jsx` (`// ---- RigStack v1 (shared
  with AutoCarousel) ----`) stays byte-identical to
  `autocarousel/AutoCarousel-CEP/jsx/RigStack.jsx`.
- New rigs use only v10 ownership: `// ProxRig:v10:<id>:<kind>` headers and
  `ProxRig:v10;` metadata. v9 and older rigs are user content and are never
  changed.

Checks follow the `Plain JSX tool loop` in the shared `ae-extendscript-wsl`
skill. Here:

```bash
node tests/proxrig_smoke.js
node .claude/skills/ae-extendscript-wsl/scripts/run-ae-selftest.mjs --shots <dir> tests/ProxRig-SelfTest.jsx   # look at the screenshots
node .claude/skills/ae-extendscript-wsl/scripts/run-ae-selftest.mjs tests/ProxRig-Bench.jsx
# install-ae-tool.mjs defaults to AE 2026 (the working version, owner decision 2026-12-01); AE_SCRIPTUI_DIR still overrides
AE_SCRIPTUI_DIR="/mnt/c/Program Files/Adobe/Adobe After Effects 2026/Support Files/Scripts/ScriptUI Panels" \
  node .claude/skills/ae-extendscript-wsl/scripts/install-ae-tool.mjs ProxRig.jsx
```

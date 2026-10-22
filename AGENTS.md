# ProxRig project instructions

This is the standalone ProxRig After Effects tool. Its canonical source is
this repository.

- Use the shared `ae-extendscript-wsl` skill for After Effects, ExtendScript,
  and expression work.
- Keep changes focused on ProxRig and preserve user-authored AE resources.
- Read `README.md` and the relevant files under `tests/` before changing
  behavior. Run the applicable tests before handing off the work.

## Layout

- `ProxRig.jsx` is the installable ES3 ExtendScript source and ScriptUI panel.
- `tests/proxrig_smoke.js` is the Node structural smoke test.
- `tests/ProxRig-SelfTest.jsx` is the in-app After Effects self-test.
- `tests/ProxRig-Bench.jsx` times script-side evaluation of a 100-target rig.
  Run it after expression changes and compare against the numbers in
  `PLAN.md`. Render-queue and `saveFrameToPng` timing do not work from a
  script in AE 26.5.
- `README.md` is the user documentation.
- `PLAN.md` holds the current product contract (no history; Git has it).

## Checks

Run after every code change (seconds):

```bash
node tests/proxrig_smoke.js
cp 'ProxRig.jsx' /tmp/ProxRig-check.js && node --check /tmp/ProxRig-check.js
```

The smoke test also guards ES3 syntax, but still inspect changed host code
for post-ES3 syntax. For host verification, run the unattended self-test in
After Effects from WSL (ask first when AE is already running; it may hold
someone's work):

```bash
node .claude/skills/ae-extendscript-wsl/scripts/run-ae-selftest.mjs --shots <dir> tests/ProxRig-SelfTest.jsx
node .claude/skills/ae-extendscript-wsl/scripts/run-ae-selftest.mjs tests/ProxRig-Bench.jsx
```

Pass `--only <case ID or part of its name>` (repeatable) to run only the cases
the change affects; run every case when shared host code changes or before
installing. See "Choose the checks" in the skill.

It drives the real panel through `buildPanel(win, host)` and saves narrow and
wide panel screenshots to `<dir>`; look at them. Install the verified panel
with:

```bash
node .claude/skills/ae-extendscript-wsl/scripts/install-ae-tool.mjs ProxRig.jsx
```

Update `README.md` and `PLAN.md` when user-visible behavior changes. After
verification, review the diff, commit only task files, and push.

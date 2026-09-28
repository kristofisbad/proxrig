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
- `README.md` is the user documentation.
- `PLAN.md` records the approved product contract, milestones, and status.

## Checks

Run after every behavior change:

```bash
node tests/proxrig_smoke.js
cp 'ProxRig.jsx' /tmp/ProxRig-check.js && node --check /tmp/ProxRig-check.js
```

Then inspect changed host code for post-ES3 syntax. For host verification, run
the self-test in After Effects from WSL:

```bash
node .claude/skills/ae-extendscript-wsl/scripts/run-ae-selftest.mjs tests/ProxRig-SelfTest.jsx
```

The runner needs the harness to follow the unattended `AE_SELFTEST` contract in
the skill's `references/ae-selftest-runner.md`. Until it does, run the harness
manually in After Effects with File > Scripts > Run Script File. Update
`README.md` and `PLAN.md` when user-visible behavior changes. After
verification, review the diff, commit only task files, and push.

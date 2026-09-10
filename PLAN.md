# ProxRig v9 simplification plan

## Status

Implementation now includes the stronger fixed ease-out falloff and independent
reaction strength. The Node smoke suite and JSX syntax checks pass. The second
After Effects 26.3 run passed 32 of 34 earlier cases; its two failures were
corrected harness assumptions about live Move distance and invalidated Effect
references. A manual check also exposed a disabled Create-button refresh edge
case, which is fixed. The updated 35-case in-app self-test and compact panel
must be rerun before v9 is considered fully accepted. This is the canonical
plan for ProxRig v9; do not expand the scope without a new user decision.

## Goal

Keep ProxRig as a compact proximity-reaction tool: select drivers, select
targets, choose reactions, and create one editable rig. Reduce visible controls
and compatibility code while preserving the useful 2D/3D behavior, Update,
Bake, safe Remove, and user-resource protection.

## Product decisions

1. Keep nearest-driver behavior with one or more drivers.
2. Keep 2D and 3D visual drivers and targets, including supported parenting.
3. Keep four optional reactions, renamed `Move`, `Scale`, `Rotate`, and
   `Opacity`. Scale remains selected by default.
4. Keep `Set drivers`, `Create`, `Update`, `Bake`, and `Remove`.
5. Rename `Create reaction` to `Create`, `Update reaction` to `Update`,
   `Keep result` to `Bake`, and `Remove reaction` to `Remove`.
6. Remove the generated `Response` control and its two-keyframe curve system.
   Use one fixed quadratic ease-out falloff internally so useful influence
   extends farther through Range without another setting.
7. Remove every generated `ProxRig driver link` identity Slider Control from
   driver layers and delete the associated token/cleanup system.
8. Keep driver Layer Controls on the guide. A missing driver must safely
   contribute no reaction.
9. Rename the target's `ProxRig Link` Layer Control to `ProxRig`.
10. Keep a single source-free guide Shape layer and rename it `ProxRig`.
11. Remove v1-v8 and ProximityField migration, Bake, Remove, and cleanup
    compatibility. Leave old rigs untouched; old versions remain in Git.
12. Remove the permanent instruction, `React with` label, separate driver
    status, multiline status, long confirmations, and tutorial messages.
13. Keep one short visible status line and use its tooltip for details.
14. Remove without confirmation. Keep one short Bake confirmation.
15. Preserve strict ownership, atomic Create/Update, safe cleanup, one-step
    Undo, and all unrelated user-authored resources.

## Final panel

New-reaction state:

```text
[ Set drivers ]

[ ] Move      [x] Scale
[ ] Rotate    [ ] Opacity

[ Create ]

2 drivers · 3 targets ready.
```

Existing-reaction state:

```text
[ Set drivers ]

[ ] Move      [x] Scale
[ ] Rotate    [ ] Opacity

[ Update ]
[ Bake ]  [ Remove ]

3 targets · 2 drivers.
```

Hide Bake and Remove when no current v9 reaction is selected. Change Create to
Update and synchronize the four checkboxes when one complete reaction is
selected. Disable mutation for mixed, damaged, or old selections. Keep panel
refresh event-driven and use no polling.

Use concise states such as `Open a comp.`, `Select drivers.`, `2 drivers set.`,
`Select targets.`, `3 targets ready.`, `Reaction created.`,
`Reaction updated.`, `Reaction removed.`, `Mixed reactions selected.`, and
`Old reaction found.` Put layer names, skip reasons, retained-resource details,
and key counts in the status tooltip.

## Generated resources

Create one source-free guide Shape layer named `ProxRig`, with a numeric suffix
only when necessary. It remains a guide layer and contains no visible Shape
contents.

Its Effect Controls appear in this order:

1. `Range`
2. each enabled amount control in panel order: `Move`, `Scale`, `Rotate`,
   `Opacity`
3. `Driver 1`, `Driver 2`, and so on

Do not create `Response`, `Pull distance`, `Scale amount`, `Rotation amount`,
`Opacity amount`, version controls, identity controls, or other visible
settings. Range and enabled amount controls remain keyframeable.

Each target receives one Layer Control named `ProxRig`, with a numeric suffix
only when an unrelated effect already uses that name. It points to the guide.
Driver layers receive no controls, effects, markers, or other resources.

## Reaction behavior

- `Range` defines the maximum XYZ distance in composition pixels from the
  nearest valid driver. A percentage would be ambiguous across differently
  sized layers, compositions, and 3D depth.
- Use a fixed quadratic ease-out curve internally for falloff from full
  influence to zero. Do not expose curve presets or falloff settings.
- Compute every enabled reaction from the target's pre-Move center. Move must
  not change the proximity strength used by Scale, Rotate, or Opacity.
- `Move` uses the current Pull distance behavior: positive values move toward
  the driver and negative values move away.
- `Scale` adds a percentage of the target's underlying Scale.
- `Rotate` adds degrees to the underlying Z Rotation.
- `Opacity` adds to underlying Opacity and clamps the result to 0-100.
- Preserve true XYZ distance and three-component Move/Scale on 3D layers.
- Preserve the current 2D visible-bounds center behavior and 3D anchor-based
  behavior.
- Preserve live response to animated drivers, targets, Range, and amounts.
- Preserve safe underlying-value fallback when the guide or a driver is
  missing.
- Continue refusing cameras, lights, separated Position for Move, locked
  targets, zero-scale parent chains for Move, and occupied expression slots.

Driver Layer Controls may be changed directly. A valid replacement driver
should work without an identity Slider. Update remains necessary when changing
the number of drivers or enabled reaction types.

## Create and Update safety

Use strict v9 metadata and exact expression headers. Do not treat older
ProxRig/ProximityField expressions as current ownership. Detect old ownership
only far enough to refuse mutation with `Old reaction found.`

Validate the complete operation before changing layers. Create and Update must
remain atomic: on failure restore target expressions, comments, guide controls,
driver links, enabled states, selection, and lock states. Never overwrite a
user expression or claim an unrelated same-named effect.

Update must preserve Range and amount values, keys, interpolation, expressions,
and the exact target set. It may add/remove only the generated amount and
Driver controls required by the chosen configuration. Duplicate or ambiguous
guides/links must be refused without mutation.

## Bake and Remove

Bake acts on one selected complete v9 reaction over the composition work area.
Use this short confirmation:

```text
Bake this reaction over the work area?
```

Keep current frame sampling, static-value handling, key reduction,
verification, user-key conflict refusal, outside-range key preservation,
2D/3D values, and rollback. After a verified Bake, detach only the exact v9
resources.

Remove runs immediately in one Undo group. It clears only exact v9 target
expressions and metadata, reveals underlying values and keys, and removes
unmodified generated links and guide controls. Preserve and detach any guide,
link, or control containing user content or having ambiguous identity. Never
delete by display name alone.

## Code and test changes

Delete code used only for:

- Response creation, key selection, curve reading, and special cleanup;
- driver identity Slider Controls, tokens, metadata, validation, and cleanup;
- v1-v8 and ProximityField detection, legacy Bake/Remove, and legacy guide
  cleanup;
- old labels, permanent instructions, separate driver status, long alerts,
  confirmations, and multiline status sizing.

Update the smoke suite and AE self-test to cover:

- exact v9 ownership and rejection of old rigs;
- no Response or driver identity effects;
- exact generated guide/target controls and their order;
- all four reactions, nearest-driver selection, fixed ease-out falloff, 2D/3D
  behavior, parenting, and missing-resource fallbacks;
- direct valid Driver control replacement;
- atomic Create/Update and safe handling of duplicate or modified resources;
- Bake reduction, conflicts, boundaries, and rollback;
- immediate Remove and preservation of user content;
- compact context-sensitive UI labels and statuses.

Update `README.md` for v9 and remove legacy/Response wording. Update
`AGENTS.md` to remove its reference to the deleted legacy folder while keeping
the standalone-project, shared AE skill, preservation, and verification rules.
Keep `CLAUDE.md` and `GEMINI.md` as thin adapters.

## Verification

Run:

```bash
node tests/proxrig_smoke.js
cp ProxRig.jsx /tmp/proxrig.js
node --check /tmp/proxrig.js
cp tests/ProxRig-SelfTest.jsx /tmp/proxrig_selftest.js
node --check /tmp/proxrig_selftest.js
```

Then run `tests/ProxRig-SelfTest.jsx` in After Effects and record the After
Effects version and result. Search the final source/tests/docs for `Response`,
`ProxRig driver link`, `Create reaction`, `Update reaction`, `Keep result`,
`Remove reaction`, `ProximityField`, and pre-v9 markers. Every remaining match
must be an intentional refusal fixture or historical plan text.

## Acceptance criteria

- The panel matches the two compact states above.
- Driver layers remain untouched.
- The guide contains only Range, enabled amounts, and Driver controls.
- Targets contain only one ProxRig Layer Control per reaction.
- Fixed ease-out falloff replaces Response without changing core proximity use.
- Move does not change the strength of Scale, Rotate, or Opacity.
- Move, Scale, Rotate, Opacity, multiple drivers, 2D/3D, and Update still work.
- Bake and immediate Remove preserve unrelated user work.
- Old rigs are refused and left untouched.
- Automated checks and the After Effects self-test pass.

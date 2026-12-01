# ProxRig plan

Current product contract. Git history holds how it got here.

**Status:** v10 implemented (Pose and the ProxRig side of the shared
stack). Last host run: 2026-11-20, After Effects 27.0x78, 71 of 71 self-test
cases passed; `node tests/proxrig_smoke.js` passes. Narrow and wide panel
screenshots were last checked on 2026-11-19.

## What it does

ProxRig makes target layers react to one or more driver layers (Move, Scale,
Rotate, Opacity) through one editable guide layer.

## Rules

- Create adds one source-free guide Shape layer, `ProxRig` (with a suffix
  only if needed). Its Effect Controls, in order, are `Range`, `Inner Range`,
  `Delay`, `Variation`, `Combine`, the enabled amounts (`Move`, `Scale`,
  `Rotate`, `Opacity`), `Pose` when Pose is on, then `Driver 1`, `Driver 2`,
  and so on. Each target gets one Layer Control, `ProxRig`, pointing to the
  guide. Driver layers get nothing.
- Range is the XYZ distance in comp pixels from a driver. Strength is 1
  within `Inner Range` (default 0) and eases out quadratically to 0 at Range.
- By default only the nearest driver counts. With `Combine` on, all drivers
  count: strengths add up to at most 1, and Move pulls add up to at most one
  full pull, so opposite drivers cancel.
- `Delay` (seconds, default 0) makes farther targets react later: a target
  reads the drivers `Delay × lag ÷ Range` seconds earlier, where `lag` is its
  distance to the nearest driver, measured at Create or Update and capped at
  Range. Moving layers later does not re-measure; Update does.
- `Variation` (percent, default 0) scales each target's amounts by
  `1 + Variation% × seed`, where `seed` is a fixed random number in −1..1 per
  target. Update keeps a target's seed.
- Every reaction uses the target's pre-Move center, so Move never changes the
  strength of the others. Move pulls toward the driver (negative values push
  away), Scale adds a percentage of the underlying Scale, Rotate adds degrees
  to Z Rotation, and Opacity adds to underlying Opacity (clamped 0–100).
- 2D uses the visible-bounds center and 3D uses the anchor with true XYZ
  distance. Parenting is supported.
- A missing guide, driver, `Range`, or amount control means no reaction: the
  property shows its underlying value. A missing option control reads as its
  default, so rigs made before the options existed stay complete; Update adds
  the options.
- The rig refuses cameras, lights, locked targets, separated Position (for
  Move), zero-scale parents (for Move), and occupied expression slots.
- Driver Layer Controls can be re-pointed directly. Changing the driver count
  or the enabled reactions needs Update.
- Create and Update validate first, are atomic, and are one undo step. Update
  keeps Range, option, and amount values, keys, and expressions, and adds any
  selected layers that are not in a reaction yet. Unchecking a reaction
  deletes its amount control.
- Bake works on one complete rig over the work area, after one confirmation:
  `Bake this reaction over the work area?`. It reduces keys, verifies, refuses
  conflicts with user keys, rolls back on failure, then detaches the rig.
- Remove runs immediately in one undo step on any rig the selection resolves
  to, complete or damaged. With only targets selected, it removes just those
  and keeps the rest of the reaction; with the guide selected, or all of the
  targets, it removes the whole reaction. It clears only exact v10 expressions
  and metadata, deletes unmodified generated controls and links that point
  to the guide, to no layer, or to the target itself, and keeps and detaches
  anything with user content or ambiguity (duplicate guides, redirected
  links).
- AE 26.5 re-points a Layer Control to its own layer when the linked layer is
  deleted. A self-reference therefore means "deleted": a deleted guide or
  driver switches the reaction off, and the panel shows `A driver is missing.`
- Ownership uses exact v10 headers (`// ProxRig:v10:<id>:<kind>`, and
  `// ProxRig:v10:<id>:pose:<n>` per Pose property) and `ProxRig:v10;`
  metadata, never display names. v9 and older rigs, including ProximityField
  ones, get `Old reaction found.` and are never changed.
- Library mode: when `PROXRIG_LIBRARY` is visible as a non-null object in the
  enclosing scope, `ProxRig.jsx` populates it and returns without building UI.
  It exports `version` (`10`), `createRigCore` (undo-free `createRig` that
  preserves layer selection and returns `{ id, controller, targets, count, skipped }`),
  and read-only rig-inspection helpers (`findController`, `findControllers`,
  `findRigMembers`, `layerRigId`, `parseRigLine`, `selectionContext`,
  `rigStructureIsComplete`, `controllerDrivers`, `controllerPoseLayer`,
  `targetProperty`, `findEffect`, `expressionOwnedBy`, `expressionIsOurs`,
  `setFault`).
- Out of scope: a Response curve, driver identity controls, and migration of
  old rigs.

## Drivers

- Only **Set drivers** changes the set drivers. Selecting a rig never replaces
  them, and they stay set after Create for the next group of targets.
- Changing the comp clears them.
- With a complete rig selected, Update uses the rig's own drivers, unless
  drivers were set since the last Create or Update. Then Update uses the set
  drivers.

## Panel

```
[ Set drivers ]  [ Set pose ]
[ ] Move      [x] Scale
[ ] Rotate    [ ] Opacity
[ ] Pose
[ Create ]                ← Update when a rig is selected
[ Bake ]  [ Remove ]      ← only for a selected rig
2 drivers · 3 targets ready.
```

Selecting one complete rig syncs the checkboxes and shows Update, Bake, and
Remove. Buttons are never disabled: a click on a disabled ScriptUI button
fires no event, not even the `mousedown` refresh, so a button disabled on a
stale selection swallowed the first click (measured in AE 26.5; see the
shared skill's `ae-project-rules.md`). Instead each click revalidates: a
damaged rig allows only Remove, mixed or old selections refuse mutation, and
refusals appear in the status line. A click whose Create/Update label was
changed by the refresh does nothing and asks for another click. Refresh is
event-driven, with no polling. The options live only on the guide, not in the
panel.

## Status messages

Context: `Open a comp.` · `Select drivers.` · `2 drivers set.` ·
`2 drivers · 3 targets ready.` · `2 drivers · 3 targets.` (rig selected) ·
`Pose: <layer name>.` (appended when a pose is set) ·
`Update to 2 drivers.` · `Update adds 1 target.` ·
`Update to 2 drivers, adds 1 target.` · `A driver is missing.` ·
`Damaged reaction selected.` · `Mixed reactions selected.` ·
`Old reaction found.`

Results: `Reaction created.` · `Reaction updated.` · `Reaction baked.` ·
`Bake cancelled.` · `Reaction removed.` · `1 target removed.`

Refusals with their own text: `Set a pose layer.` ·
`The pose layer has no keyed properties.` · `The pose layer can't be a target.` ·
`Pose and <X> both change <X>.` · `Bake the carousel first.`

Expected refusals show their short reason in the status line (for example
`Target is locked.`) with no dialog. Only unexpected After Effects errors show
an alert, with `After Effects error.` in the status line. Names, counts, and
details go in the tooltip.

## Performance

AE's expression engine is slow at math, so expressions stay lean:
reactions read Position instead of calling `thisLayer.toWorld` (which also
evaluated the other reactions), and the Move inversion exits early out of
reach and tries the nearest driver first. `tests/ProxRig-Bench.jsx` times
script-side evaluation of 100 targets × 3 drivers; on 2026-11-19 (AE 27.0,
JavaScript engine, v10 RigStack form) all four reactions took 418 ms per
frame (Move alone 83, the other three 450, all options on 530). Pose is not
benched yet. Script timing re-evaluates Position
for each reading reaction, so it overstates render cost. Neither the render
queue nor `saveFrameToPng` could be timed from a script in AE 26.5. Large
rigs preview slowly; Bake before final renders.

## Pose

Pose reacts with any keyed property, built on Cascade's property engine.
ProxRig expressions are also shareable with AutoCarousel (see "Sharing with
AutoCarousel"); v9 rigs keep playing, show `Old reaction found.`, and are
never changed.

- The user keys any properties on one layer, the **pose layer**, from rest
  (first key) to full reaction (last key). Targets move from their own value
  toward the pose as the driver strength goes from 0 to 1. The pose layer
  can be hidden; it is never changed and gets nothing.
- Panel: a `Set pose` button next to `Set drivers` (same rules: only the
  button changes it, it stays set after Create, a comp change clears it),
  and a fifth checkbox, `Pose`. Pose needs a set pose layer with at least
  one property that has two or more keys; otherwise Create refuses with
  `Set a pose layer.` or `The pose layer has no keyed properties.`.
- The guide gets a `Pose` Layer Control (after the amount controls, before
  `Driver 1`), so the pose layer can be re-pointed live for matching
  properties; a changed set of keyed properties needs Update.
- Wired properties, target matching, and copy kinds come from Cascade
  (`cascade/Cascade.jsx`): leaf properties with 2+ keys that can take an
  expression; matching by the same name/match-name path, then the same
  match name at the same sibling index, separated Position component-wise,
  3D pose to 2D target uses X/Y. With `rest` the pose value at its first
  key, `full` at its last key, and `s` the strength (after Variation):

  | Kind (as Cascade classifies it) | Target value |
  |---|---|
  | proportional (Scale, Opacity, Fill/Stroke opacity, Rectangle/Ellipse Size) | `own × (1 + s × (full ÷ rest − 1))` per component; additive where `rest` is 0 |
  | additive (Position, Rotation, Anchor, sliders, angles, points, Trim Paths, Roundness, Stroke Width, ...) | `own + s × (full − rest)` |
  | color | `own + s × (full − own)` per channel |
  | exact (dropdowns, all-Hold one-dimensional parameters) | `full` when `s ≥ 0.5`, else `own` |

- Unlike Cascade, **Time Remap** is wired (additive): key the pose layer's
  Time Remap from the start to the end of a precomp animation and each
  target precomp plays that far into its own animation as the driver comes
  close. Targets without Time Remap enabled skip it (reported).
- Expressions read `rest` and `full` live with `key(1).value` and
  `key(numKeys).value`, so editing the pose keys updates every target.
- Pose shares the strength, Range, Inner Range, Delay, Variation, and
  Combine of the other reactions. A pose property that a checked built-in
  reaction also writes (Position with Move, Scale with Scale, Z Rotation
  with Rotate, Opacity with Opacity) refuses Create: `Pose and Scale both
  change Scale.`
- A target property with no match, or with a foreign expression, is skipped
  and reported in the tooltip; the rest of the rig is created (Cascade's
  rule). A generated expression that AE reports as an error is removed and
  reported as skipped.
- Bake and Remove cover Pose properties like the built-in reactions.
- The Cascade functions ProxRig needs are ported into one marked section of
  `ProxRig.jsx` (`// ---- Ported from cascade/Cascade.jsx 0a659eb ----`),
  adapted only where ProxRig's structure needs it. The two files are
  maintained separately.

## Sharing with AutoCarousel

AutoCarousel v11 and ProxRig v10 can rig the same card layers, so a carousel
lays the cards out and a ProxRig driver (a cursor, a null, any layer) makes
them react as they pass it. This contract is identical in both repositories'
`PLAN.md`; change it in both or neither. Cascade is not part of it.

- **One shared expression per property.** A property either tool needs that
  the other already owns gets one combined expression made of blocks, always
  in this order whatever was applied first:

  ```
  // RigStack:v1
  var rigStackValue = value;
  // AutoCarousel:v11:id=<rig> begin
  rigStackValue = (function (value) { ...layout...; return result; })(rigStackValue);
  // AutoCarousel:v11 end
  // ProxRig:v10:<id>:<kind> begin
  rigStackValue = (function (value) { ...react(value)... })(rigStackValue);
  // ProxRig:v10 end
  rigStackValue;
  ```

  Each block is the tool's own expression as a function body that ends in
  `return` (with its own `try`/`catch` returning `value`), called with the
  previous block's result as `value`, so neither tool's math changes and
  their variable names cannot collide. **Both tools always write this form**,
  even when they are alone on a property, so either tool can insert or
  remove its own block by the markers without parsing the other's code.
- **Order is fixed:** AutoCarousel (layout) first, ProxRig (reaction) second.
  ProxRig's Scale, Rotate, and Opacity reactions build on the carousel's
  values, and its Move pulls from the carousel position. ProxRig measures
  distance from evaluated Position, which already includes the carousel.
- **Each tool edits only its own block.** It adds, rewrites, or removes its
  block by exact begin/end markers and never touches the other's. Removing
  the last block leaves no expression; removing one of two leaves the other
  alone in the stack.
- **Refusals change only for the partner:** a property holding a `RigStack:v1`
  expression whose blocks are all AutoCarousel v11 or ProxRig v10 is
  shareable. Any
  other expression, and any older AutoCarousel (v2-v10) or ProxRig (v9 and
  earlier) expression, is still refused as user content and never changed.
  Older versions of either tool see the stack as foreign and refuse it.
- **Bake:** AutoCarousel Bake samples only its own block (it evaluates the
  stack without the ProxRig block), writes keys, removes its block, and keeps
  ProxRig's block, which then reacts to the keys. ProxRig Bake refuses while
  an AutoCarousel block is present: `Bake the carousel first.`
- **ProxRig Delay** measures its lag with the carousel block on. On cards
  that keep moving the lag is a snapshot; the panel notes this, and it is a
  known limit.
- **Overlaps on one card:** 3D AutoCarousel turns cards through Orientation
  and ProxRig Rotate writes Z Rotation, so those never stack. 2D Rotation,
  Position, Scale, and Opacity stack.
- **Two panels, one linked hint.** The tools stay separate panels. When the
  selected AutoCarousel rig has cards carrying a ProxRig block, the
  AutoCarousel panel shows one line, `Linked: ProxRig reaction on N cards.`
  The ProxRig panel adds nothing.
- **Tests (both repos):** a shared fixture of stacked expressions (both
  apply orders, remove either, re-apply, Update of either side, foreign and
  older-version expressions refused) in each Node smoke test; the AE
  self-tests build both rigs on one comp and check evaluated values against
  carousel-only plus reaction-only math; ProxRig's bench reruns on
  carousel-driven targets.

## Tests

- `tests/proxrig_smoke.js` loads the script's test API in Node. It covers
  ownership metadata, reaction math, falloff, Inner Range, Combine,
  Variation, Delay, 2D and 3D, missing-resource and self-reference fallbacks,
  Bake reduction, refusal errors, balanced undo groups, and no undo group for
  refused actions; Pose math for every kind, matching (path, index fallback,
  separated Position, 3D to 2D), Time Remap wiring, Pose conflicts, and v9
  refused as old; the RigStack fixture with a synthetic AutoCarousel block;
  plus source guards (ES3 syntax, no polling, no Null or Solid helpers,
  ASCII-only ExtendScript, no visible version numbers).
- `tests/ProxRig-SelfTest.jsx` runs unattended through the `AE_SELFTEST`
  runner (71 cases). It covers the core API across layer kinds, frame rates,
  inputs, options, adding and partially removing targets, repeat and cleanup,
  and forced mid-operation failures in Create, Update, and Bake; Pose on
  Roundness, Tint amount, Scale, and precomp Time Remap, a live re-point of
  `Pose`, Update after keying a new pose property, and Bake and Remove of
  Pose; RigStack with a synthetic AutoCarousel block (both apply orders,
  remove either, Bake refusal). It also builds the real panel, drives it with
  `notify`, and captures narrow and wide screenshots with `--shots`.
- Manual checks: one-step Undo, docked-panel layout, and mouse-driven refresh.

## Open items

- **Bench Pose:** add a run with Pose on two properties, then record the
  numbers under Performance.
- **RigStack drift guard:** the byte-identity check against
  `AutoCarousel-CEP/jsx/RigStack.jsx` lives only in
  `autocarousel/tests/autocarousel_smoke.js`, and it skips when
  `../proxrig/ProxRig.jsx` is missing, so ProxRig can change its copy
  unnoticed. Add the same check to `tests/proxrig_smoke.js`.
- **Installed copy:** the panel installed in AE 2026 is from 2026-11-19 and
  predates the `PROXRIG_LIBRARY` hook (`e7a7528`); the v10 Pose and RigStack
  work is in it. Reinstall it with `AE_SCRIPTUI_DIR` set to the AE 2026 folder
  (see `AGENTS.md`).

# ProxRig plan

Current product contract. Git history holds how it got here.

**Status:** v9 is implemented and passes the Node checks. The 35-case in-app
self-test and a manual check of the compact panel still need a run.

## What it does

ProxRig makes target layers react to the nearest of one or more driver layers
(Move, Scale, Rotate, Opacity) through one editable guide layer.

## Rules

- Create adds one source-free guide Shape layer, `ProxRig` (with a suffix
  only if needed). Its Effect Controls, in order, are `Range`, the enabled
  amounts (`Move`, `Scale`, `Rotate`, `Opacity`), then `Driver 1`, `Driver 2`,
  and so on. Each target gets one Layer Control, `ProxRig`, pointing to the
  guide. Driver layers get nothing.
- Range is the XYZ distance in comp pixels from the nearest valid driver.
  Falloff is a fixed quadratic ease-out, with no curve setting.
- Every reaction uses the target's pre-Move center, so Move never changes the
  strength of the others. Move pulls toward the driver (negative values push
  away), Scale adds a percentage of the underlying Scale, Rotate adds degrees
  to Z Rotation, and Opacity adds to underlying Opacity (clamped 0–100).
- 2D uses the visible-bounds center and 3D uses the anchor with true XYZ
  distance. Parenting is supported. Missing drivers or guide fall back to the
  underlying values.
- The rig refuses cameras, lights, locked targets, separated Position (for
  Move), zero-scale parents (for Move), and occupied expression slots.
- Driver Layer Controls can be re-pointed directly. Changing the driver count
  or the enabled reactions needs Update.
- Create and Update validate first, are atomic, and are one undo step. Update
  keeps Range and amount values, keys, and expressions.
- Bake works on one complete rig over the work area, after one confirmation:
  `Bake this reaction over the work area?`. It reduces keys, verifies, refuses
  conflicts with user keys, rolls back on failure, then detaches the rig.
- Remove runs immediately in one undo step. It clears only exact v9
  expressions and metadata, deletes unmodified generated controls, and keeps
  anything with user content.
- Ownership uses exact v9 headers (`// ProxRig:v9`) and metadata
  (`ProxRig:v9;`), never display names. Older rigs, including ProximityField
  ones, get `Old reaction found.` and are never changed.
- Out of scope: a Response curve, driver identity controls, and migration of
  old rigs.

## Panel

```
[ Set drivers ]
[ ] Move      [x] Scale
[ ] Rotate    [ ] Opacity
[ Create ]                ← Update when one complete rig is selected
[ Bake ]  [ Remove ]      ← only for a selected rig
2 drivers · 3 targets ready.
```

Selecting one complete rig syncs the checkboxes. Mixed, damaged, or old
selections disable mutation. Refresh is event-driven, with no polling.

## Status messages

`Open a comp.` · `Select drivers.` · `2 drivers set.` · `Select targets.` ·
`3 targets ready.` · `Reaction created.` · `Reaction updated.` ·
`Reaction removed.` · `Mixed reactions selected.` · `Old reaction found.`
Names, skip reasons, and key counts go in the tooltip.

## Tests

- `tests/proxrig_smoke.js` covers ownership, generated controls and their
  order, reaction math, falloff, 2D and 3D, fallbacks, atomic Create and
  Update, Bake reduction, Remove, and the panel states.
- `tests/ProxRig-SelfTest.jsx` covers the same in real AE (35 cases).

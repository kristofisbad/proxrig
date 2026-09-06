# Standalone repository note

This repository contains one After Effects tool at the repository root. It was
extracted from the former `after-effects-scripts` monorepo without Git history.
In the inherited guidance below, interpret a path such as `tools/<this-tool>/...`
as a root-relative path in this repository. References to other tools are
examples only. Run this repository's own tests; do not expect sibling tools to
be present. There is no root tool catalog to update.

# Agent Instructions

This repository contains Adobe After Effects scripts (`.jsx`) and CEP extension
panels that use HTML/CSS/JavaScript with an ExtendScript host.

When working as an AI agent in this repository, please strictly follow these rules.

## Non-negotiables

If you read nothing else, read these:

1. **Target ES3.** No `let`/`const`, arrow functions, `JSON`, `Array.prototype.indexOf`, template literals, or trailing commas in any `.jsx` file.
2. **Tag every generated resource** with a stable ownership prefix, and never touch a resource you do not own.
3. **Never overwrite or remove user-authored** expressions, effects, keyframes, markers, layers, comments, or layer state.
4. **Wrap mutations in an undo group** and reach `app.endUndoGroup()` via `finally`.
5. **Keep changes scoped.** Do not refactor, reformat, or "improve" files the task did not ask about.
6. **Update the tool's `README.md`** (and any relevant manual) whenever user-visible behavior, controls, installation, or workflow changes.
7. **Verify before committing** — see [Verification](#verification). It lists real commands; run them.

## Working agreements

1. **Keep Documentation Current:** Whenever a tool is added or its user-visible behavior, controls, installation, or workflow changes, update that tool's `README.md`. Add new tools to the root `README.md` catalog with a concise description and link. Update relevant user manuals when their workflows or controls change.
2. **Commit Changes:** After completing the [Verification](#verification) steps, commit only the files belonging to the task with a descriptive commit message and push the commit. If pushing fails, report the reason without rewriting history. Never commit OS or editor debris (`*:Zone.Identifier`, `.DS_Store`, `Thumbs.db`) — add it to `.gitignore` instead.

### README audience and length

- Write every `README.md` for an After Effects user, not for repository
  maintainers or AI agents.
- Keep the root README to a short tool catalog and installation entry points.
- Keep each tool README concise: what the tool does, how to start, the controls
  the user needs, and limitations that can affect their work.
- Do not put test commands, test-harness links, repository structure, agent
  instructions, source architecture, ownership mechanics, internal IDs,
  implementation details, release notes, or exhaustive feature inventories in
  a README. Those belong in `AGENTS.md`, the tool's `tests/` directory, source
  comments, or a dedicated developer document.
- Add a longer user manual only when the workflow genuinely needs one. Link it
  from the tool README instead of copying the manual into the README.

### External references

- Browse external references only when the task needs them. Start with the
  local source, tests, and the exact error or symptom.
- For `.jsx` objects, methods, properties, version changes, and match names, use
  the [After Effects Scripting Guide](https://ae-scripting.docsforadobe.dev/)
  first.
- For expression methods, return dimensions, layer-space transforms, and engine
  changes, use the [After Effects Expression Reference](https://ae-expressions.docsforadobe.dev/)
  first.
- Use [MotionScript](https://www.motionscript.com/) for expression math and
  motion concepts. Its examples may be old. Adapt and test them.
- Use the [Plainly expression library](https://www.plainlyvideos.com/after-effects-expressions-library)
  and [ReelSmart expression library](https://reelsmart.co/expression-library/)
  only for ideas and patterns.
- Do not treat an expression library as proof that code is correct. Do not copy
  snippets blindly. Check the property type, dimensions, parenting, coordinate
  space, expression engine, attribution, and license.
- External examples never override repository invariants, smoke tests, or real
  After Effects results.

## Change discipline

- **Keep changes scoped.** Do not inspect, refactor, reformat, or modify unrelated scripts unless the task explicitly requires it.
- **Preserve existing work.** Check the working tree before editing. Never overwrite, discard, or commit unrelated user changes.
- **Preserve compatibility.** Existing managed rigs should remain detectable for Update, Bake, and Remove whenever practical. If compatibility cannot be preserved, document the limitation clearly.
- **Remove dead code.** When removing a feature, also remove its unused handlers, helpers, UI state, documentation, and tests.
- **Avoid unnecessary expression changes.** Renaming an HTML label does not require renaming Effect Controls or expression references.
- **Get the exact symptom before patching a reported bug.** "It doesn't work" is not enough to act on — get the precise failure (exact error text, which mode/render path, which control, static vs. live). A wrong guess costs a full fix-test-report cycle; asking one clarifying question first is cheaper than that cycle.

## Ownership and non-destructive behavior

- Tag generated layers, effects, expressions, markers, and other managed resources with a stable ownership prefix.
- Remove, Bake, and Update must modify only resources owned by the current script and instance.
- Never overwrite or remove user-authored expressions, effects, keyframes, markers, or layers.
- Multi-instance tools must use an immutable internal ID. Do not use editable layer names or display names as the only identity mechanism.
- Store and restore user state when a script temporarily changes it, including layer-label colors, parenting, timing, selection, and enabled states.
  - State that must survive **Bake** specifically (e.g. a layer's original label color before a rig recolors it) needs to live somewhere Bake doesn't touch — `layer.comment`, not embedded only inside the expression string. Bake clears the expression before Remove ever gets a chance to read a value back out of it.
  - `layer.comment` is shared with the user. Read/write only your own tokens (`AC_ORIG_LABEL=`, `AC_ID=`, `ProxRig Controls:v8`) and strip only those on cleanup — never blank the whole comment.
- Cleanup must remain safe when a managed rig is incomplete or some generated resources were manually deleted.
- Bake must not write a keyframe on every sampled frame when the underlying value is actually static — sample first, and if all sampled values match within a small epsilon, write a single value instead of a run of identical keyframes. When some values match but real keyframes already exist just outside the bake range, write matching boundary keys rather than clobbering adjacent animation with a flat `setValue`.
- Update operations should preserve existing keyframes, live control values, and user adjustments whenever the affected structure has not changed.
- Prefer native `matchName` values when locating or creating AE properties. Treat display names as unstable and potentially localized.
- Duplicate layer names make `thisComp.layer("Name")` lookups ambiguous (resolves to whichever match the engine happens to pick). Warn the user when a duplicate is detected rather than silently resolving to a possibly-wrong layer.

### Helper layers

- **Create helper/controls layers with `comp.layers.addShape()`, not `addNull()` or `addSolid()`.** Solids clutter the Project panel's "Solids" folder and leave a source item behind that cleanup must also delete. Shape layers have no project-panel footprint.
- Name-collision-proof the created layer (see `uniqueControlName` in `tools/proxrig/ProxRig.jsx`), but do not rely on the name for ownership — see below.

### Ownership tags and versioning

- Write the **versioned** tag; detect on the **version-less** prefix. Bump the version when the expression format changes.
- Keep detecting legacy prefixes. These are live today and must not be dropped:
  - `// ProximityField:` and `ProximityField Controls:` / `"PF Controls"` (`tools/proxrig/ProxRig.jsx`)
  - `// StaggeredWaveAnimator:` (`tools/cascade/Cascade.jsx`)
  - `// CoverflowCarousel:` (`tools/autocarousel/AutoCarousel-CEP/jsx/CarouselShared.jsx`)
- The tool README heading version (`ProxRig.jsx (v8)`) and the expression tag version (`// ProxRig:v8`) move together. Bump both, or neither.
- Base ownership checks on `layer.comment`, not the layer name — `isOwnedControl` in `tools/proxrig/ProxRig.jsx` is the pattern to follow, so renaming a Controls layer does not orphan the rig.

## ExtendScript conventions

- **Target ES3.** ExtendScript predates modern JavaScript: use `var` (no `let`/`const`), no arrow functions, no `JSON`, no `Array.prototype.indexOf`, no trailing commas. `String.prototype.indexOf` **is** allowed; for arrays, use a helper (see `acArrayIndexOf` in `CarouselShared.jsx`).
- **No non-ASCII literals in strings.** Use `\uXXXX` escapes (e.g. `"→"` for an arrow) — literal UTF-8 in string literals can break depending on how AE reads the file. Comments may contain non-ASCII. This rule is ExtendScript-only; the CEP web-side HTML/CSS/JS may use literal UTF-8.
- **Tag generated expressions.** Scripts that write expressions must start them with an ownership comment (e.g. `// ProxRig:v7`) and detect their own expressions by prefix (`// ProxRig:`) so Remove/Bake never touch user code.
- **Prefer live controls over baked constants.** Put tunable values into Slider/Checkbox Controls on a dedicated shape layer (e.g. `ProxRig Controls`) and read them from expressions with baked fallbacks (`try { ... } catch (e) { return fallback; }`), so users can tweak without re-applying and expressions survive a deleted controls layer.
- **Wrap mutations in undo groups** (`app.beginUndoGroup`/`endUndoGroup`) and ensure `app.endUndoGroup()` is reached via `finally`, not duplicated across success and error paths.
- Open the undo group **before** creating any layer, footage import, or project folder — resources created before `beginUndoGroup` are orphaned by an undo.
- Validate `app.project.activeItem` is a `CompItem` before composition operations. Validate selection counts, property capabilities, layer types, dimensions, and custom-path sources before beginning mutations.
- Guard ScriptUI handlers with try/catch and a useful `alert`. CEP host errors should instead be returned to and displayed clearly by the HTML interface.
- Do not report success on a failed path. A handler that alerts an error and then falls through to a "Done, N layers processed" alert is a bug.

### Known AE scripting pitfalls

**Coordinate spaces**

- A Position expression must not call `thisLayer.toWorld()` (circular reference). Derive world position from the pre-expression `value` (`parent.toWorld(value)` when parented).
- AE 26.3 native `AutoOrientType.ALONG_PATH` follows an expression-driven 2D
  Position correctly for unparented forward and reverse motion, but its rendered
  facing is wrong under a rotated, non-uniformly scaled parent. Path+ v3's
  verified solution measures the parent's world X/Y basis with
  `parent.toWorldVec(...)`, solves that 2x2 basis for the desired world direction,
  and uses the resulting local angle in an owned Rotation expression. Do not
  assume native Auto-Orient is parent-safe.
- Assigning `layer.parent` makes AE compensate the child's transforms to prevent
  a visual jump. A parent-space orientation test must reset the child's Rotation
  and Scale after parenting when it intends to test a zero offset; otherwise it
  is measuring AE's compensation as an additional user rotation.
- A 2D parent chain with `0%` X or Y Scale has no invertible parent-space
  Position solution. Path+ v3 refuses that target at the current frame instead
  of installing an expression that can return an invalid numeric result.
- A Hold-keyframed motion source can be stationary across a Progress interval,
  so no facing direction exists there. Path+ v3's owned Rotation expression
  falls back to the underlying Rotation value during that interval.
- Do not add a world-space direction or delta onto a layer's *local*-space `value` when its parent has rotation or non-uniform scale. Compute the full desired world position and round-trip it through `parent.fromWorld(...)`.
- For source-bounds compensation such as `tools/bounds-plus/Bounds+.jsx`, Position is already in the parent's coordinate space. Transform the source-local bounds delta through only the target layer's own Scale and Rotation; the parent transform is applied afterwards by AE. Including the parent in the compensation applies it twice.
- Do not use `thisLayer.toWorldVec(...)` followed by `parent.fromWorldVec(...)` as a shortcut for Bounds+-style Position compensation. In real AE tests this produced incorrect results on rotated and non-uniformly scaled parents.
- For a 3D layer-local vector, AE's Orientation destination angles apply to the vector in Z, Y, X order. Apply the separate X Rotation, Y Rotation, and Z Rotation properties afterwards in X, Y, Z order. Orientation and Rotation are not interchangeable.
- A 2D Position value has no `[2]` element — never emit a Z component for 2D targets, even when distances are computed in 3D.
- AE scripting may nevertheless return a trailing zero when evaluating a 2D Position property. Normalize snapshots and comparisons to the layer's intended dimension count; generated 2D expressions must still return only X and Y.
- Distance/depth calculations should make a deliberate, commented choice about whether to include the Z axis (2D-plane-only distance vs. true 3D distance) rather than silently defaulting one way or the other.

**Bounds and live-lock expressions**

- Applying or changing a live lock must not cause even a small visible jump at the current frame. Capture the pre-change evaluated Position at one immutable comp time, assign the owned expression, evaluate it at that same time, and fold any difference back into the owned fixed offset. Roll back the prior expression and enabled state if evaluation or correction fails.
- Do not assume `sourceRectAtTime()` called from ExtendScript and from an expression will be numerically identical enough for a no-jump guarantee. Verify the final evaluated Position after assignment rather than relying only on the precomputed rectangle.
- `sourceRectAtTime()` describes source/vector or glyph bounds, not raster-effect halos. Bounds+ intentionally ignores Glow, Blur, Drop Shadow, and similar raster expansion; document this rather than presenting it as a visible-pixel lock.
- Source Text keyframes change discretely. When text changes, the unlocked side may move instantly; the chosen locked edge must remain fixed.
- Bounds+ skips Auto-Oriented layers because its explicit local-transform compensation does not include AE's implicit auto-orientation transform. Do not silently apply a mathematically incomplete lock.

**Properties and match names**

- Shape-layer Stroke/Fill match names are `ADBE Vector Graphic - Stroke` / `ADBE Vector Graphic - Fill`; the `ADBE Vector Filter - ...` family is only the modifiers (Trim, Merge, Repeater, ...). Calling `addProperty` with an invalid match name **hangs AE 26.x** (UI thread blocks, no error) instead of throwing — double-check match names against the scripting guide.
- The Star shape's inner roundness match name carries AE's historical typo: `ADBE Vector Star Inner Roundess`.
- When more than one UI option maps to the same underlying property `matchName` (e.g. two different "modes" of animating Scale), enabling both at once causes one to silently overwrite the other's expression with no error or warning. Make such options mutually exclusive at the property-definition level, or explicitly merge their effect into a single expression — never let two independent checkboxes race to write the same property.
- Cameras and lights cannot hold effects (relevant for effect-based tagging).
- Parenting a camera only carries Position/Orientation automatically — Point of Interest is unaffected by parenting and needs its own expression if the camera should track a moving target.
- Scaling pivots around the anchor point; off-center anchors make layers drift while scaling.

**Layers, comps, and lookups**

- `CompItem.activeLayer` does not exist. For "primary layer" workflows, use `comp.selectedLayers` — but see [Open questions](#open-questions) before relying on its ordering.
- Do not rely on `===` alone when comparing AE host objects obtained through
  different access paths such as `comp.selectedLayers`, `comp.layer()`, and
  property traversal. ExtendScript can expose separate wrapper objects for the
  same underlying item. For transient layer comparisons, match the composition
  `id` and layer `index`; for persistent ownership, use an immutable script tag
  because layer indices change when the stack is reordered.
- `comp.layer("Name")` **throws** when there is no match; it does not return `null`. An `if (!layer)` friendly-error branch after it never runs — wrap the lookup in try/catch.
- An instance ID must not be a bare wall-clock timestamp (`"ac_" + new Date().getTime()`): two instances created in the same millisecond collide. Combine it with a counter or a comp-scoped uniqueness check.

**Timing**

- Expressions do not automatically follow a comp's native time-stretch or retiming the way keyframes do — precomposing an already-rigged layer and then stretching/offsetting the resulting precomp layer in the outer comp can shift an expression-driven animation's apparent timing. Baking to real keyframes before that kind of retiming is the reliable fix, not a workaround.
- Path+ v3 is a verified narrow exception for a rig whose source, target, and
  Progress keys all remain inside the same precomp: its halfway position stayed
  correct when the outer precomp layer was stretched to `200%`. Do not generalize
  that result to expressions that read outer-comp time or to arbitrary retiming.

**Host environment**

- **Do not use `app.scheduleTask()` for background polling.** It locks the ExtendScript thread. Update state in response to user actions instead.
- **A script cannot run while a modal dialog is open** ("Cannot run a script while a modal dialog is waiting for response"). Avoid blocking `alert` / `Window.show()` on any path that still has mutations to perform afterwards; report completion through a non-modal status line (as `tools/proxrig/ProxRig.jsx` does).

## ScriptUI panels

- Support both dockable `Panel` instances and floating `Window` instances where applicable.
- Treat a docked panel as permanently loaded even when its tab is hidden. Event
  listeners can still occupy AE's shared ScriptUI thread, so a hidden panel must
  not do background work that can slow or disable unrelated panels.
- Do not rely on `Window.onActivate` as the only selection/state refresh trigger:
  Adobe exposes Window callbacks only for `Window` instances, not dockable
  `Panel` controls. Provide a panel-compatible, intentional user-action refresh
  path, such as a capture-phase `mousedown` listener, and avoid rebuilding
  unchanged controls from that listener. Do not run non-trivial project or UI
  scans from passive `mouseover`/`mousemove` events: real AE 26.3 testing found
  that these event callbacks could block AE's shared ScriptUI thread and stop
  unrelated script panels from responding even while the owning panel was
  hidden or tabbed.
- Make refresh functions read-only, cheap, and idempotent. A refresh may inspect
  the active comp, selection, and owned resources, but it must not create project
  items, open undo groups, or rebuild unchanged controls. This keeps ordinary
  clicks responsive and prevents refreshes from becoming hidden mutations.
- Remember that a capture-phase `mousedown` refresh runs before the clicked
  checkbox, dropdown, or button updates its own value. Do not blindly copy rig
  state back into every control on every `mousedown`, or the refresh can undo the
  choice the user is trying to make. Track a stable context signature (for
  example comp id, selected layer indices, immutable rig ids, and relevant owned
  state) and synchronize controls only when that external context actually
  changes.
- When several selected managed items disagree about a setting, do not invent a
  single value and silently overwrite the UI. Preserve the user's current choice
  or present an explicit mixed state; this prevents a multi-selection refresh
  from changing rigs unintentionally.
- Never rely on hover highlighting as the only indication that a control works.
  Native ScriptUI hover painting is inconsistent across floating and docked
  panels and can look disabled even when clicks are accepted. Use the real
  `.enabled` state, clear visible instructions/status, and test both appearance
  and click behavior in both host modes.
- Keep primary actions accessible at small docked sizes and implement resize handling.
- Test at narrow, short, and wide sizes. Keep the main workflow in a stable
  top-to-bottom order, allow input rows and primary buttons to fill useful width,
  and avoid stretching small labels into visually disconnected islands. A panel
  that only looks correct at one size is not a usable dockable panel.
- Do not repeat the script name as a large heading inside the content when AE's
  panel tab or floating-window title already identifies it. Use that limited
  vertical space for one short sentence that explains the job of the panel.
- Prefer AE's native ScriptUI font and metrics. Custom fonts, weights, and point
  sizes render inconsistently across display scaling and host modes and can cause
  clipping or uneven alignment; use custom typography only when it adds necessary
  hierarchy and has been checked in real AE.
- Use sentence case and consistent terminology throughout labels, buttons,
  tooltips, and status text. Correct singular/plural grammar (`1 layer`, `2
  layers`), spacing, capitalization, and punctuation matter because small copy
  errors make a compact technical tool feel unreliable.
- Keep generated user-facing names short, human, and deterministic. Never expose
  timestamps, random ids, counters, or other ownership data in layer, animator,
  selector, or Effect Control names; store identity in owned comments/tags and
  use a small readable collision suffix only when AE requires unique names.
  Technical-looking names make a working rig feel broken and make the Timeline
  and Effect Controls harder to scan.
- Make status text answer three questions in order: what happened, how many items
  were affected or skipped, and what the user should do next. Put long diagnostic
  detail in a `helpTip` or dedicated details area so narrow panels remain readable.
  Never show a success-looking message after an exception or a zero-result action.
- A `helpTip` is supplemental, not required reading. The first-use workflow must
  remain understandable from the visible labels, grouping, enabled states, and
  status line because many users will never discover the tooltip.
- Minimize required clicks by choosing safe defaults, automatically selecting a
  single unambiguous option, and keeping the common action to one deliberate
  click. When several choices are valid, make the choice explicit instead of
  depending on undocumented selection order.
- A creation action should produce an immediately usable default result. Let the
  user refine ordinary AE keyframes or generated controls afterwards instead of
  requiring separate Set Start, Set End, duration, or setup actions before the
  first result. Add another button only when it represents a genuinely different
  operation, not a prerequisite that can be inferred safely.
- Prefer direct visual context—current Timeline selection, selected property, or
  playhead—over asking for abstract indices or counts. If the chosen context is
  time-sensitive, name it in the action/status and use a predictable reference
  such as the layer start or current frame; hidden timing assumptions make a
  simple tool feel random.
- Keep source and target roles visually and logically distinct. Do not offer the
  same selected item as both roles when that would be invalid or ambiguous; hide
  or disable impossible choices and state exactly what selection is still needed.
- If an AE Effect Control must remain editable because the host cannot make it
  read-only, but changing it directly cannot safely update the whole rig, say so
  in its generated display name (for example, `(set in panel)`) and in the manual.
  Keep the control when it is required for stable references; misleading removal
  is worse than an honest implementation control.
- Treat generated Effect Control display names as compatibility-sensitive UI.
  Expressions and metadata may refer to the exact name, so a clearer name should
  normally apply only to newly created resources. Preserve existing owned names
  during Update/Reconnect unless a tested migration updates every reference.
- Disable or hide controls that do not apply to the current mode.
- Separate normal creation controls from destructive or uncommon actions such as Bake, Remove, Repair, and Reset.
- **Populate a group's children before setting `.visible = false` on it.** Hiding a container first and adding children afterwards can stop the container collapsing correctly later.
- **Avoid nested collapsible sections.** A group hidden two or more levels deep (parent → wrapper → field group) is far more prone to "won't actually collapse, leaves dead space" bugs than a single-level toggle. Prefer a `tabbedpanel` when a whole block of controls needs to appear or disappear as a unit — tabs are handled natively and don't carry this failure mode.
- **Do not "fix" a stuck-visible collapsed group with `minimumSize`/`maximumSize = [0, 0]`.** This can leave the group permanently collapsed even after visibility is restored. Restructure instead (flatten the nesting, or switch to tabs).
- Call `win.layout.layout(true)` and `win.layout.resize()` after every visibility change, including inside dropdown and mode-switch handlers — skipping this on any single toggle path leaves stale sizing and dead space.

## CEP extension panels

- Keep CEP interface code separate from AE host-mutation code.
- Separate large modes or workflows into focused modules instead of one large JavaScript or JSX file.
- Keep shared modules small and limited to genuinely shared behavior.
- `JSON` may be used in CEP-side JavaScript, but do not assume `JSON` exists inside ExtendScript.
- Remain compatible with the Chromium and ExtendScript versions targeted by the existing CEP manifest (`tools/autocarousel/AutoCarousel-CEP/CSXS/manifest.xml`: CSXS 9.0, host `AEFT [16.0,99.9]`).
- Do not introduce a new framework, bundler, or dependency unless the task requires it.
- Treat values crossing the CEP-to-ExtendScript bridge as untrusted input. Validate and safely encode user-provided strings before using them in `evalScript` calls.
  - **Do not parse incoming bridge payloads with `eval`.** Route object payloads
    through the restricted `acParseJsonArgs` parser in
    `tools/autocarousel/AutoCarousel-CEP/jsx/hostscript.jsx`; extend its validation deliberately
    instead of bypassing it.
- Report host errors clearly in the HTML panel instead of failing silently. A host wrapper that `alert`s and returns (rather than throwing or returning an error value) lets the panel display "Build complete!" when nothing was built.
- Friendly HTML labels may map to stable legacy Effect Control names. Do not break existing expressions merely to rename the interface.
- When a script is loaded by both a CEP panel and a standalone ScriptUI front-end (as the AutoCarousel host modules are), a change to a shared module affects both. Check both call sites.

## Architecture

### Repository layout

- Keep each tool under `tools/<tool>/` with its installable `.jsx` file or CEP
  folder, its `README.md`, and its own `tests/` directory.
- Put new standalone scripts in a new tool folder; do not add scripts or tests
  directly to the repository root.
- Keep tool-specific manuals and assets with their tool. Keep only genuinely
  repository-wide guidance and maintenance utilities at the root.
- The root `AGENTS.md` applies to every tool. Add a nested `AGENTS.md` only when
  a tool needs extra instructions; do not duplicate the root rules.

- Separate UI construction, validation, pure calculations, expression generation, and AE mutations where practical.
- Prefer small mode-specific modules over condition-heavy functions that handle unrelated workflows.
- Keep generated-expression builders testable without After Effects.
- Do not duplicate complex ownership, Bake, or Remove logic unless the modes genuinely require different behavior — in particular, a "clean up the shared Controls layer if nothing references it anymore" check belongs in one shared helper called from both Bake and Remove, not copied inline into each.

### Audit lessons

- Adding or removing an item in an AE indexed property group can invalidate
  previously held property references. Store stable indices/names before the
  structural change and reacquire properties afterwards.
- A stored Effect Control index plus display name is not immutable identity.
  Before Update or destructive cleanup, require exactly one matching generated
  control; duplicate or incompatible matches are user state and must be refused
  or preserved.
- Duplicating a generated guide can duplicate its ownership comment. Treat more
  than one controller/guide with the same immutable id as ambiguous: Update must
  refuse it, while Remove/Keep should detach every copy instead of choosing one.
- Comment metadata keys need token boundaries. A raw substring search for
  `AC_ID=` or `AC_ORIG_LABEL=` can claim or strip a user key such as
  `MY_AC_ID=`; parse and remove only complete owned tokens.
- A generated helper is no longer disposable when the user adds effects,
  comments, vector content, markers, expressions, or keys on normally static
  controls. Clear only owned expressions/metadata and detach the helper.
- Numbered generated controls establish ownership only when their sequence is
  contiguous and unambiguous. A lone `Driver 99`, a gap, or a duplicate number
  is not proof that the script owns it.
- Do not toggle a Source Text expression merely to inspect its underlying text.
  AE 26.3 did not reliably return the complete Type+ text through
  `valueAtTime(time, true)`. Generated reveal rigs should keep owned read-only
  source metadata and, when possible, inspect a known full-progress frame.
- CEP callbacks must distinguish an empty result, `EvalScript error`, malformed
  JSON, and a host `ERROR:` response. Never turn a transport or parse failure
  into a success or an empty-list state.

## Verification

There is no AE available in this environment. Before committing `.jsx` changes:

### Run the existing smoke tests

All eight pass on a clean tree. Run the ones covering what you touched, and all
eight before committing anything shared:

```
node tools/autocarousel/tests/autocarousel_smoke.js
node tools/bounds-plus/tests/bounds_plus_smoke.js
node tools/cascade/tests/cascade_smoke.js
node tools/gradient-plus/tests/gradient_plus_smoke.js
node tools/path-plus/tests/path_plus_smoke.js
node tools/proxrig/tests/proxrig_smoke.js
node tools/staggerit/tests/staggerit_smoke.js
node tools/type-plus/tests/type_plus_smoke.js
```

There is no package.json, no test runner, and no CI — nothing runs these but you.

**These tests are deliberately coupled to the source text.** They slice the
`.jsx` files by marker strings and assert on UI label text, so an innocuous
rename can break them:

- `cascade_smoke.js` slices between `var PANEL_NAME` and `// ========== LAYER PROCESSING`.
- `proxrig_smoke.js` extracts six marker-delimited regions and asserts on UI strings and legacy tags.
- `autocarousel_smoke.js` asserts the **absence** of removed code (`animateCurrentIndexTo`, "Jump to Card", "Snap to Nearest").

If you move or rename a marker, update the test in the same change — do not
delete the assertion to make it pass.

Keep durable Node smoke tests and After Effects self-test harnesses in each
tool's `tests/` directory, not in user-facing documentation. Generated reports and preserved
fixture summaries are disposable artifacts and must not be committed. Node
checks cannot grade ScriptUI rendering or the real AE expression engine, so
host-specific behavior still requires the relevant in-app harness during
development or release verification.

### Static checks

- Syntax-check: copy the file to a `.js` extension and run `node --check` on it.
- Check changed JSX files for prohibited post-ES3 syntax; `node --check` alone does not enforce ES3. Grep for `let `, `const `, `=>`, `JSON.`, backticks, and `.forEach(`. The repo is currently clean of all of these.
- For CEP panels, syntax-check changed JavaScript and manually verify narrow and short docked layouts.
- Review `git diff` and `git status` for accidental unrelated changes before committing.

### Manual test coverage to specify

- For expression-generating scripts, prefer a smoke test that extracts the expression-builder section, generates expressions for representative configs, and evaluates them against a stubbed `thisComp`/`thisLayer` environment (see the pattern used for ProxRig).
- For managed rigs, test or document manual checks for Create, Update, Bake, Remove, Undo, project reopen, renamed controllers, missing generated resources, and multiple instances.
- For expressions, cover representative 2D, 3D, parented, unparented, deleted-controller, and multidimensional-value cases as applicable.
  - Specifically test a target parented to a **rotated and/or non-uniformly scaled** null, not just an unparented or position-only-parented one — this is the case that exposes world/local space mixing bugs.
  - For Bounds+ changes, test the first Apply at a frame after the first bounds keyframe, then switch through all nine lock points at that later frame. Compare the evaluated Position and a stable source point in comp space before and after every click; neither may move visibly.
  - For Bounds+ Text changes, test a discrete Source Text change and verify the chosen glyph-bound edge in comp space, not merely the Position numbers.
  - Specifically test **Bake with nothing currently animating** — confirm it writes a single static value, not a run of redundant per-frame keyframes.
  - Specifically test **precomposing an already-rigged layer and then retiming/stretching** the resulting precomp layer in the outer comp, if the script's expressions use bare `time`.
  - Specifically test **multiple simultaneous instances** of any multi-instance tool in one composition — confirm an operation on one instance never touches another.
- Real AE behavior (ScriptUI layout, selection order, expression engine quirks) still needs a manual check in After Effects — say so in the summary when it applies.

## Established compatibility invariants

The standalone-panel `instanceId` mismatch (Bake/Remove always failed
because the display name was passed where a generated `ac_<timestamp>` id was
expected) is fixed. Entry points now resolve whatever they are given —
id or display name — through `acResolveInstance` before matching expressions.
Keep that invariant: **anything that matches owned expressions must resolve to a
real instance id first**, and ownership comparison goes through
`acIsOwnedExpression`, which compares the whole tag line so id `ac_1` cannot match
id `ac_10`. Regression coverage lives in
`tools/autocarousel/tests/autocarousel_smoke.js`.

## Open questions

Unresolved — do not treat either answer as settled, and resolve by test rather
than by argument if a task depends on it.

- **Does `comp.selectedLayers` preserve click order, or stacking order?** Prior
  work in this repo has assumed both. Test: select three layers out of stacking
  order and check what `selectedLayers[0]` returns. Until then, do not build
  "primary layer" logic that silently depends on one interpretation — make the
  chosen layer explicit in the UI (as ProxRig's **Set drivers** step does).

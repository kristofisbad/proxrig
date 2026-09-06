---
name: ae-extendscript-wsl
description: Write, build and debug After Effects scripts (ExtendScript/.jsx), CEP panels and AE expressions in TypeScript from WSL or Linux against a Windows After Effects install. Use when the user works on After Effects automation — .jsx scripts, ExtendScript, types-for-adobe, ScriptUI, CEP extensions, AE expressions, aerender, AfterFX.exe -r — or asks to scaffold, build, type-check, deploy or debug an AE script or panel.
---

# After Effects scripting from WSL

## The basic situation

AE is a **Windows process**, you are in **WSL**. Everything else follows from that:

| Task | Where |
|---|---|
| Editing, `tsc`, build, git | WSL (you are here) |
| Running the `.jsx` | Windows (AE) |
| Breakpoint ExtendScript debugging | Windows — **not possible from WSL**, the debug connection is local IPC |
| CEP panel DevTools | Windows browser |

**Never promise the user they can set a breakpoint from WSL.** The feedback loop is the log bridge (§4).

---

## 1. New project

```bash
bash scripts/init-ae-project.sh <project-dir> [--ae-types 24.6]
```

This sets up the full structure, installs, type-checks, builds, and verifies that the
output is ES3-clean. **If it does not exit 0, do not move on** — fix the error.

Without `--ae-types` it picks the newest available typedef and prints which one.

For an existing project, run `npm run check` **first** — `noLib` often spits out the real
error immediately.

---

## 2. Survey the environment — do not guess paths

Before you hard-code a build target or deploy path, **verify with `ls`**:

```bash
ls /mnt/c/Users/                                  # Windows user
ls "/mnt/c/Program Files/Adobe/" | grep "After"   # AE version and folder name
```

Deploy targets:

```
# Scripts — under Program Files, WRITING REQUIRES ADMIN RIGHTS
/mnt/c/Program Files/Adobe/Adobe After Effects <year>/Support Files/Scripts/
/mnt/c/Program Files/Adobe/Adobe After Effects <year>/Support Files/Scripts/ScriptUI Panels/

# CEP extension — user-level, no admin needed
/mnt/c/Users/<user>/AppData/Roaming/Adobe/CEP/extensions/<id>/
```

If the deploy fails with `Permission denied`, that is the reason — say so, don't work around it.

Do not edit through `\\wsl.localhost` with a Windows-side editor: 9P is slow and the file
watchers are unreliable.

---

## 3. Coding rules — stick to these

The detailed list with explanations: **`references/extendscript-gotchas.md`**. Read it when
you call an AE API or hunt a bug. The minimum to know by heart:

- **`noLib: true` is the whole point, do not turn it off.** The type system then only knows
  what the ES3 engine has. No `forEach`/`map`/`filter`/`reduce`/`indexOf`, **no `JSON`**,
  and `Error.description` instead of `.message`. These are not config bugs — they are what
  saves you from dying at runtime.
- **Collections are 1-based**: `app.project.item(1)`, `comp.layer(1)`.
- **`var`, not `const`/`let`** — in `src/` too, so it stays readable what ends up in the
  output. (`tsc` would compile it anyway, but review is simpler this way.)
- **`app.endUndoGroup()` always in a `finally`.**
- **Every entry point in an IIFE** — AE shares one ExtendScript context, globals leak.
- **`namespace`, not `import`/`export`** — with `module: "none"` there are no ES modules.
  The order of the `files` array in `tsconfig.build.json` **is the concatenation order**;
  the entry point goes last. When you create a new file, **add it to the `files` list**,
  otherwise it is silently left out of the build.

### Two things never to suggest

- **esbuild for the ExtendScript layer** — it cannot downlevel `const`/`let` to ES5
  (`Transforming const to the configured target environment ("es5") is not supported yet`),
  and an `es3` target does not even exist. It will not work.
- **`typescript@7`** — it removed `target: es5`, `module: none` and `outFile`
  (TS5108 / TS5102). The project is pinned to `typescript@^5`, do not upgrade it.

---

## 4. The debug loop

There are no breakpoints. Instead:

```bash
npm run log      # terminal 1: listener on :7777
npm run watch    # terminal 2: build on every save
```

`Log.send()` / `Log.err()` are already wired up. Direction matters: **Windows → WSL**
localhost forwarding works by default, the reverse does not. That is why AE pushes rather
than WSL polling.

The user runs, on the Windows side:

```
AfterFX.exe -r "C:\path\to\dist\<project>.jsx"
```

If the socket does not come up (firewall, mirrored networking): fall back to writing a file
on a Windows path plus `tail -f /mnt/c/...`.

When hunting a bug: `Log.err()` also gives a line number, but that line is in the
**bundle**. Look it up in `dist/*.jsx`, not in `src/`.

---

## 5. Expressions — different engine, different rules

Do not mix them up with scripting:

```ts
app.project.expressionEngine   // "extendscript" | "javascript-1.0"
```

- `"javascript-1.0"` (AE CC2019+, today's default): modern JS, has `map`, template literals.
- `"extendscript"`: legacy ES3.

**Read which one is set** before you generate an expression — otherwise you are writing for
the wrong engine. types-for-adobe does not help here; it covers the scripting API.

**Always** validate a generated expression. The scaffold's `Util.trySetExpression()` does this:

```ts
prop.expression = expr;
if (prop.expressionError !== "") { /* AE rejected it, here is the message */ }
```

That is the difference between blind code-spraying and a real, verified loop.

---

## 6. CEP panel

If a CEP panel is the goal, **suggest bolt-cep** (Hyper Brew): Vite + Rollup + TypeScript
for both layers, HMR, ZXP packaging. From scratch this would take you days. Its build side
runs fine in WSL.

What to know:

- An unsigned extension only loads with `PlayerDebugMode`:
  `HKEY_CURRENT_USER\Software\Adobe\CSXS.<version>` → `PlayerDebugMode` = `"1"` (String).
  **Verify the `<version>`**, do not guess it.
- A `.debug` file in the extension folder → Chrome DevTools at `localhost:<port>`, in a
  Windows-side browser.
- **The Vite dev server can run in WSL** and the panel reaches it on `localhost:5173`
  (Windows→WSL forwarding). So HMR panel development from WSL does work.
- Two layers, two languages: the panel JS has `JSON`, the ExtendScript side **does not**.
  Data sent through `CSInterface.evalScript()` cannot be parsed on the AE side without a
  polyfill.

---

## 7. Before you hand off

1. `npm run check` → 0 errors
2. `npm run build` → `assert-es3` passes
3. If you created a new file in `src/`: is it in the `files` list of `tsconfig.build.json`?
4. Is there a `try`/`catch`, with `endUndoGroup()` in `finally`?
5. If you generated an expression: validated via `expressionError`?

Do not say it works until `build` has run successfully. The type checker substitutes for a
real test here — make use of it.

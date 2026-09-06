# ExtendScript gotchas — detailed reference

Every claim below was verified against `types-for-adobe@7.2.5` + `typescript@5.9.3`.

---

## 1. What the ES3 engine does not have

Because of `noLib: true` the type system mirrors exactly this. If `tsc` errors on it, that
is **not** a config problem — the code really would die at runtime.

### Array

What it **has**: `push`, `pop`, `shift`, `unshift`, `concat`, `join`, `slice`, `splice`,
`sort`, `reverse`, `length`.

What it **lacks**: `forEach`, `map`, `filter`, `reduce`, `reduceRight`, `some`, `every`,
`indexOf`, `lastIndexOf`, `find`, `includes`, `flat`.

```ts
// BAD
var names = comps.map(function (c) { return c.name; });

// GOOD
var names: string[] = [];
for (var i = 0; i < comps.length; i++) names.push(comps[i].name);
```

### Object

No `Object.keys`, `Object.assign`, `Object.values`, `Object.entries`,
`Object.defineProperty`. Iterate with `for (var k in obj)`.

### JSON

**Does not exist at all.** `Cannot find name 'JSON'`.

If you need it (e.g. parsing data coming from a CEP panel):

1. Drop `json2.js` (Douglas Crockford) into `src/vendor/json2.js`.
2. Write a declaration for it in `types/json.d.ts`:

```ts
declare var JSON: {
  stringify(value: any): string
  parse(text: string): any
}
```

3. `json2.js` must be prepended to the **front** of the bundle — either via `#include`, or by
   having the build script concatenate it ahead of the `tsc` output.

### String

Has: `charAt`, `charCodeAt`, `concat`, `indexOf`, `lastIndexOf`, `match`, `replace`,
`search`, `slice`, `split`, `substring`, `substr`, `toLowerCase`, `toUpperCase`.

Lacks: `trim`, `startsWith`, `endsWith`, `includes`, `padStart`, `repeat`.

```ts
// instead of trim
function trim(s: string): string {
  return s.replace(/^\s+/, "").replace(/\s+$/, "");
}
```

---

## 2. The Error object

The typedef for `Error` has **only** `description`, `toString()`, `toSource()`.

```ts
catch (e) {
  (e as Error).message      // TS2339 — no such thing
  (e as Error).description   // ✔ this is the error message
}
```

At runtime it does also have `line`, `fileName` and `number`, they are just not declared.
The scaffold augments them in `types/ae-extra.d.ts`:

```ts
interface Error {
  line?: number
  fileName?: string
  number?: number
}
```

`line` is the line number in the **bundle** (`dist/*.jsx`), not in `src/`. When debugging,
look it up in `dist`.

---

## 3. AE API pitfalls

### Every collection is 1-based

```ts
app.project.item(1)          // NOT item(0)
comp.layer(1)
prop.keyValue(1)
comp.layers[1]               // also starts at 1
```

`numItems` and `numLayers` are counts, so `for (var i = 1; i <= n; i++)`.

### Undo group

```ts
app.beginUndoGroup("Name");
try {
  // ...
} finally {
  app.endUndoGroup();   // finally! otherwise an exception leaves the undo stack broken
}
```

If you skip this and the script dies, the user's undo will behave bizarrely, and it will not
be obvious that your script broke it.

### Narrowing with `instanceof`

`app.project.item(i)` returns a union (`CompItem | FootageItem | FolderItem`). Narrow it,
don't cast:

```ts
var it = app.project.item(i);
if (it instanceof CompItem) {
  // CompItem from here on
}
```

### Property types

Not every `Property` is settable. Check:

```ts
if (prop.canSetExpression) { /* ... */ }
if (prop.numKeys > 0) { /* has keyframes */ }
```

### File paths

ExtendScript's `File`/`Folder` expect a **URI-like** path with forward slashes:

```ts
var f = new File("C:/Users/me/x.aep");   // ✔
var f = new File("C:\\Users\\me\\x.aep"); // may work, but avoid it
f.fsName                                  // platform-specific form, for handing outward
f.fullName                                // URI form
```

For paths with accents or spaces, `File.decode`/`encode` may be needed.

---

## 4. Output and file format

- The `.jsx` should be **UTF-8**. A BOM is not required, but does no harm.
- `#target aftereffects` on the first line is optional; not needed with `AfterFX.exe -r`.
- Line endings: AE eats both LF and CRLF. Don't complicate things with `.gitattributes`
  unless someone also edits with a Windows-side editor.
- A ScriptUI panel (dockable) only works if the file lives in the `ScriptUI Panels` folder
  and the script branches on `this instanceof Panel`.

---

## 5. The build chain — why it is the way it is

### Why `typescript@^5` and not 7

TS 7 removed:

```
TS5108: Option 'target=ES5' has been removed.
TS5108: Option 'module=System' has been removed.
TS5102: Option 'outFile' has been removed.
```

So it cannot emit. It is fine for type-checking, but the project is simpler with a single
version.

### Why not esbuild

```
Transforming const to the configured target environment ("es5") is not supported yet
```

And `--target=es3` is not even a valid value. esbuild is faster in theory, unusable for this
purpose in practice. Babel would be an alternative, but `tsc` is needed for type-checking
anyway, so that's one tool fewer.

### Why `module: "none"` + `outFile` + `namespace`

ExtendScript has no module system. No `require`, no `import`. One file, global scope.
`module: "none"` + `outFile` simply **concatenates** the files listed in `files`, in the
given order.

Therefore:

- **The `files` order is the concatenation order.** The entry point (`src/main.ts`) goes last.
- **When you create a new file you must add it to the `files` list**, otherwise it is
  silently omitted. This is the most common cause of "why isn't my change taking effect".
- `namespace X { export function y() {} }` → `var X; (function(X){...})(X || (X = {}))`,
  which is valid ES3. `import`/`export` on the other hand would not compile.

`tsconfig.json` (type-checking) and `tsconfig.build.json` (emit) are kept **separate**,
because the former works from `include` (sees everything, including new files) and the latter
from `files` (controlled order). If `check` passes but `build` produces incomplete output,
you probably forgot to add a file to `files`.

### `assert-es3`

After `tsc`, `npm run build` runs `tools/assert-es3.js`, which fails if `const`/`let`/arrow/
template literal/spread/`class` made it into the output. It strips comments first, so the
word "let" in prose does not fool it. This is the safety net for the case where someone
changes the target or mixes in a vendor file.

---

## 6. Networking, WSL ↔ Windows

| Direction | Works? |
|---|---|
| Windows → WSL `localhost` | ✔ by default (Windows sets up automatic port forwarding) |
| WSL → Windows `localhost` | ✘ needs the host IP, **or** Windows 11 + `networkingMode=mirrored` in `.wslconfig` |

That is why AE pushes into WSL and not the other way around. If someone does want the
WSL→Windows direction:

```bash
# host IP (when not in mirrored mode)
ip route show default | awk '{print $3}'
# or
grep nameserver /etc/resolv.conf | awk '{print $2}'
```

But this is fragile (the IP can change between reboots), so do not build on it.

---

## 7. Platform status

AE has **no complete UXP scripting API** — ExtendScript is the only way. There are mentions
(not from an Adobe source, so **unconfirmed**) that ExtendScript support ends in September
2026. For larger tooling it is worth checking directly with Adobe before you sink months
into it.

If the task is batch video production (many outputs from one template), ask whether **AE is
even the right tool** — ffmpeg or Remotion automate far better, because they start from code
in the first place. But if the input is creative animation or existing `.aep` projects, there
is no alternative.

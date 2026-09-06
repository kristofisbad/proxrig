#!/usr/bin/env bash
# Scaffold a type-safe After Effects ExtendScript project.
#
#   ./init-ae-project.sh <project-dir> [--ae-types <version>] [--force]
#
# Self-verifying: installs deps, type-checks, builds, and asserts the emitted
# .jsx contains no const/let/arrow/template literals. Exits non-zero on failure.

set -euo pipefail

PROJECT_DIR=""
AE_TYPES=""
FORCE=0

die()  { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }
info() { printf '\033[36m==>\033[0m %s\n' "$*"; }
ok()   { printf '\033[32m  ok\033[0m %s\n' "$*"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --ae-types) AE_TYPES="${2:-}"; shift 2 ;;
    --force)    FORCE=1; shift ;;
    -h|--help)  sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*)         die "unknown flag: $1" ;;
    *)          [ -z "$PROJECT_DIR" ] || die "unexpected argument: $1"
                PROJECT_DIR="$1"; shift ;;
  esac
done

[ -n "$PROJECT_DIR" ] || die "usage: $0 <project-dir> [--ae-types <version>] [--force]"
command -v node >/dev/null || die "node not found"
command -v npm  >/dev/null || die "npm not found"

if [ -e "$PROJECT_DIR" ] && [ "$FORCE" -eq 0 ]; then
  [ -z "$(ls -A "$PROJECT_DIR" 2>/dev/null)" ] || die "$PROJECT_DIR is not empty (use --force)"
fi

mkdir -p "$PROJECT_DIR"
cd "$PROJECT_DIR"
PROJECT_NAME="$(basename "$PWD")"

# ---------------------------------------------------------------- dependencies
info "installing dependencies (typescript@5 — TS 7 cannot emit ES5)"
[ -f package.json ] || npm init -y >/dev/null
npm install --silent --save-dev types-for-adobe 'typescript@^5' >/dev/null
ok "types-for-adobe $(node -p "require('./node_modules/types-for-adobe/package.json').version")"
ok "typescript $(npx tsc -v | awk '{print $2}')"

# ------------------------------------------------------- resolve types version
TYPES_DIR="node_modules/types-for-adobe/AfterEffects"
[ -d "$TYPES_DIR" ] || die "types-for-adobe layout unexpected: $TYPES_DIR missing"

AVAILABLE="$(ls "$TYPES_DIR" | sort -t. -k1,1n -k2,2n)"
if [ -z "$AE_TYPES" ]; then
  AE_TYPES="$(printf '%s\n' "$AVAILABLE" | tail -1)"
  info "no --ae-types given, using newest available: $AE_TYPES"
  echo "    (AE 2025 = 25.x and AE 2026 = 26.x have no typedefs; newer APIs stay untyped)"
elif [ ! -d "$TYPES_DIR/$AE_TYPES" ]; then
  die "no typedefs for '$AE_TYPES'. available: $(printf '%s ' $AVAILABLE)"
fi
ok "typedefs: AfterEffects/$AE_TYPES"

# ------------------------------------------------------------------- structure
mkdir -p src/lib types tools dist

cat > types/ae-extra.d.ts <<'EOF'
// Runtime fields ExtendScript actually has but types-for-adobe does not declare.
interface Error {
  line?: number
  fileName?: string
  number?: number
}
EOF

cat > src/lib/log.ts <<'EOF'
/**
 * Pushes log lines to a listener in WSL. Direction matters: Windows -> WSL
 * localhost forwarding works out of the box, WSL -> Windows does not.
 * Start the listener with: npm run log
 */
namespace Log {
  var PORT = "7777";

  export function send(msg: string): void {
    try {
      var s = new Socket();
      if (s.open("localhost:" + PORT, "UTF-8")) {
        var body = String(msg);
        s.write(
          "POST / HTTP/1.0\r\nHost: localhost\r\n" +
            "Content-Length: " + body.length + "\r\n\r\n" + body
        );
        s.close();
      }
    } catch (e) {
      // never let logging break the script
    }
  }

  /** Log a caught error with line number. */
  export function err(prefix: string, e: Error): void {
    send(prefix + ": " + e.description + " @ line " + e.line);
  }
}
EOF

cat > src/lib/util.ts <<'EOF'
namespace Util {
  /** AE collections are 1-based. */
  export function comps(): CompItem[] {
    var out: CompItem[] = [];
    for (var i = 1; i <= app.project.numItems; i++) {
      var it = app.project.item(i);
      if (it instanceof CompItem) out.push(it);
    }
    return out;
  }

  /** No Array.prototype.map in ExtendScript — do it by hand. */
  export function names(items: CompItem[]): string[] {
    var out: string[] = [];
    for (var i = 0; i < items.length; i++) out.push(items[i].name);
    return out;
  }

  /**
   * Applies an expression and reports whether AE rejected it.
   * Always validate generated expressions through this.
   */
  export function trySetExpression(prop: Property, expr: string): string {
    prop.expression = expr;
    if (prop.expressionError !== "") {
      var e = prop.expressionError;
      prop.expressionEnabled = false;
      Log.send("EXPR FAIL: " + e);
      return e;
    }
    return "";
  }
}
EOF

cat > src/main.ts <<EOF
/// <reference types="types-for-adobe/AfterEffects/$AE_TYPES"/>

// Wrapped in an IIFE: AE shares one ExtendScript context, globals leak
// between scripts.
(function () {
  app.beginUndoGroup("$PROJECT_NAME");
  try {
    var comps = Util.comps();
    Log.send("comps=" + comps.length);
    alert("Comps: " + Util.names(comps).join(", "));
  } catch (e) {
    Log.err("FAILED", e as Error);
    alert("Error: " + (e as Error).description);
  } finally {
    // finally, or a thrown error leaves the undo stack broken
    app.endUndoGroup();
  }
})();
EOF

# ------------------------------------------------------------------ tsconfigs
# noLib:true is the whole point — the type system then only knows what the ES3
# engine actually has. No forEach/map/filter/reduce/indexOf, no JSON,
# Error.description instead of .message.
cat > tsconfig.json <<'EOF'
{
  "compilerOptions": {
    "noLib": true,
    "strict": true,
    "typeRoots": [],
    "noEmit": true
  },
  "include": ["src/**/*.ts", "types/**/*.d.ts"]
}
EOF

# "files" order == concatenation order; entry point must be last.
cat > tsconfig.build.json <<EOF
{
  "compilerOptions": {
    "target": "es5",
    "module": "none",
    "outFile": "dist/$PROJECT_NAME.jsx",
    "noLib": true,
    "strict": true,
    "typeRoots": []
  },
  "files": [
    "types/ae-extra.d.ts",
    "src/lib/log.ts",
    "src/lib/util.ts",
    "src/main.ts"
  ]
}
EOF

# ------------------------------------------------------------------ log server
cat > tools/logserver.js <<'EOF'
const PORT = process.env.AE_LOG_PORT || 7777;
require("http")
  .createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      console.log(new Date().toISOString().slice(11, 19), b);
      res.writeHead(200, { "Access-Control-Allow-Origin": "*" });
      res.end("ok");
    });
  })
  .listen(PORT, () => console.log("AE log listening on http://localhost:" + PORT));
EOF

# ---------------------------------------------------------------- ES3 assertion
cat > tools/assert-es3.js <<'EOF'
// Fails if the emitted .jsx contains syntax the AE ES3 engine cannot parse.
// Comments are stripped first, so prose like "never let this happen" is fine.
const fs = require("fs");
const file = process.argv[2];
if (!file) {
  console.error("usage: node tools/assert-es3.js <file.jsx>");
  process.exit(1);
}
const src = fs.readFileSync(file, "utf8");
const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const checks = [
  [/\b(?:const|let)\s+[A-Za-z_$]/, "const/let declaration"],
  [/=>/, "arrow function"],
  [/`/, "template literal"],
  [/\.\.\./, "spread/rest"],
  [/\bclass\s+[A-Za-z_$]/, "class declaration"],
];

const found = [];
for (const [re, label] of checks) {
  const lines = code.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) found.push(`  ${file}:${i + 1}  ${label}  ${lines[i].trim()}`);
  }
}

if (found.length) {
  console.error("assert-es3: FAIL — ES5+ syntax leaked in:\n" + found.join("\n"));
  process.exit(1);
}
console.log("assert-es3: ok — " + file + " is ES3-clean");
EOF

# -------------------------------------------------------------------- package
node - "$PROJECT_NAME" <<'EOF'
const fs = require("fs");
const name = process.argv[2];
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
pkg.name = name.toLowerCase().replace(/[^a-z0-9._-]/g, "-");
pkg.private = true;
pkg.scripts = {
  check: "tsc -p tsconfig.json",
  build: "tsc -p tsconfig.build.json && node tools/assert-es3.js dist/" + name + ".jsx",
  watch: "tsc -p tsconfig.build.json --watch",
  log: "node tools/logserver.js",
  deploy:
    'npm run build && { [ -n "$AE_SCRIPTS" ] || { echo "set AE_SCRIPTS to your AE Scripts dir" >&2; exit 1; }; } && cp dist/' +
    name + '.jsx "$AE_SCRIPTS"/ && echo "deployed to $AE_SCRIPTS"',
};
delete pkg.main;
fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
EOF

cat > .gitignore <<'EOF'
node_modules/
dist/
EOF

cat > README.md <<EOF
# $PROJECT_NAME

After Effects ExtendScript project. Typedefs: \`AfterEffects/$AE_TYPES\`.

    npm run check    # type-check (noLib: ES3-only surface)
    npm run build    # emit dist/$PROJECT_NAME.jsx + assert ES3-clean
    npm run watch    # rebuild on change
    npm run log      # start the WSL log listener on :7777
    npm run deploy   # build + copy to \$AE_SCRIPTS

Run in AE: File > Scripts > Run Script File, or from Windows:

    AfterFX.exe -r "C:\\path\\to\\$PROJECT_NAME.jsx"

Do not add esbuild for this layer — it cannot downlevel const/let to ES5.
Do not upgrade to typescript@7 — it removed target:es5, module:none and outFile.
EOF

# ------------------------------------------------------------------- self-test
info "type-checking"
npm run --silent check
ok "no type errors"

info "building"
npm run --silent build

echo
printf '\033[32mDone.\033[0m  %s\n\n' "$PWD"
echo "  npm run log      # terminal 1: log listener"
echo "  npm run watch    # terminal 2: rebuild on save"
echo "  export AE_SCRIPTS=/mnt/c/Users/<user>/...   # then: npm run deploy"

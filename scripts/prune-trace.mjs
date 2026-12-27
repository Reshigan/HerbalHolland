// Trims Next's file traces (.next/**/*.nft.json) after `next build`, before OpenNext copies what they list into the
// Worker. Turbopack's loader for the WASM query compiler (the workerd Prisma client imports it as a module) resolves
// its chunk path dynamically, so every trace sweeps in the whole of node_modules: the Prisma CLI with Postgres-in-WASM,
// wrangler and workerd, the Node-only SQLite client for the scripts and tests, the test and build tools. Their WASM and
// native files would put the Worker over Cloudflare's 64 MiB, and none of them run there. (next.config's
// outputFileTracingExcludes covers the routes but not instrumentation.js, which carries the same sweep.)
//   node scripts/prune-trace.mjs      (open-next.config.ts runs it as part of the build)
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import DROP from "./trace-drop.json" with { type: "json" }; // what the Worker never runs; next.config.ts excludes the same list from the routes' traces

const ROOT = process.cwd();
const dropped = new Set(DROP);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".nft.json")) out.push(p);
  }
  return out;
}

// Top-level package of a traced path, when it is in the project's own node_modules: `up` is the trace file's way there
// ("../../node_modules/"). By text, not path.resolve: the traces hold millions of entries.
const packageOf = (f, up) => {
  if (!f.startsWith(up)) return null;
  const a = f.indexOf("/", up.length);
  if (a < 0) return f.slice(up.length);
  return f[up.length] === "@" ? f.slice(up.length, f.indexOf("/", a + 1) < 0 ? f.length : f.indexOf("/", a + 1)) : f.slice(up.length, a);
};

let removed = 0, kept = 0;
for (const file of walk(join(ROOT, ".next"))) {
  const trace = JSON.parse(readFileSync(file, "utf8"));
  const before = trace.files.length;
  const up = "../".repeat(relative(ROOT, dirname(file)).split(sep).length) + "node_modules/";
  trace.files = trace.files.filter((f) => {
    const pkg = packageOf(f, up);
    return !(pkg && (dropped.has(pkg) || dropped.has(pkg.split("/")[0])));
  });
  removed += before - trace.files.length;
  kept += trace.files.length;
  if (trace.files.length !== before) writeFileSync(file, JSON.stringify(trace));
}
console.log(`prune-trace: ${removed} entries dropped, ${kept} kept`);

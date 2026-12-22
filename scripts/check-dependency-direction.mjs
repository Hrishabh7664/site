import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packages = ["apps/server/src", "apps/web/src", "apps/games/slither/src"];
const failures = [];

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else if (/\.(?:ts|tsx|js|jsx|mjs)$/.test(entry.name)) files.push(full);
  }
  return files;
}

function layer(packageRoot, file) {
  const rel = path.relative(packageRoot, file).replaceAll("\\", "/");
  if (packageRoot.endsWith("server/src")) {
    if (rel.startsWith("db/") || rel.startsWith("registry/")) return 0;
    if (rel.startsWith("services/")) return 1;
    if (rel === "index.ts") return 2;
  } else if (packageRoot.endsWith("web/src")) {
    if (rel.startsWith("services/") || rel.startsWith("lib/") || rel.startsWith("theme/")) return 0;
    if (rel.startsWith("pages/") || rel.startsWith("components/")) return 1;
    if (rel === "main.tsx" || rel === "App.tsx") return 2;
  } else {
    if (rel.startsWith("game/")) return 0;
    if (rel.startsWith("net/")) return 1;
    if (rel === "main.tsx" || rel === "App.tsx" || rel === "GameCanvas.tsx") return 2;
  }
  return null;
}

for (const packagePath of packages) {
  const packageRoot = path.join(root, packagePath);
  for (const file of await walk(packageRoot)) {
    const source = await readFile(file, "utf8");
    const imports = source.matchAll(/(?:from\s*|import\s*(?:\(\s*)?)["']([^"']+)["']/g);
    for (const [, specifier] of imports) {
      if (!specifier.startsWith(".")) continue;
      const targetBase = path.resolve(path.dirname(file), specifier).replace(/\.(?:js|jsx|ts|tsx|mjs)$/, "");
      const fromLayer = layer(packageRoot, file);
      const targetLayer = layer(packageRoot, targetBase);
      if (fromLayer !== null && targetLayer !== null && targetLayer > fromLayer) {
        failures.push(`${path.relative(root, file)} imports higher layer ${path.relative(root, targetBase)} (${fromLayer} -> ${targetLayer})`);
      }
    }
  }
}

if (failures.length) {
  console.error("Dependency direction violations:\n" + failures.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Dependency direction check passed for the existing package layers.");
}

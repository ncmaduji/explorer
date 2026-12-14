// Paths search_files and read_file share. README files and application source stay visible.
// Directory names are matched at any level, so these cover a Python, Rust, Go,
// Java, .NET, Ruby, or Elixir tree the same way they cover a web app.
const EXCLUDED_DIRECTORIES = new Set([
  // Version control metadata.
  ".git",
  ".svn",
  ".hg",

  // Installed dependencies.
  "node_modules",
  "vendor",
  "deps",
  ".bundle",
  "venv",
  ".venv",
  "site-packages",

  // Build and package output.
  "build",
  "dist",
  "target",
  "out",
  "obj",
  "_build",
  ".build",
  "DerivedData",
  "dist-newstyle",
  ".stack-work",
  "CMakeFiles",

  // Tool caches and local state.
  ".next",
  ".wrangler",
  ".terraform",
  ".gradle",
  ".tox",
  ".cache",
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
  "__pycache__",
  ".eggs",
  ".ipynb_checkpoints",
  "coverage",
  "htmlcov",
]);

export type Evidence = "historical";

// True for dependency trees, build output, local tool state, generated
// declarations, database files, and environment or secret files.
export function isExcludedPath(relativePath: string): boolean {
  const parts = normalize(relativePath)
    .split("/")
    .filter((part) => part !== "" && part !== ".");

  if (parts.some((part) => EXCLUDED_DIRECTORIES.has(part) || part.endsWith(".egg-info"))) {
    return true;
  }

  const base = parts[parts.length - 1]?.toLowerCase() ?? "";
  if (base === "") return false;
  if (base === ".ds_store") return true;
  if (base === "worker-configuration.d.ts" || base.endsWith(".generated.d.ts")) return true;
  if (
    base.endsWith(".sqlite") ||
    base.endsWith(".sqlite-shm") ||
    base.endsWith(".sqlite-wal")
  ) {
    return true;
  }
  if (base.endsWith(".tsbuildinfo")) return true;

  return isEnvironmentOrSecretFile(base);
}

// History notes and versioned docs stay readable. Callers mark them as past evidence.
export function evidenceForPath(relativePath: string): Evidence | undefined {
  const parts = normalize(relativePath).split("/");
  if (!parts.includes("docs")) return undefined;

  const base = parts[parts.length - 1]?.toLowerCase() ?? "";
  if (base.endsWith("history.md")) return "historical";
  if (/^v\d+(\.\d+)*-.+\.md$/.test(base)) return "historical";
  return undefined;
}

function isEnvironmentOrSecretFile(base: string): boolean {
  if (base === ".env.example" || base === ".dev.vars.example") return false;
  if (base === ".env" || base.startsWith(".env.")) return true;
  if (base === ".dev.vars" || base.startsWith(".dev.vars.")) return true;
  if (base.endsWith(".pem") || base.endsWith(".key")) return true;
  return false;
}

function normalize(relativePath: string): string {
  return relativePath.split("\\").join("/");
}

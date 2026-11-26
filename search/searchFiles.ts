import { readdir } from "node:fs/promises";
import path from "node:path";
import { readLines } from "../readLines.ts";
import { rootPath } from "../rootPath.ts";

const MAX_MATCHES = 10;
const SKIP_DIRECTORIES = new Set([".git", "node_modules", "build", "dist", ".next"]);

export interface Match {
  path: string;
  lineNumber: number;
  text: string;
}

export async function searchFile(
  path: string,
  keyword: string,
): Promise<Match[]> {
  const relativePath = resolveInsideRoot(path);
  const lines = await readLines(rootPath + relativePath);
  const matches: Match[] = [];

  for (let index = 0; index < lines.length; index++) {
    const text = lines[index];
    if (!text.includes(keyword)) continue;

    matches.push({
      path: relativePath,
      lineNumber: index + 1,
      text,
    });
  }

  return matches;
}

// Search every file under the lookup root for keyword.
// Stops once 10 matches have been collected.
export async function searchFiles(keyword: string): Promise<Match[]> {
  const matches: Match[] = [];
  await walk(path.resolve(rootPath), matches, keyword);
  return matches;
}

// Visit every file under dir. matches is shared across the walk so the
// 10-match limit applies to the whole search, not to each folder.
async function walk(dir: string, matches: Match[], keyword: string): Promise<void> {
  if (matches.length >= MAX_MATCHES) return;

  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    // Skip folders we cannot read instead of failing the whole search.
    return;
  }

  for (const entry of entries) {
    if (matches.length >= MAX_MATCHES) return;
    // Do not follow links. A link can point outside the lookup root or loop.
    if (entry.isSymbolicLink()) continue;

    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      // Skip source control, dependencies, and build output.
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      await walk(fullPath, matches, keyword);
      continue;
    }

    if (!entry.isFile()) continue;

    // searchFile expects a path relative to rootPath and records that path.
    const relativePath = path.relative(path.resolve(rootPath), fullPath);
    const fileMatches = await searchFile(relativePath, keyword);
    for (const match of fileMatches) {
      if (matches.length >= MAX_MATCHES) return;
      matches.push(match);
    }
  }
}

// Turn a supplied path into a path relative to rootPath.
// Absolute paths and ".." segments are resolved first, then rejected if they
// leave the lookup directory.
function resolveInsideRoot(filePath: string): string {
  const resolvedRoot = path.resolve(rootPath);
  const resolvedPath = path.resolve(resolvedRoot, filePath);
  // Require a trailing separator so "/lookup-other" does not count as inside "/lookup".
  const rootPrefix = resolvedRoot.endsWith(path.sep)
    ? resolvedRoot
    : resolvedRoot + path.sep;

  if (!resolvedPath.startsWith(rootPrefix)) {
    throw new Error(`Path is outside the root: ${filePath}`);
  }

  return path.relative(resolvedRoot, resolvedPath);
}

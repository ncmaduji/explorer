import { readdir } from "node:fs/promises";
import path from "node:path";
import { isExcludedPath } from "./exclusion.ts";
import { getRootPath } from "./rootPath.ts";
import { clearSourceSnapshot, noteRepositoryRoot } from "./sourceSnapshot.ts";

const DIRECTORY_CAP = 100;
const FILE_CAP = 100;
const ENTRY_POINT_CAP = 40;

export type RepositoryIndex = {
  files: string[];
  directories: Set<string>;
  buildMs: number;
};

export type DirectoryChild = {
  path: string;
  files: number;
  subdirectories: number;
};

export type DirectoryListing = {
  path: string;
  totalFiles: number;
  directories: DirectoryChild[];
  files: string[];
  entryPoints: string[];
  truncated: boolean;
  repositoryFiles: number;
};

let indexedRoot: string | undefined;
let pendingIndex: Promise<RepositoryIndex> | undefined;

export function clearRepositoryMap(): void {
  indexedRoot = undefined;
  pendingIndex = undefined;
  clearSourceSnapshot();
}

export async function loadRepositoryIndex(): Promise<RepositoryIndex> {
  const root = path.resolve(getRootPath());
  noteRepositoryRoot(root);
  if (pendingIndex && indexedRoot === root) return pendingIndex;
  indexedRoot = root;
  const started = performance.now();
  pendingIndex = walkIndex(root).then((index) => {
    index.buildMs = Math.round(performance.now() - started);
    return index;
  });
  return pendingIndex;
}

export async function listDirectory(directory: string | null): Promise<DirectoryListing> {
  const index = await loadRepositoryIndex();
  const relative = directoryPath(directory, index);
  const prefix = relative === "" ? "" : `${relative}/`;
  const childDirectories = new Map<string, { files: number; subdirectories: Set<string> }>();
  const files: string[] = [];
  let totalFiles = 0;

  for (const file of index.files) {
    if (prefix !== "" && !file.startsWith(prefix)) continue;
    totalFiles += 1;
    const rest = prefix === "" ? file : file.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash === -1) {
      files.push(file);
      continue;
    }
    const child = `${prefix}${rest.slice(0, slash)}`;
    const bucket = childDirectories.get(child) ?? { files: 0, subdirectories: new Set<string>() };
    bucket.files += 1;
    const nested = rest.slice(slash + 1);
    const nestedSlash = nested.indexOf("/");
    if (nestedSlash !== -1) bucket.subdirectories.add(nested.slice(0, nestedSlash));
    childDirectories.set(child, bucket);
  }

  const directories = [...childDirectories.entries()]
    .map(([child, bucket]) => ({
      path: child,
      files: bucket.files,
      subdirectories: bucket.subdirectories.size,
    }))
    .sort((left, right) => right.files - left.files || left.path.localeCompare(right.path));
  files.sort((left, right) => left.localeCompare(right));

  const truncated = directories.length > DIRECTORY_CAP || files.length > FILE_CAP;
  return {
    path: relative === "" ? "." : relative,
    totalFiles,
    directories: directories.slice(0, DIRECTORY_CAP),
    files: files.slice(0, FILE_CAP),
    entryPoints: relative === "" ? entryPoints(index.files) : [],
    truncated,
    repositoryFiles: index.files.length,
  };
}

export function relativePathInsideRoot(filePath: string): string {
  const resolvedRoot = path.resolve(getRootPath());
  const resolvedPath = path.resolve(resolvedRoot, filePath);
  const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;
  if (resolvedPath !== resolvedRoot && !resolvedPath.startsWith(rootPrefix)) {
    throw new Error(`Path is outside the root: ${filePath}`);
  }
  return path.relative(resolvedRoot, resolvedPath).split(path.sep).join("/");
}

function directoryPath(directory: string | null, index: RepositoryIndex): string {
  if (directory === null || directory.trim() === "" || directory.trim() === ".") return "";
  const relative = relativePathInsideRoot(directory);
  if (relative === "") return "";
  if (isExcludedPath(relative)) throw new Error(`Path is excluded: ${relative}`);
  if (index.directories.has(relative)) return relative;
  if (index.files.includes(relative)) throw new Error(`Not a directory: ${relative}`);
  throw new Error(`Directory not found: ${relative}`);
}

function entryPoints(files: string[]): string[] {
  return files
    .filter((file) => file.split("/").length <= 4 && isEntryPoint(file))
    .slice(0, ENTRY_POINT_CAP);
}

function isEntryPoint(file: string): boolean {
  const base = file.split("/").pop()?.toLowerCase() ?? "";
  if (
    base === "package.json" ||
    base === "readme.md" ||
    base === "wrangler.toml" ||
    base === "cargo.toml" ||
    base === "go.mod" ||
    base === "pyproject.toml" ||
    base === "composer.json" ||
    base === "pom.xml" ||
    base === "gemfile" ||
    base === "mix.exs"
  ) {
    return true;
  }
  return /^(index|main|app|server)\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs)$/.test(base);
}

async function walkIndex(root: string): Promise<RepositoryIndex> {
  const files: string[] = [];
  const directories = new Set<string>([""]);
  await visit(root, root, files, directories);
  files.sort((left, right) => left.localeCompare(right));
  return { files, directories, buildMs: 0 };
}

async function visit(
  root: string,
  dir: string,
  files: string[],
  directories: Set<string>,
): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(root, fullPath).split(path.sep).join("/");
    if (isExcludedPath(relativePath)) continue;
    if (entry.isDirectory()) {
      directories.add(relativePath);
      await visit(root, fullPath, files, directories);
      continue;
    }
    if (entry.isFile()) files.push(relativePath);
  }
}

import { getRootPath } from "./rootPath.ts";
import { readLines } from "./readLines.ts";

// Retained source text for one repository snapshot. Search and read share it.
// The cap stops a large tree from being copied into memory without bound.
export const DEFAULT_SOURCE_CACHE_BYTES = 32 * 1024 * 1024;

export type SourceAccess = "hit" | "miss" | "direct";

type Entry = {
  lines: string[];
  bytes: number;
};

let boundRoot: string | undefined;
let entries = new Map<string, Entry>();
let inflight = new Map<string, Promise<string[]>>();
let cachedBytes = 0;
let byteCap = DEFAULT_SOURCE_CACHE_BYTES;
let enabled = true;
let filesystemOpens = 0;
let cacheHits = 0;
let cacheMisses = 0;
let retainedSkips = 0;
let invalidations = 0;

export function sourceSnapshotStats(): {
  filesystemOpens: number;
  cacheHits: number;
  cacheMisses: number;
  retainedSkips: number;
  invalidations: number;
  cachedFiles: number;
  cachedBytes: number;
  byteCap: number;
  enabled: boolean;
} {
  return {
    filesystemOpens,
    cacheHits,
    cacheMisses,
    retainedSkips,
    invalidations,
    cachedFiles: entries.size,
    cachedBytes,
    byteCap,
    enabled,
  };
}

export function sourceSnapshotGeneration(): number {
  return invalidations;
}

export function sourceCacheEnabled(): boolean {
  return enabled;
}

export function setSourceCacheEnabled(value: boolean): void {
  enabled = value;
}

export function setSourceCacheByteCap(bytes: number): void {
  if (!Number.isInteger(bytes) || bytes < 0) {
    throw new Error("Source cache byte cap must be a non-negative integer");
  }
  byteCap = bytes;
}

export function clearSourceSnapshot(): void {
  boundRoot = undefined;
  entries = new Map();
  inflight = new Map();
  cachedBytes = 0;
  invalidations += 1;
}

// Drop retained text when the selected repository changes.
export function noteRepositoryRoot(root: string): void {
  if (boundRoot === root) return;
  if (boundRoot !== undefined) clearSourceSnapshot();
  boundRoot = root;
}

// Read lines for a repository-relative path. A hit does not open the file.
// A miss opens it once. Callers that arrive during that open share the read.
// direct mode always opens and does not retain the text.
export async function readIndexedLines(
  relativePath: string,
): Promise<{ lines: string[]; access: SourceAccess }> {
  const fullPath = getRootPath() + relativePath;
  if (!enabled) {
    filesystemOpens += 1;
    return { lines: await readLines(fullPath), access: "direct" };
  }

  const cached = entries.get(relativePath);
  if (cached) {
    cacheHits += 1;
    return { lines: cached.lines, access: "hit" };
  }

  const pending = inflight.get(relativePath);
  if (pending) {
    cacheHits += 1;
    return { lines: await pending, access: "hit" };
  }

  cacheMisses += 1;
  const promise = loadAndRetain(fullPath, relativePath);
  inflight.set(relativePath, promise);
  try {
    return { lines: await promise, access: "miss" };
  } finally {
    inflight.delete(relativePath);
  }
}

async function loadAndRetain(fullPath: string, relativePath: string): Promise<string[]> {
  filesystemOpens += 1;
  const lines = await readLines(fullPath);
  const bytes = lines.reduce((sum, line) => sum + Buffer.byteLength(line) + 1, 0);
  if (cachedBytes + bytes <= byteCap) {
    entries.set(relativePath, { lines, bytes });
    cachedBytes += bytes;
  } else {
    retainedSkips += 1;
  }
  return lines;
}

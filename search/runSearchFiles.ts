import { legacyDiscovery } from "../discoveryTools.ts";
import { loadRepositoryIndex, relativePathInsideRoot } from "../repositoryMap.ts";
import { sourceSnapshotStats } from "../sourceSnapshot.ts";
import { searchFilesCounted, searchRepository, type Match, type SearchPage } from "./searchFiles.ts";

export type SearchToolSuccess = {
  body: string;
  paths: string[];
  scoped: boolean;
  truncated: boolean;
  capped: boolean;
  filesExamined: number;
  durationMs: number;
  repositoryFiles: number;
  mapBuildMs: number;
  sourceOpens: number;
  sourceCacheHits: number;
  sourceCacheMisses: number;
  resultReused: boolean;
  cachedSourceFiles: number;
  cachedSourceBytes: number;
  snapshotInvalidations: number;
};

export async function runSearchFiles(argumentsJson: string): Promise<SearchToolSuccess> {
  const args: unknown = JSON.parse(argumentsJson);
  const keyword = readStringArg(args, "keyword");
  if (legacyDiscovery()) {
    const started = performance.now();
    const counted = await searchFilesCounted(keyword);
    const index = await loadRepositoryIndex();
    return {
      body: JSON.stringify(counted.matches),
      paths: counted.matches.map((match) => match.path),
      scoped: false,
      truncated: false,
      capped: false,
      filesExamined: new Set(counted.matches.map((match) => match.path)).size,
      durationMs: Math.round(performance.now() - started),
      repositoryFiles: index.files.length,
      mapBuildMs: index.buildMs,
      sourceOpens: counted.sourceOpens,
      sourceCacheHits: counted.sourceCacheHits,
      sourceCacheMisses: counted.sourceCacheMisses,
      resultReused: false,
      cachedSourceFiles: sourceSnapshotStats().cachedFiles,
      cachedSourceBytes: sourceSnapshotStats().cachedBytes,
      snapshotInvalidations: sourceSnapshotStats().invalidations,
    };
  }

  const directory = readDirectory(args);
  const offset = readOffset(args);
  const page = await searchRepository(keyword, { directory, offset });
  return {
    body: JSON.stringify(modelPage(page)),
    paths: page.matches.map((match) => match.path),
    scoped: directory !== null,
    truncated: page.truncated,
    capped: page.capped,
    filesExamined: page.filesExamined,
    durationMs: page.durationMs,
    repositoryFiles: page.repositoryFiles,
    mapBuildMs: page.mapBuildMs,
    sourceOpens: page.sourceOpens,
    sourceCacheHits: page.sourceCacheHits,
    sourceCacheMisses: page.sourceCacheMisses,
    resultReused: page.resultReused,
    cachedSourceFiles: page.cachedSourceFiles,
    cachedSourceBytes: page.cachedSourceBytes,
    snapshotInvalidations: page.snapshotInvalidations,
  };
}

export function logSearchError(error: unknown): void {
  const message = error instanceof Error ? error.message : "search_files failed";
  console.error(message);
}

function modelPage(
  page: SearchPage,
): Omit<
  SearchPage,
  | "repositoryFiles"
  | "mapBuildMs"
  | "sourceOpens"
  | "sourceCacheHits"
  | "sourceCacheMisses"
  | "resultReused"
  | "cachedSourceFiles"
  | "cachedSourceBytes"
  | "snapshotInvalidations"
> {
  const {
    repositoryFiles: _repositoryFiles,
    mapBuildMs: _mapBuildMs,
    sourceOpens: _sourceOpens,
    sourceCacheHits: _sourceCacheHits,
    sourceCacheMisses: _sourceCacheMisses,
    resultReused: _resultReused,
    cachedSourceFiles: _cachedSourceFiles,
    cachedSourceBytes: _cachedSourceBytes,
    snapshotInvalidations: _snapshotInvalidations,
    ...visible
  } = page;
  return visible;
}

function readStringArg(args: unknown, name: string): string {
  if (typeof args !== "object" || args === null || !(name in args)) {
    throw new Error(`search_files requires a ${name}`);
  }
  const value = (args as Record<string, unknown>)[name];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`search_files requires a ${name}`);
  }
  return value;
}

function readDirectory(args: unknown): string | null {
  if (typeof args !== "object" || args === null || !("directory" in args)) return null;
  const value = (args as Record<string, unknown>).directory;
  if (value === null) return null;
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("search_files directory must be a path or null");
  }
  const relative = relativePathInsideRoot(value);
  if (relative === "") return null;
  return relative;
}

function readOffset(args: unknown): number {
  if (typeof args !== "object" || args === null || !("offset" in args)) return 0;
  const value = (args as Record<string, unknown>).offset;
  if (value === null) return 0;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error("search_files offset must be a non-negative integer or null");
  }
  return value;
}

export type { Match };

import type { InvestigationTrace } from "./investigationTrace.ts";

export function observeSearchRequest(trace: InvestigationTrace, argumentsJson: string): void {
  const keyword = searchKeyword(argumentsJson);
  if (keyword !== undefined) trace.noteSearch(keyword);
}

export function observeSearchMatches(trace: InvestigationTrace, paths: string[]): void {
  trace.noteSearchMatches(paths);
}

export function observeSearchStats(
  trace: InvestigationTrace,
  stats: {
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
  },
): void {
  trace.noteSearchStats(stats);
}

export function observeRead(
  trace: InvestigationTrace,
  argumentsJson: string,
  path: string,
  lines: { lineNumber: number }[],
): void {
  const requested = readBounds(argumentsJson);
  const startLine = lines[0]?.lineNumber ?? requested?.startLine;
  const endLine = lines.length > 0 ? lines[lines.length - 1].lineNumber : requested?.endLine;
  if (startLine === undefined || endLine === undefined) return;
  trace.noteRead(
    path,
    startLine,
    endLine,
    lines.map((line) => line.lineNumber),
  );
}

function searchKeyword(argumentsJson: string): string | undefined {
  const args = parseObject(argumentsJson);
  if (!args || typeof args.keyword !== "string") return undefined;
  return args.keyword;
}

function readBounds(argumentsJson: string): { startLine?: number; endLine?: number } | undefined {
  const args = parseObject(argumentsJson);
  if (!args) return undefined;
  return {
    startLine: integerOrUndefined(args.startLine),
    endLine: integerOrUndefined(args.endLine),
  };
}

function parseObject(argumentsJson: string): Record<string, unknown> | undefined {
  try {
    const args: unknown = JSON.parse(argumentsJson);
    if (typeof args !== "object" || args === null || Array.isArray(args)) return undefined;
    return args as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function integerOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

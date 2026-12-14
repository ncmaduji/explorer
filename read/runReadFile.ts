import path from "node:path";
import { evidenceForPath, type Evidence } from "../exclusion.ts";
import { getRootPath } from "../rootPath.ts";
import { readFileAccess, type ReadResult } from "./readFile.ts";
import type { SourceAccess } from "../sourceSnapshot.ts";

// Parse the tool arguments, keep the path inside rootPath, then read the lines.
export type ReadFileRun = {
  path: string;
  lines: ReadResult[];
  sourceAccess: SourceAccess;
  evidence?: Evidence;
};

export async function runReadFile(argumentsJson: string): Promise<ReadFileRun> {
  // arguments is a JSON string, not an object.
  const args: unknown = JSON.parse(argumentsJson);
  const filePath = readStringArg(args, "path");
  const startLine = readNumberArg(args, "startLine");
  const endLine = readOptionalNumberArg(args, "endLine") ?? Number.MAX_SAFE_INTEGER;
  const relativePath = relativePathInsideRoot(filePath);
  const evidence = evidenceForPath(relativePath);
  const read = await readFileAccess(relativePath, startLine, endLine);
  return {
    path: relativePath,
    lines: read.lines,
    sourceAccess: read.sourceAccess,
    ...(evidence === undefined ? {} : { evidence }),
  };
}

export function logReadError(error: unknown): void {
  const message = error instanceof Error ? error.message : "read_file failed";
  console.error(message);
}

function readStringArg(args: unknown, name: string): string {
  if (typeof args !== "object" || args === null || !(name in args)) {
    throw new Error(`read_file requires a ${name}`);
  }

  const value = (args as Record<string, unknown>)[name];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`read_file requires a ${name}`);
  }

  return value;
}

function readNumberArg(args: unknown, name: string): number {
  const value = readOptionalNumberArg(args, name);
  if (value === undefined) {
    throw new Error(`read_file requires a ${name}`);
  }

  return value;
}

function readOptionalNumberArg(args: unknown, name: string): number | undefined {
  if (typeof args !== "object" || args === null || !(name in args)) return undefined;

  const value = (args as Record<string, unknown>)[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`read_file requires an integer ${name}`);
  }

  return value;
}

// readFile joins rootPath itself, so return a relative path that stays inside it.
function relativePathInsideRoot(filePath: string): string {
  const resolvedRoot = path.resolve(getRootPath());
  const resolvedPath = path.resolve(resolvedRoot, filePath);
  const rootPrefix = resolvedRoot.endsWith(path.sep)
    ? resolvedRoot
    : resolvedRoot + path.sep;

  if (!resolvedPath.startsWith(rootPrefix)) {
    throw new Error(`Path is outside the root: ${filePath}`);
  }

  return path.relative(resolvedRoot, resolvedPath);
}

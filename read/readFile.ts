import { isExcludedPath } from "../exclusion.ts";
import { readIndexedLines, type SourceAccess } from "../sourceSnapshot.ts";

export type ReadResult = {
  lineNumber: number;
  text: string;
};

export type ReadAccess = {
  lines: ReadResult[];
  sourceAccess: SourceAccess;
};

export async function readFile(
  path: string,
  startLine: number,
  endLine: number,
): Promise<ReadResult[]> {
  return (await readFileAccess(path, startLine, endLine)).lines;
}

export async function readFileAccess(
  path: string,
  startLine: number,
  endLine: number,
): Promise<ReadAccess> {
  if (
    !Number.isInteger(startLine) ||
    !Number.isInteger(endLine) ||
    startLine < 1 ||
    endLine < startLine
  ) {
    throw new Error(`Invalid line range: ${startLine}-${endLine}`);
  }

  if (isExcludedPath(path)) {
    throw new Error(`Path is excluded: ${path}`);
  }

  const loaded = await readIndexedLines(path);
  const lines: ReadResult[] = [];

  for (let index = 0; index < loaded.lines.length; index++) {
    const lineNumber = index + 1;
    if (lineNumber < startLine || lineNumber > endLine) continue;

    lines.push({
      lineNumber,
      text: loaded.lines[index],
    });
  }

  return { lines, sourceAccess: loaded.access };
}

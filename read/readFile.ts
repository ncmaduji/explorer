import { isExcludedPath } from "../exclusion.ts";
import { readLines } from "../readLines.ts";
import { rootPath } from "../rootPath.ts";

export type ReadResult = {
  lineNumber: number;
  text: string;
};

export async function readFile(
  path: string,
  startLine: number,
  endLine: number,
): Promise<ReadResult[]> {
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

  const lines = await readLines(rootPath + path);
  const results: ReadResult[] = [];

  for (let index = 0; index < lines.length; index++) {
    const lineNumber = index + 1;
    if (lineNumber < startLine || lineNumber > endLine) continue;

    results.push({
      lineNumber,
      text: lines[index],
    });
  }

  return results;
}

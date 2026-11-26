import { readFile } from "node:fs/promises";

export async function readLines(filePath: string): Promise<string[]> {
  try {
    const contents = await readFile(filePath, "utf8");
    return contents.split(/\r?\n/);
  } catch (error) {
    throw toReadError(error, filePath);
  }
}

function toReadError(error: unknown, filePath: string): Error {
  if (isErrno(error)) {
    if (error.code === "ENOENT") {
      return new Error(`File not found: ${filePath}`);
    }
    if (error.code === "EISDIR") {
      return new Error(`Path is a directory: ${filePath}`);
    }
    if (error.code === "EACCES" || error.code === "EPERM") {
      return new Error(`Permission denied: ${filePath}`);
    }
  }

  if (error instanceof Error) return error;
  return new Error(`Unable to read file: ${filePath}`);
}

function isErrno(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

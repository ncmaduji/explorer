import { searchFiles, type Match } from "./searchFiles.ts";

// Parse the tool arguments, then search the project for the keyword.
export async function runSearchFiles(argumentsJson: string): Promise<Match[]> {
  // arguments is a JSON string, not an object.
  const args: unknown = JSON.parse(argumentsJson);
  const keyword = readStringArg(args, "keyword");
  return searchFiles(keyword);
}

export function logSearchError(error: unknown): void {
  const message = error instanceof Error ? error.message : "search_files failed";
  console.error(message);
}

// Read one required string field from the parsed tool arguments.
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

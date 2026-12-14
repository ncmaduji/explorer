import { listDirectory } from "./repositoryMap.ts";

export async function runListDirectory(argumentsJson: string): Promise<ReturnType<typeof listDirectory>> {
  const args: unknown = JSON.parse(argumentsJson);
  if (typeof args !== "object" || args === null || !("path" in args)) {
    throw new Error("list_directory requires a path");
  }
  const value = (args as Record<string, unknown>).path;
  if (value === null) return listDirectory(null);
  if (typeof value !== "string") throw new Error("list_directory path must be a string or null");
  return listDirectory(value);
}

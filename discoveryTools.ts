import type OpenAI from "openai";
import { listDirectoryTool } from "./listDirectoryTool.ts";
import { readFileTool } from "./read/readFileTools.ts";
import { legacySearchFilesTool, searchFilesTool } from "./search/searchFilesTool.ts";

export const discoveryGuidance =
  " When the relevant directory is not obvious, call list_directory with path null, then list a directory that fits the question. list_directory reports names and file counts and is not source evidence. search_files can take that directory, or null to search the whole repository. A search page has 10 matches. truncated means more matches were found; pass nextOffset as offset, or search a narrower directory. capped means the search stopped after 200 matches, so narrow the directory instead of paging further. A path match means the filename contains the keyword and is not a source line. Cite only lines read_file returned.";

export function legacyDiscovery(): boolean {
  return process.env.EXPLORER_LEGACY_DISCOVERY === "1";
}

export function repositoryDiscoveryTools(): OpenAI.Responses.Tool[] {
  if (legacyDiscovery()) return [legacySearchFilesTool, readFileTool];
  return [listDirectoryTool, searchFilesTool, readFileTool];
}

export function withDiscoveryGuidance(instructions: string): string {
  if (legacyDiscovery()) return instructions;
  return instructions + discoveryGuidance;
}

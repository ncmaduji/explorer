import OpenAI from "openai";

export const searchFilesTool: OpenAI.Responses.Tool = {
  type: "function",
  name: "search_files",
  description:
    "Search repository files for a keyword. Pass directory to search one folder, or null to search the whole repository. Returns 10 matches. Filename matches come before content matches, then path and line order. truncated means more matches were found; pass nextOffset as offset to continue. capped means the search stopped at 200 matches, so choose a narrower directory instead of paging further. A path match is a filename hit, not a source line.",
  parameters: {
    type: "object",
    properties: {
      keyword: {
        type: "string",
        description: "Text to find in file paths or lines.",
      },
      directory: {
        type: ["string", "null"],
        description: "Repository-relative directory to search. Null searches the whole repository.",
      },
      offset: {
        type: ["integer", "null"],
        description: "Match offset from a previous nextOffset. Null starts at the first match.",
      },
    },
    required: ["keyword", "directory", "offset"],
    additionalProperties: false,
  },
  strict: true,
};

export const legacySearchFilesTool: OpenAI.Responses.Tool = {
  type: "function",
  name: "search_files",
  description:
    "Search the project for a keyword when the filename is unknown. Returns up to 10 matches with relative paths and line numbers.",
  parameters: {
    type: "object",
    properties: {
      keyword: {
        type: "string",
        description: "Text to find in the project files.",
      },
    },
    required: ["keyword"],
    additionalProperties: false,
  },
  strict: true,
};

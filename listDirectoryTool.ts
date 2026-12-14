import OpenAI from "openai";

export const listDirectoryTool: OpenAI.Responses.Tool = {
  type: "function",
  name: "list_directory",
  description:
    "List one repository directory. path null lists the repository root, including entry-point files. The result is names and file counts, not source code. Use it to choose a directory before search_files. Directories are ordered by file count, then path.",
  parameters: {
    type: "object",
    properties: {
      path: {
        type: ["string", "null"],
        description: "Repository-relative directory. Null lists the root.",
      },
    },
    required: ["path"],
    additionalProperties: false,
  },
  strict: true,
};

import OpenAI from "openai";

// Tool the model may request. The API does not run it; runReadFile does, after checks.
export const readFileTool: OpenAI.Responses.Tool = {
  type: "function",
  name: "read_file",
  description:
    "Read the lines around a search_files match. Start at that match's lineNumber, not at line 1.",
  parameters: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "The path from the search_files match.",
      },
      startLine: {
        type: "number",
        description:
          "The lineNumber from the search_files match. Do not pass 1 unless the match is on line 1. For surrounding code, start a few lines before that lineNumber.",
      },
      endLine: {
        type: ["number", "null"],
        description:
          "A few lines after the match. Pass null only when the read must continue through the end of the file.",
      },
    },
    required: ["path", "startLine", "endLine"],
    additionalProperties: false,
  },
  strict: true,
};
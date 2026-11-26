import OpenAI from "openai";

// Tool the model may request. The API does not run it; runSearchFiles does, after checks.
export const searchFilesTool: OpenAI.Responses.Tool = {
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

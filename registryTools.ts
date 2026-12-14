import OpenAI from "openai";

// Tool the model may request. The API does not run it; runRecordFeature does.
export const recordFeatureTool: OpenAI.Responses.Tool = {
  type: "function",
  name: "record_feature",
  description:
    "Register one user-facing capability: a specific action a person can take, not a broad category and not an internal implementation detail. A visible secondary behavior, such as a confirmation dialog, pagination, or a timestamp, is registered on its own. Recording the same name again keeps the existing feature.",
  parameters: {
    type: "object",
    properties: {
      name: {
        type: "string",
        description: "Name of this one user-facing capability.",
      },
      capability: {
        type: "string",
        description: "What this single capability allows a user to do.",
      },
    },
    required: ["name", "capability"],
    additionalProperties: false,
  },
  strict: true,
};

// Tool the model may request. The API does not run it; runVerifyFeature does.
export const verifyFeatureTool: OpenAI.Responses.Tool = {
  type: "function",
  name: "verify_feature",
  description:
    "Request verification after read_file has returned the implementation lines for a recorded feature. Every citation must have been returned. A rejection leaves the feature unchanged and explains the failure so you can retry.",
  parameters: {
    type: "object",
    properties: {
      name: {
        type: "string",
        description: "Name previously passed to record_feature.",
      },
      citations: {
        type: "array",
        description: "Source lines that show this user-facing capability.",
        items: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "Repository-relative path, or a unique shortened path.",
            },
            startLine: {
              type: "number",
              description: "First cited line, starting at 1.",
            },
            endLine: {
              type: "number",
              description: "Last cited line, inclusive.",
            },
          },
          required: ["path", "startLine", "endLine"],
          additionalProperties: false,
        },
      },
    },
    required: ["name", "citations"],
    additionalProperties: false,
  },
  strict: true,
};

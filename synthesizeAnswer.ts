import OpenAI from "openai";
import type { FeatureRegistry } from "./registry.ts";
import {
  renderStructuredAnswer,
  validateStructuredAnswer,
  type AnswerValidation,
  type StructuredAnswer,
} from "./structuredAnswer.ts";

const model = "gpt-6.1-terra";

export const synthesisInstructions =
  "You write the final answer from a completed feature registry. You have no repository tools. Do not investigate the repository or add capabilities. The user message contains the original question and the registry. Each feature has a name, status, capability, and stored citations. Put every feature whose status is verified into verified, using that feature's exact name, once. Explain what that feature allows a user to do, based on its capability text. Copy at least one citation exactly from that feature's stored citations, including path, startLine, and endLine. You may omit some of its stored citations. Do not invent a citation or reuse one stored on a different feature. Leave candidates out, or place them in candidates with their exact name and only their stored citations. Do not put a candidate in verified or a verified feature in candidates.";

const citationSchema = {
  type: "object",
  properties: {
    path: { type: "string" },
    startLine: { type: "integer" },
    endLine: { type: "integer" },
  },
  required: ["path", "startLine", "endLine"],
  additionalProperties: false,
};

const capabilitySchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    explanation: { type: "string" },
    citations: { type: "array", items: citationSchema },
  },
  required: ["name", "explanation", "citations"],
  additionalProperties: false,
};

const structuredAnswerSchema = {
  type: "object",
  properties: {
    verified: { type: "array", items: capabilitySchema },
    candidates: { type: "array", items: capabilitySchema },
  },
  required: ["verified", "candidates"],
  additionalProperties: false,
};

export type SynthesisResult = {
  answer: StructuredAnswer;
  validation: AnswerValidation;
  rendered?: string;
};

// One structured-output call. The model receives the question and registry, not investigation tools.
export async function synthesizeAnswer(
  question: string,
  registry: FeatureRegistry,
  client: OpenAI = new OpenAI(),
): Promise<SynthesisResult> {
  const response = await client.responses.parse({
    model,
    instructions: synthesisInstructions,
    input: [
      {
        role: "user",
        content: `Question:\n${question}\n\nRegistry:\n${JSON.stringify(registry.features, null, 2)}`,
      },
    ],
    text: {
      format: {
        type: "json_schema",
        name: "structured_answer",
        strict: true,
        schema: structuredAnswerSchema,
      },
    },
  });

  if (response.output_parsed == null) {
    throw new Error("Synthesis returned no structured answer");
  }

  const answer = response.output_parsed as StructuredAnswer;
  const validation = validateStructuredAnswer(answer, registry);
  if (!validation.ok) {
    console.error("Synthesis validation failed:");
    console.error(JSON.stringify(validation.errors, null, 2));
    return { answer, validation };
  }

  return { answer, validation, rendered: renderStructuredAnswer(answer) };
}

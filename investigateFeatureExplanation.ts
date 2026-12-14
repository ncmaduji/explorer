import OpenAI from "openai";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";
import {
  validateFeatureExplanation,
  type ExplanationIssue,
  type FeatureExplanation,
  type ValidationResult,
} from "./featureExplanation.ts";
import { logReadError, runReadFile } from "./read/runReadFile.ts";
import { readFileTool } from "./read/readFileTools.ts";
import type { ReadLine } from "./read/validateCitation.ts";
import { logSearchError, runSearchFiles } from "./search/runSearchFiles.ts";
import { searchFilesTool } from "./search/searchFilesTool.ts";

const model = "gpt-6.1-terra";

// One initial explanation plus two corrections. Each correction stays in the same conversation.
const maxValidationAttempts = 3;

export const explanationInstructions =
  "You explain one feature question. You do not inventory the application or answer a broader question than the one asked. Use search_files and read_file to trace the answer through application code. Documentation may show where to look and is not evidence for a claim. Match the form of the question. Instructions follow the sequence a user would take. A comparison states the difference the question asks for. A question about internal behavior follows the implementation as far as that question asks, and no farther. Return the claims in the order the explanation needs. Each claim states one behavior that can be judged on its own. When a sentence would state two behaviors, split it. Mark a claim verified only when the lines you cite show that behavior. Cite only lines that read_file returned in this conversation, using the repository path and an inclusive line range. A verified claim needs at least one citation and a null limitation. An unverified claim states the behavior you could not establish, describes the missing evidence in limitation, and uses an empty citation list. Do not state unverified behavior as fact. When the application rejects the explanation, the next message names the claim and the error. Read any lines those errors say were not returned, correct the named claim, and submit the whole explanation again.";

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

const claimSchema = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["verified", "unverified"] },
    text: { type: "string" },
    citations: { type: "array", items: citationSchema },
    limitation: { type: ["string", "null"] },
  },
  required: ["status", "text", "citations", "limitation"],
  additionalProperties: false,
};

const explanationSchema = {
  type: "object",
  properties: {
    claims: { type: "array", items: claimSchema },
  },
  required: ["claims"],
  additionalProperties: false,
};

type InvestigationRun = {
  question: string;
  toolCalls: number;
  searches: number;
  reads: number;
  attempts: number;
};

export type CompletedExplanationInvestigation = InvestigationRun & {
  status: "completed";
  explanation: FeatureExplanation;
};

export type FailedExplanationInvestigation = InvestigationRun & {
  status: "failed";
  errors: ExplanationIssue[];
};

export type ExplanationInvestigationRun =
  | CompletedExplanationInvestigation
  | FailedExplanationInvestigation;

// Investigates one feature question. Validation errors are sent back into this conversation.
export async function investigateFeatureExplanation(
  question: string,
  client: OpenAI = new OpenAI(),
): Promise<ExplanationInvestigationRun> {
  const linesRead: ReadLine[] = [];
  let toolCalls = 0;
  let searches = 0;
  let reads = 0;
  let input: OpenAI.Responses.ResponseInput = [{ role: "user", content: question }];
  let last: { validation: ValidationResult } | undefined;

  for (let attempt = 1; attempt <= maxValidationAttempts; attempt++) {
    const response = await respondUntilExplanation(client, input, linesRead, (name) => {
      toolCalls += 1;
      if (name === "search_files") searches += 1;
      if (name === "read_file") reads += 1;
    });

    if (response.output_parsed == null) {
      throw new Error("Feature explanation returned no structured explanation");
    }

    const explanation = asExplanation(response.output_parsed, question);
    const validation = await validateFeatureExplanation(explanation, linesRead);
    last = { validation };
    if (validation.ok) {
      return {
        status: "completed",
        question,
        explanation,
        toolCalls,
        searches,
        reads,
        attempts: attempt,
      };
    }

    input.push(...toResponseInputItems(response.output));
    input.push({ role: "user", content: formatFeedback(validation) });
  }

  if (!last) throw new Error("Feature explanation returned no structured explanation");
  return {
    status: "failed",
    question,
    errors: last.validation.errors,
    toolCalls,
    searches,
    reads,
    attempts: maxValidationAttempts,
  };
}

async function respondUntilExplanation(
  client: OpenAI,
  input: OpenAI.Responses.ResponseInput,
  linesRead: ReadLine[],
  countTool: (name: string) => void,
): Promise<OpenAI.Responses.ParsedResponse<{ claims: unknown[] }>> {
  let response = await requestExplanation(client, input);

  while (response.output.some((item) => item.type === "function_call")) {
    input.push(...toResponseInputItems(response.output));

    for (const item of response.output) {
      if (item.type !== "function_call") continue;
      countTool(item.name);
      console.log(item.name, item.arguments);
      input.push({
        type: "function_call_output",
        call_id: item.call_id,
        output: await runTool(item.name, item.arguments, linesRead),
      });
    }

    response = await requestExplanation(client, input);
  }

  return response;
}

function requestExplanation(
  client: OpenAI,
  input: OpenAI.Responses.ResponseInput,
): Promise<OpenAI.Responses.ParsedResponse<{ claims: unknown[] }>> {
  return client.responses.parse({
    model,
    instructions: explanationInstructions,
    tools: [searchFilesTool, readFileTool],
    input,
    text: {
      format: {
        type: "json_schema",
        name: "feature_explanation",
        strict: true,
        schema: explanationSchema,
      },
    },
  });
}

async function runTool(name: string, argumentsJson: string, linesRead: ReadLine[]): Promise<string> {
  try {
    if (name === "search_files") {
      return JSON.stringify(await runSearchFiles(argumentsJson));
    }
    if (name === "read_file") {
      const read = await runReadFile(argumentsJson);
      for (const line of read.lines) {
        linesRead.push({ path: read.path, lineNumber: line.lineNumber });
      }
      return JSON.stringify(
        read.evidence === undefined ? read.lines : { evidence: read.evidence, lines: read.lines },
      );
    }
    return `Unknown tool: ${name}`;
  } catch (error) {
    if (name === "read_file") logReadError(error);
    else logSearchError(error);
    return error instanceof Error ? error.message : `${name} failed`;
  }
}

function asExplanation(parsed: unknown, question: string): FeatureExplanation {
  const record = asRecord(parsed);
  const claims = Array.isArray(record?.claims) ? record.claims.map(normalizeClaim) : record?.claims;
  return { question, claims } as FeatureExplanation;
}

function normalizeClaim(claim: unknown): unknown {
  const record = asRecord(claim);
  if (!record) return claim;
  const normalized = { ...record };
  if (normalized.limitation === null) delete normalized.limitation;
  if (
    normalized.status === "unverified" &&
    Array.isArray(normalized.citations) &&
    normalized.citations.length === 0
  ) {
    delete normalized.citations;
  }
  return normalized;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function formatFeedback(validation: ValidationResult): string {
  const errors = validation.errors.map((error) => `- ${error.rule}: ${error.message}`).join("\n");
  return `The explanation was rejected.\n${errors}\nRevise the explanation. Read any lines the errors say were not returned. A claim that still lacks evidence should be unverified, with a limitation and no citations. Submit the whole explanation again.`;
}

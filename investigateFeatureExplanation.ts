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
import { createTrace } from "./metrics/investigationTrace.ts";
import type { InvestigationMetrics } from "./metrics/investigationTrace.ts";
import { repositoryDiscoveryTools, withDiscoveryGuidance } from "./discoveryTools.ts";
import { observeRead, observeSearchMatches, observeSearchRequest, observeSearchStats } from "./metrics/observeRepository.ts";
import { loadRepositoryIndex } from "./repositoryMap.ts";
import { runListDirectory } from "./runListDirectory.ts";
import { logSearchError, runSearchFiles } from "./search/runSearchFiles.ts";
import { BudgetStop, callModel, type InvestigationLease, QuestionBudget } from "./budget.ts";

const model = "gpt-6.1-terra";

// One initial explanation plus two corrections. Each correction stays in the same conversation.
const maxValidationAttempts = 3;

export const explanationInstructions = withDiscoveryGuidance(
  "You explain one feature question. You do not inventory the application or answer a broader question than the one asked. Use search_files and read_file to trace the answer through application code. Documentation may show where to look and is not evidence for a claim. Match the form of the question. Instructions follow the sequence a user would take. A comparison states the difference the question asks for. A question about internal behavior follows the implementation as far as that question asks, and no farther. Return the claims in the order the explanation needs. Each claim states one behavior that can be judged on its own. When a sentence would state two behaviors, split it. Mark a claim verified only when the lines you cite show that behavior. Cite only lines that read_file returned in this conversation, using the repository path and an inclusive line range. A verified claim needs at least one citation and a null limitation. An unverified claim states the behavior you could not establish, describes the missing evidence in limitation, and uses an empty citation list. Do not state unverified behavior as fact. When the application rejects the explanation, the next message names the claim and the error. Read any lines those errors say were not returned, correct the named claim, and submit the whole explanation again.",
);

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
  metrics: InvestigationMetrics;
};

export type CompletedExplanationInvestigation = InvestigationRun & {
  status: "completed";
  explanation: FeatureExplanation;
};

export type FailedExplanationInvestigation = InvestigationRun & {
  status: "failed";
  errors: ExplanationIssue[];
};

export type BudgetExhaustedExplanationInvestigation = InvestigationRun & {
  status: "budget_exhausted";
  stop: BudgetStop;
};

export type ExplanationInvestigationRun =
  | CompletedExplanationInvestigation
  | FailedExplanationInvestigation
  | BudgetExhaustedExplanationInvestigation;

// Investigates one feature question. Validation errors are sent back into this conversation.
export async function investigateFeatureExplanation(
  question: string,
  client: OpenAI = new OpenAI(),
  lease: InvestigationLease = new QuestionBudget().lease("feature_explanation"),
): Promise<ExplanationInvestigationRun> {
  const trace = createTrace("feature_explanation", question);
  lease.bind(trace);
  const linesRead: ReadLine[] = [];
  let toolCalls = 0;
  let searches = 0;
  let reads = 0;
  let attempts = 0;
  let input: OpenAI.Responses.ResponseInput = [{ role: "user", content: question }];
  let last: { explanation: FeatureExplanation; validation: ValidationResult } | undefined;

  try {
    for (let attempt = 1; attempt <= maxValidationAttempts; attempt++) {
      attempts = attempt;
      trace.setAttempts(attempt);
      const response = await respondUntilExplanation(client, input, linesRead, trace, lease, (name) => {
        toolCalls += 1;
        if (name === "search_files") searches += 1;
        if (name === "read_file") reads += 1;
      });

      if (response.output_parsed == null) {
        throw new Error("Feature explanation returned no structured explanation");
      }

      const explanation = asExplanation(response.output_parsed, question);
      const validation = await validateFeatureExplanation(explanation, linesRead);
      last = { explanation, validation };
      if (validation.ok) {
        trace.setOutcomeDetail(`${explanation.claims.length} claims`);
        return {
          status: "completed",
          question,
          explanation,
          toolCalls,
          searches,
          reads,
          attempts,
          metrics: trace.finish("completed"),
        };
      }

      input.push(...toResponseInputItems(response.output));
      input.push({ role: "user", content: formatFeedback(validation) });
    }

    if (!last) throw new Error("Feature explanation returned no structured explanation");
    trace.setOutcomeDetail(last.validation.errors.map((error) => error.rule).join(", "));
    return {
      status: "failed",
      question,
      errors: last.validation.errors,
      toolCalls,
      searches,
      reads,
      attempts,
      metrics: trace.finish("failed"),
    };
  } catch (error) {
    if (error instanceof BudgetStop) {
      trace.noteBudgetStop(error);
      trace.setOutcomeDetail(`${error.scope} ${error.limit}`);
      return {
        status: "budget_exhausted",
        question,
        stop: error,
        toolCalls,
        searches,
        reads,
        attempts,
        metrics: trace.finish("budget_exhausted"),
      };
    }
    const message = error instanceof Error ? error.message : "Feature explanation failed unexpectedly.";
    trace.setOutcomeDetail(message);
    return {
      status: "failed",
      question,
      errors: [{ rule: "unexpected", message }],
      toolCalls,
      searches,
      reads,
      attempts,
      metrics: trace.finish("failed"),
    };
  }
}

async function respondUntilExplanation(
  client: OpenAI,
  input: OpenAI.Responses.ResponseInput,
  linesRead: ReadLine[],
  trace: ReturnType<typeof createTrace>,
  lease: InvestigationLease,
  countTool: (name: string) => void,
): Promise<OpenAI.Responses.ParsedResponse<{ claims: unknown[] }>> {
  let response = await requestExplanation(client, input, lease, trace);

  while (response.output.some((item) => item.type === "function_call")) {
    input.push(...toResponseInputItems(response.output));

    for (const item of response.output) {
      if (item.type !== "function_call") continue;
      lease.beforeTool();
      countTool(item.name);
      trace.addTool(item.name);
      console.log(item.name, item.arguments);
      const output = await runTool(item.name, item.arguments, linesRead, trace);
      trace.noteToolOutput(item.name, output);
      input.push({
        type: "function_call_output",
        call_id: item.call_id,
        output,
      });
    }

    response = await requestExplanation(client, input, lease, trace);
  }

  return response;
}

function requestExplanation(
  client: OpenAI,
  input: OpenAI.Responses.ResponseInput,
  lease: InvestigationLease,
  trace: ReturnType<typeof createTrace>,
): Promise<OpenAI.Responses.ParsedResponse<{ claims: unknown[] }>> {
  return callModel(lease, trace, (signal) =>
    client.responses.parse(
      {
        model,
        instructions: explanationInstructions,
        tools: repositoryDiscoveryTools(),
        input,
        text: {
          format: {
            type: "json_schema",
            name: "feature_explanation",
            strict: true,
            schema: explanationSchema,
          },
        },
      },
      { signal },
    ),
  );
}

async function runTool(
  name: string,
  argumentsJson: string,
  linesRead: ReadLine[],
  trace: ReturnType<typeof createTrace>,
): Promise<string> {
  try {
    if (name === "list_directory") {
      const listed = await runListDirectory(argumentsJson);
      const index = await loadRepositoryIndex();
      trace.noteDirectoryList();
      trace.noteRepositoryMap(index.files.length, index.buildMs);
      return JSON.stringify(listed);
    }
    if (name === "search_files") {
      observeSearchRequest(trace, argumentsJson);
      const result = await runSearchFiles(argumentsJson);
      observeSearchMatches(trace, result.paths);
      observeSearchStats(trace, result);
      return result.body;
    }
    if (name === "read_file") {
      const read = await runReadFile(argumentsJson);
      for (const line of read.lines) {
        linesRead.push({ path: read.path, lineNumber: line.lineNumber });
      }
      observeRead(trace, argumentsJson, read.path, read.lines);
      trace.noteSourceRead(read.sourceAccess);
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

import OpenAI from "openai";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";
import {
  validateCapabilityInvestigation,
  type CapabilityInvestigation,
  type CapabilityIssue,
  type ValidationResult,
} from "./capabilityInvestigation.ts";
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

// One initial finding plus two corrections. Each correction stays in the same conversation.
const maxValidationAttempts = 3;

export const capabilityInstructions = withDiscoveryGuidance(
  "You investigate one capability question. You do not inventory the application or answer a broader capability than the one asked. Use search_files and read_file to trace that capability through application code, and keep every constraint stated in the question. Documentation may show where to look and is not evidence for a verdict. Choose supported when the code you read shows the user can do this. Choose unsupported when the code you read shows the user cannot do this. Unsupported requires that evidence; a search that found nothing is not unsupported. Choose inconclusive when the code you read is not enough to decide, and describe the missing evidence in limitation. The explanation gives the supporting detail in one or two sentences. Do not restate the verdict, and do not open with Yes, No, or a claim that you could not determine the answer. Cite only lines that read_file returned in this conversation, using the repository path and an inclusive line range. A supported or unsupported finding needs at least one citation. An inconclusive finding may cite nothing. When the application rejects the finding, the next message lists the errors. Read any lines those errors say were not returned, then submit a corrected finding.",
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

const findingSchema = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["supported", "unsupported", "inconclusive"] },
    explanation: { type: "string" },
    citations: { type: "array", items: citationSchema },
    limitation: { type: ["string", "null"] },
  },
  required: ["verdict", "explanation", "citations", "limitation"],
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

export type CompletedCapabilityInvestigation = InvestigationRun & {
  status: "completed";
  finding: CapabilityInvestigation;
};

export type FailedCapabilityInvestigation = InvestigationRun & {
  status: "failed";
  errors: CapabilityIssue[];
};

export type BudgetExhaustedCapabilityInvestigation = InvestigationRun & {
  status: "budget_exhausted";
  stop: BudgetStop;
};

export type CapabilityInvestigationRun =
  | CompletedCapabilityInvestigation
  | FailedCapabilityInvestigation
  | BudgetExhaustedCapabilityInvestigation;

// Investigates one capability question. Validation errors are sent back into this conversation.
export async function investigateCapability(
  question: string,
  client: OpenAI = new OpenAI(),
  lease: InvestigationLease = new QuestionBudget().lease("capability_check"),
): Promise<CapabilityInvestigationRun> {
  const trace = createTrace("capability_check", question);
  lease.bind(trace);
  const linesRead: ReadLine[] = [];
  let toolCalls = 0;
  let searches = 0;
  let reads = 0;
  let attempts = 0;
  let input: OpenAI.Responses.ResponseInput = [{ role: "user", content: question }];
  let last: { finding: CapabilityInvestigation; validation: ValidationResult } | undefined;

  try {
    for (let attempt = 1; attempt <= maxValidationAttempts; attempt++) {
      attempts = attempt;
      trace.setAttempts(attempt);
      const response = await respondUntilFinding(client, input, linesRead, trace, lease, (name) => {
        toolCalls += 1;
        if (name === "search_files") searches += 1;
        if (name === "read_file") reads += 1;
      });

      if (response.output_parsed == null) {
        throw new Error("Capability investigation returned no structured finding");
      }

      const finding = asFinding(response.output_parsed);
      const validation = await validateCapabilityInvestigation(finding, linesRead);
      last = { finding, validation };
      if (validation.ok) {
        trace.setOutcomeDetail(finding.verdict);
        return {
          status: "completed",
          question,
          finding,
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

    if (!last) throw new Error("Capability investigation returned no structured finding");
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
    const message = error instanceof Error ? error.message : "Capability investigation failed unexpectedly.";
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

async function respondUntilFinding(
  client: OpenAI,
  input: OpenAI.Responses.ResponseInput,
  linesRead: ReadLine[],
  trace: ReturnType<typeof createTrace>,
  lease: InvestigationLease,
  countTool: (name: string) => void,
): Promise<OpenAI.Responses.ParsedResponse<CapabilityInvestigation>> {
  let response = await requestFinding(client, input, lease, trace);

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

    response = await requestFinding(client, input, lease, trace);
  }

  return response;
}

function requestFinding(
  client: OpenAI,
  input: OpenAI.Responses.ResponseInput,
  lease: InvestigationLease,
  trace: ReturnType<typeof createTrace>,
): Promise<OpenAI.Responses.ParsedResponse<CapabilityInvestigation>> {
  return callModel(lease, trace, (signal) =>
    client.responses.parse(
      {
        model,
        instructions: capabilityInstructions,
        tools: repositoryDiscoveryTools(),
        input,
        text: {
          format: {
            type: "json_schema",
            name: "capability_investigation",
            strict: true,
            schema: findingSchema,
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

function asFinding(parsed: unknown): CapabilityInvestigation {
  const finding = parsed as CapabilityInvestigation & { limitation?: string | null };
  if (finding.limitation === null) {
    const { limitation: _limitation, ...rest } = finding;
    return rest as CapabilityInvestigation;
  }
  return finding;
}

function formatFeedback(validation: ValidationResult): string {
  const errors = validation.errors.map((error) => `- ${error.rule}: ${error.message}`).join("\n");
  return `The finding was rejected.\n${errors}\nRevise the finding. Read any lines the errors say were not returned, then cite only lines read_file returned.`;
}

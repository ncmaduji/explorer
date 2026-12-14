import OpenAI from "openai";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";
import { logReadError, runReadFile } from "./read/runReadFile.ts";
import { readFileTool } from "./read/readFileTools.ts";
import { type ReadLine } from "./read/validateCitation.ts";
import { createTrace } from "./metrics/investigationTrace.ts";
import type { InvestigationMetrics } from "./metrics/investigationTrace.ts";
import { repositoryDiscoveryTools, withDiscoveryGuidance } from "./discoveryTools.ts";
import { observeRead, observeSearchMatches, observeSearchRequest, observeSearchStats } from "./metrics/observeRepository.ts";
import { loadRepositoryIndex } from "./repositoryMap.ts";
import { runListDirectory } from "./runListDirectory.ts";
import { createRegistry, runRecordFeature, runVerifyFeature, type FeatureRegistry } from "./registry.ts";
import { recordFeatureTool, verifyFeatureTool } from "./registryTools.ts";
import { logSearchError, runSearchFiles } from "./search/runSearchFiles.ts";
import { BudgetStop, callModel, type InvestigationLease, QuestionBudget } from "./budget.ts";

const model = "gpt-6.1-terra";

const instructions = withDiscoveryGuidance(
  "Answer using the results returned by the tools. Trace candidate features through actual application code; and include file and line references for verified capabilities. Internal implementation mechanisms are not necessarily user-facing features, they may or may not demonstrate how a feature works. Explicitly identify capabilities that could not be verified. Documentations may be used to discover candidate features and are not conclusive implementation evidence. As you discover a user-facing capability, call record_feature with its name and what it allows a user to do. Register each capability separately: one concrete thing a user can do, not a broad category. When a capability has a visible secondary behavior, such as a confirmation dialog, pagination, or a timestamp, register and investigate that behavior as its own capability. Do not register internal implementation details as user-facing capabilities. When read_file has returned enough implementation evidence for one capability, call verify_feature for that capability alone. If verify_feature rejects the request, use that tool result to decide whether to read more lines and retry.",
);

type InventoryCounts = {
  toolCalls: number;
  searches: number;
  reads: number;
  metrics: InvestigationMetrics;
};

export type InventoryInvestigationRun =
  | ({ status: "completed"; registry: FeatureRegistry } & InventoryCounts)
  | ({ status: "failed"; message: string } & InventoryCounts)
  | ({ status: "budget_exhausted"; registry: FeatureRegistry; stop: BudgetStop } & InventoryCounts);

// One feature-inventory investigation. Its registry and read history belong to this call.
export async function investigateInventory(
  question: string,
  client: OpenAI = new OpenAI(),
  lease: InvestigationLease = new QuestionBudget().lease("feature_inventory"),
): Promise<InventoryInvestigationRun> {
  const trace = createTrace("feature_inventory", question);
  lease.bind(trace);
  const counts = { toolCalls: 0, searches: 0, reads: 0 };
  try {
    const outcome = await runInventory(question, client, counts, trace, lease);
    const verified = outcome.registry.features.filter((feature) => feature.status === "verified").length;
    const unverified = outcome.registry.features.length - verified;
    if (outcome.stop) {
      trace.noteBudgetStop(outcome.stop);
      trace.setOutcomeDetail(`${verified} verified, ${unverified} unverified, budget ${outcome.stop.limit}`);
      return {
        status: "budget_exhausted",
        registry: outcome.registry,
        stop: outcome.stop,
        ...counts,
        metrics: trace.finish("budget_exhausted"),
      };
    }
    trace.setOutcomeDetail(`${verified} verified, ${unverified} unverified`);
    return { status: "completed", registry: outcome.registry, ...counts, metrics: trace.finish("completed") };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The inventory investigation failed unexpectedly.";
    trace.setOutcomeDetail(message);
    return { status: "failed", message, ...counts, metrics: trace.finish("failed") };
  }
}

async function runInventory(
  question: string,
  client: OpenAI,
  counts: { toolCalls: number; searches: number; reads: number },
  trace: ReturnType<typeof createTrace>,
  lease: InvestigationLease,
): Promise<{ registry: FeatureRegistry; stop?: BudgetStop }> {
  const tools: OpenAI.Responses.Tool[] = [
    ...repositoryDiscoveryTools(),
    recordFeatureTool,
    verifyFeatureTool,
  ];
  const linesRead: ReadLine[] = [];
  const registry = createRegistry();
  const input: OpenAI.Responses.ResponseInput = [{ role: "user", content: question }];

  try {
  let response = await callModel(lease, trace, (signal) =>
    client.responses.create(
      {
        model,
        instructions,
        tools,
        input,
      },
      { signal },
    ),
  );

  while (response.output.some((item) => item.type === "function_call")) {
    input.push(...toResponseInputItems(response.output));

    for (const item of response.output) {
      if (item.type !== "function_call") continue;

      lease.beforeTool();
      console.log(item.name, item.arguments);
      counts.toolCalls += 1;
      trace.addTool(item.name);
      if (item.name === "search_files") counts.searches += 1;
      if (item.name === "read_file") counts.reads += 1;

      let output: string;
      try {
        if (item.name === "list_directory") {
          const listed = await runListDirectory(item.arguments);
          const index = await loadRepositoryIndex();
          trace.noteDirectoryList();
          trace.noteRepositoryMap(index.files.length, index.buildMs);
          output = JSON.stringify(listed);
        } else if (item.name === "search_files") {
          observeSearchRequest(trace, item.arguments);
          const result = await runSearchFiles(item.arguments);
          observeSearchMatches(trace, result.paths);
          observeSearchStats(trace, result);
          console.log("matches: ", result.body);
          output = result.body;
        } else if (item.name === "read_file") {
          const read = await runReadFile(item.arguments);
          console.log("lines to read: ", read.lines);
          for (const line of read.lines) {
            linesRead.push({ path: read.path, lineNumber: line.lineNumber });
          }
          observeRead(trace, item.arguments, read.path, read.lines);
          trace.noteSourceRead(read.sourceAccess);
          output = JSON.stringify(
            read.evidence === undefined ? read.lines : { evidence: read.evidence, lines: read.lines },
          );
        } else if (item.name === "record_feature") {
          const recorded = runRecordFeature(registry, item.arguments);
          console.log("record_feature: ", recorded);
          output = JSON.stringify(recorded);
        } else if (item.name === "verify_feature") {
          const verification = await runVerifyFeature(registry, item.arguments, linesRead);
          if (!verification.ok) trace.noteRejectedVerification();
          console.log("verify_feature: ", verification);
          output = JSON.stringify(verification);
        } else {
          output = `Unknown tool: ${item.name}`;
        }
      } catch (error) {
        if (item.name === "read_file") logReadError(error);
        else logSearchError(error);
        output = error instanceof Error ? error.message : `${item.name} failed`;
      }

      trace.noteToolOutput(item.name, output);
      input.push({
        type: "function_call_output",
        call_id: item.call_id,
        output,
      });
    }

    response = await callModel(lease, trace, (signal) =>
      client.responses.create(
        {
          model,
          instructions,
          tools,
          input,
        },
        { signal },
      ),
    );
  }

  return { registry };
  } catch (error) {
    if (error instanceof BudgetStop) return { registry, stop: error };
    throw error;
  }
}

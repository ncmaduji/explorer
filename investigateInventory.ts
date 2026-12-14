import OpenAI from "openai";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";
import { logReadError, runReadFile } from "./read/runReadFile.ts";
import { readFileTool } from "./read/readFileTools.ts";
import { type ReadLine } from "./read/validateCitation.ts";
import { createRegistry, runRecordFeature, runVerifyFeature, type FeatureRegistry } from "./registry.ts";
import { recordFeatureTool, verifyFeatureTool } from "./registryTools.ts";
import { logSearchError, runSearchFiles } from "./search/runSearchFiles.ts";
import { searchFilesTool } from "./search/searchFilesTool.ts";

const model = "gpt-6.1-terra";

const instructions =
  "Answer using the results returned by the tools. Trace candidate features through actual application code; and include file and line references for verified capabilities. Internal implementation mechanisms are not necessarily user-facing features, they may or may not demonstrate how a feature works. Explicitly identify capabilities that could not be verified. Documentations may be used to discover candidate features and are not conclusive implementation evidence. As you discover a user-facing capability, call record_feature with its name and what it allows a user to do. Register each capability separately: one concrete thing a user can do, not a broad category. When a capability has a visible secondary behavior, such as a confirmation dialog, pagination, or a timestamp, register and investigate that behavior as its own capability. Do not register internal implementation details as user-facing capabilities. When read_file has returned enough implementation evidence for one capability, call verify_feature for that capability alone. If verify_feature rejects the request, use that tool result to decide whether to read more lines and retry.";

type InventoryCounts = {
  toolCalls: number;
  searches: number;
  reads: number;
};

export type InventoryInvestigationRun =
  | ({ status: "completed"; registry: FeatureRegistry } & InventoryCounts)
  | ({ status: "failed"; message: string } & InventoryCounts);

// One feature-inventory investigation. Its registry and read history belong to this call.
export async function investigateInventory(
  question: string,
  client: OpenAI = new OpenAI(),
): Promise<InventoryInvestigationRun> {
  const counts: InventoryCounts = { toolCalls: 0, searches: 0, reads: 0 };
  try {
    return { status: "completed", registry: await runInventory(question, client, counts), ...counts };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The inventory investigation failed unexpectedly.";
    return { status: "failed", message, ...counts };
  }
}

async function runInventory(
  question: string,
  client: OpenAI,
  counts: InventoryCounts,
): Promise<FeatureRegistry> {
  const tools: OpenAI.Responses.Tool[] = [
    searchFilesTool,
    readFileTool,
    recordFeatureTool,
    verifyFeatureTool,
  ];
  const linesRead: ReadLine[] = [];
  const registry = createRegistry();
  const input: OpenAI.Responses.ResponseInput = [{ role: "user", content: question }];

  let response = await client.responses.create({
    model,
    instructions,
    tools,
    input,
  });

  while (response.output.some((item) => item.type === "function_call")) {
    input.push(...toResponseInputItems(response.output));

    for (const item of response.output) {
      if (item.type !== "function_call") continue;

      console.log(item.name, item.arguments);
      counts.toolCalls += 1;
      if (item.name === "search_files") counts.searches += 1;
      if (item.name === "read_file") counts.reads += 1;

      let output: string;
      try {
        if (item.name === "search_files") {
          const matches = await runSearchFiles(item.arguments);
          console.log("matches: ", matches);
          output = JSON.stringify(matches);
        } else if (item.name === "read_file") {
          const read = await runReadFile(item.arguments);
          console.log("lines to read: ", read.lines);
          for (const line of read.lines) {
            linesRead.push({ path: read.path, lineNumber: line.lineNumber });
          }
          output = JSON.stringify(
            read.evidence === undefined ? read.lines : { evidence: read.evidence, lines: read.lines },
          );
        } else if (item.name === "record_feature") {
          const recorded = runRecordFeature(registry, item.arguments);
          console.log("record_feature: ", recorded);
          output = JSON.stringify(recorded);
        } else if (item.name === "verify_feature") {
          const verification = await runVerifyFeature(registry, item.arguments, linesRead);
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

      input.push({
        type: "function_call_output",
        call_id: item.call_id,
        output,
      });
    }

    response = await client.responses.create({
      model,
      instructions,
      tools,
      input,
    });
  }

  return registry;
}

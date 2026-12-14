import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { exploreQuestion } from "../exploreQuestion.ts";
import { renderMetrics } from "../metrics/renderMetrics.ts";

const directory = path.resolve("benchmark", "results");
const output = path.join(directory, "2026-12-14-phase5-restricted.json");

const cases = [
  {
    id: "interrupted-inventory",
    question: "What can Lookup do?",
    budget: { investigation: { feature_inventory: { toolCalls: 4 } } },
  },
  {
    id: "interrupted-capability",
    question: "Can I update a note?",
    budget: { investigation: { capability_check: { llmRequests: 2 } } },
  },
  {
    id: "shared-compound",
    question: "Can I delete a note, and how do I do it?",
    budget: { question: { llmRequests: 3 } },
  },
];

if (!process.env.OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY is required.");
  process.exit(1);
}

await mkdir(directory, { recursive: true });
const records = [];
for (const item of cases) {
  process.env.EXPLORER_BUDGET = JSON.stringify(item.budget);
  console.error(`\n=== ${item.id} ===`);
  const result = await exploreQuestion(item.question);
  records.push({
    id: item.id,
    question: item.question,
    budget: item.budget,
    status: result.status,
    answer: result.answer,
    metricsText: renderMetrics(result.metrics),
    metrics: result.metrics,
    orchestration: result.status === "answered" ? result.orchestration : null,
  });
  console.error(result.answer);
}
delete process.env.EXPLORER_BUDGET;
await writeFile(output, `${JSON.stringify(records, null, 2)}\n`);
console.error(`Wrote ${output}`);

import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { exploreQuestion } from "../exploreQuestion.ts";
import { baselineQuestions } from "../metrics/baselineQuestions.ts";
import { renderMetrics } from "../metrics/renderMetrics.ts";
import { terraStandardPricing } from "../metrics/prices.ts";
import { getRootPath } from "../rootPath.ts";

const runs = positiveInteger(process.env.EXPLORER_BASELINE_RUNS, 1);
const selected = new Set(process.argv.slice(2));
const questions = baselineQuestions.filter((item) => selected.size === 0 || selected.has(item.id));
const day = new Date().toISOString().slice(0, 10);
const label = process.env.EXPLORER_BASELINE_LABEL?.trim();
const directory = path.resolve("benchmark", "results", label ? `${day}-${label}` : day);

if (!process.env.OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY is required to run the baseline.");
  process.exit(1);
}
if (questions.length === 0) {
  console.error(`No matching baseline questions. Ids: ${baselineQuestions.map((item) => item.id).join(", ")}`);
  process.exit(1);
}

await mkdir(directory, { recursive: true });
await writeFile(
  path.join(directory, "manifest.json"),
  `${JSON.stringify(manifest(runs, questions.map((item) => ({ id: item.id, question: item.question }))), null, 2)}\n`,
);

for (const item of questions) {
  for (let run = 1; run <= runs; run++) {
    const started = new Date().toISOString();
    console.error(`\n=== ${item.id} run ${run} ===`);
    try {
      const result = await exploreQuestion(item.question);
      const record = {
        id: item.id,
        run,
        started,
        finished: new Date().toISOString(),
        status: result.status,
        answer: result.answer,
        metrics: result.metrics,
      };
      const file = path.join(directory, `${item.id}-run${run}.json`);
      await writeFile(file, `${JSON.stringify(record, null, 2)}\n`);
      console.error(renderMetrics(result.metrics));
      console.error(`Wrote ${file}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Baseline question failed.";
      const file = path.join(directory, `${item.id}-run${run}.json`);
      await writeFile(
        file,
        `${JSON.stringify({ id: item.id, run, started, finished: new Date().toISOString(), status: "error", message }, null, 2)}\n`,
      );
      console.error(`${item.id} run ${run} failed: ${message}`);
    }
  }
}

function positiveInteger(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    console.error(`EXPLORER_BASELINE_RUNS must be a positive integer. Received ${value}.`);
    process.exit(1);
  }
  return parsed;
}

function manifest(
  runCount: number,
  questions: { id: string; question: string }[],
): Record<string, unknown> {
  return {
    recordedAt: new Date().toISOString(),
    gitCommit: git(["rev-parse", "HEAD"]),
    gitCommitSubject: git(["log", "-1", "--format=%s"]),
    gitDirty: git(["status", "--porcelain"]),
    model: "gpt-6.1-terra",
    modelLocations: [
      "classifyIntent.ts",
      "investigateCapability.ts",
      "investigateFeatureExplanation.ts",
      "investigateInventory.ts",
    ],
    serviceTier: "unset; OpenAI standard rates are assumed",
    lookupRoot: getRootPath(),
    legacyDiscovery: process.env.EXPLORER_LEGACY_DISCOVERY === "1",
    runs: runCount,
    questions,
    node: process.version,
    pricing: terraStandardPricing,
    pricingLimitations: [
      "Cached input tokens and cache-write tokens are treated as subsets of input_tokens and billed instead of the input rate.",
      "Cache writes use the 30-minute rate unless the response reports ttl_12h_tokens, which are capped by cache_write_tokens and billed at the 12-hour rate.",
      "A request with more than 272,000 input tokens uses 2× input and cache rates and 1.5× output for that whole request.",
      "Reasoning tokens are included in output tokens and are not billed again.",
      "Regional, batch, flex, and fast-mode premiums are not applied.",
      "Rates were taken from the OpenAI pricing and gpt-6.1-terra model pages on 2026-12-14.",
    ],
  };
}

function git(args: string[]): string | null {
  try {
    return execFileSync("git", args, { encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}

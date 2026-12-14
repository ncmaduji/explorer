import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { exploreQuestion } from "../exploreQuestion.ts";
import { renderMetrics } from "../metrics/renderMetrics.ts";
import { nestQuestions } from "./nestQuestions.ts";

const nestRoot = process.env.EXPLORER_ROOT;
if (!nestRoot) {
  console.error("EXPLORER_ROOT must point at the NestJS repository.");
  process.exit(1);
}
if (!process.env.OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY is required.");
  process.exit(1);
}

const runs = Number(process.env.EXPLORER_BASELINE_RUNS ?? "3");
const label = process.env.EXPLORER_BASELINE_LABEL?.trim() || "nest";
const directory = path.resolve("benchmark", "results", label);
const nestRevision = git(nestRoot, ["rev-parse", "HEAD"]);

await mkdir(directory, { recursive: true });
await writeFile(
  path.join(directory, "manifest.json"),
  `${JSON.stringify(
    {
      recordedAt: new Date().toISOString(),
      nestRoot,
      nestRevision,
      nestSubject: git(nestRoot, ["log", "-1", "--format=%s"]),
      legacyDiscovery: process.env.EXPLORER_LEGACY_DISCOVERY === "1",
      runs,
      questions: nestQuestions,
    },
    null,
    2,
  )}\n`,
);

for (const item of nestQuestions) {
  for (let run = 1; run <= runs; run++) {
    const started = new Date().toISOString();
    console.error(`\n=== ${item.id} run ${run} ===`);
    try {
      const result = await exploreQuestion(item.question);
      const file = path.join(directory, `${item.id}-run${run}.json`);
      await writeFile(
        file,
        `${JSON.stringify(
          {
            id: item.id,
            kind: item.kind,
            run,
            started,
            finished: new Date().toISOString(),
            expected: item.expected,
            status: result.status,
            answer: result.answer,
            metrics: result.metrics,
          },
          null,
          2,
        )}\n`,
      );
      console.error(renderMetrics(result.metrics));
      console.error(`Wrote ${file}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Nest evaluation question failed.";
      const file = path.join(directory, `${item.id}-run${run}.json`);
      await writeFile(
        file,
        `${JSON.stringify({ id: item.id, run, started, finished: new Date().toISOString(), status: "error", message }, null, 2)}\n`,
      );
      console.error(`${item.id} run ${run} failed: ${message}`);
    }
  }
}

function git(cwd: string, args: string[]): string | null {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}

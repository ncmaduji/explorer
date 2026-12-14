import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import type OpenAI from "openai";
import { BudgetStop, defaultBudgetConfig, QuestionBudget, type BudgetConfig } from "./budget.ts";
import { investigateCapability } from "./investigateCapability.ts";
import { investigateInventory } from "./investigateInventory.ts";
import { createTrace } from "./metrics/investigationTrace.ts";
import { orchestrateInvestigation } from "./orchestrateInvestigation.ts";
import { clearRepositoryMap } from "./repositoryMap.ts";
import { composeResponse } from "./composeResponse.ts";

const previousRoot = process.env.EXPLORER_ROOT;

after(() => {
  if (previousRoot === undefined) delete process.env.EXPLORER_ROOT;
  else process.env.EXPLORER_ROOT = previousRoot;
  clearRepositoryMap();
});

describe("investigation budgets", () => {
  it("lets one shared tool call through and refuses the rest", async () => {
    const budget = questionBudget({ toolCalls: 1 });
    const first = budget.lease("capability_check");
    const second = budget.lease("feature_explanation");
    const settled = await Promise.allSettled([
      Promise.resolve().then(() => first.beforeTool()),
      Promise.resolve().then(() => second.beforeTool()),
    ]);
    assert.equal(settled.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(settled.filter((item) => item.status === "rejected").length, 1);
    assert.throws(() => first.beforeTool(), BudgetStop);
    assert.equal(budget.snapshot().toolCalls, 1);
    budget.dispose();
  });

  it("refuses another model request after the response crosses the token and cost limits", () => {
    const tokens = questionBudget({ inputTokens: 10, costUsd: 0.00001 });
    const tokenLease = tokens.lease("capability_check");
    tokenLease.beforeLlm();
    assert.throws(() => tokenLease.afterResponse(usage(100, 1)), (error: unknown) => {
      assert.ok(error instanceof BudgetStop);
      assert.equal(error.limit, "inputTokens");
      assert.equal(error.overshoot, true);
      return true;
    });
    tokens.dispose();

    const cost = questionBudget({ costUsd: 0 });
    const costLease = cost.lease("capability_check");
    costLease.beforeLlm();
    assert.throws(() => costLease.afterResponse(usage(1_000, 1_000)), (error: unknown) => {
      assert.ok(error instanceof BudgetStop);
      assert.equal(error.limit, "costUsd");
      assert.equal(error.overshoot, true);
      return true;
    });
    cost.dispose();
  });

  it("stops before the next operation once the investigation time has passed", async () => {
    const budget = questionBudget({}, { capability_check: { toolCalls: 10, llmRequests: 10, durationMs: 1 } });
    const lease = budget.lease("capability_check");
    await delay(5);
    assert.throws(() => lease.beforeTool(), (error: unknown) => {
      assert.ok(error instanceof BudgetStop);
      assert.equal(error.scope, "investigation");
      assert.equal(error.limit, "durationMs");
      assert.equal(error.overshoot, false);
      return true;
    });
    budget.dispose();
  });

  it("keeps a verified feature when a later tool call is refused", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "explorer-budget-"));
    await writeFile(path.join(root, "note.ts"), "export function save() {}\n");
    process.env.EXPLORER_ROOT = root;
    clearRepositoryMap();
    const budget = questionBudget({}, { feature_inventory: { toolCalls: 3, llmRequests: 8, durationMs: 60_000 } });
    const result = await investigateInventory(
      "What can the sample do?",
      client([
        tool("read_file", { path: "note.ts", startLine: 1, endLine: 1 }, "read"),
        tool("record_feature", { name: "Save a note", capability: "Save a note." }, "record"),
        tool("verify_feature", { name: "Save a note", citations: [{ path: "note.ts", startLine: 1, endLine: 1 }] }, "verify"),
        tool("search_files", { keyword: "more", directory: null, offset: null }, "again"),
      ]),
      budget.lease("feature_inventory"),
    );
    assert.equal(result.status, "budget_exhausted");
    if (result.status !== "budget_exhausted") return;
    assert.equal(result.stop.scope, "investigation");
    assert.equal(result.stop.limit, "toolCalls");
    assert.equal(result.registry.features.filter((feature) => feature.status === "verified").length, 1);
    const answer = composeResponse({
      originalQuestion: "What can the sample do?",
      warnings: [],
      intents: [{ id: "intent-0", category: "feature_inventory", question: "What can the sample do?", outcome: result }],
    });
    assert.match(answer, /Save a note/);
    assert.match(answer, /incomplete/);
    assert.doesNotMatch(answer, /I couldn't complete the investigation successfully/);
    budget.dispose();
  });

  it("does not turn an interrupted capability check into a verdict", async () => {
    const budget = questionBudget({}, { capability_check: { toolCalls: 5, llmRequests: 1, durationMs: 60_000 } });
    const result = await investigateCapability(
      "Can I save a note?",
      client([
        tool("search_files", { keyword: "save", directory: null, offset: null }, "search"),
        finding("supported"),
      ]),
      budget.lease("capability_check"),
    );
    assert.equal(result.status, "budget_exhausted");
    if (result.status !== "budget_exhausted") return;
    assert.equal(result.stop.limit, "llmRequests");
    const answer = composeResponse({
      originalQuestion: "Can I save a note?",
      warnings: [],
      intents: [{ id: "intent-0", category: "capability_check", question: "Can I save a note?", outcome: result }],
    });
    assert.match(answer, /not a finding that the capability is unsupported/);
    assert.doesNotMatch(answer, /\*\*Yes\.\*\*/);
    assert.doesNotMatch(answer, /\*\*No\.\*\*/);
    budget.dispose();
  });

  it("charges a rejected validation attempt against the model-request budget", async () => {
    const budget = questionBudget({}, { capability_check: { toolCalls: 5, llmRequests: 1, durationMs: 60_000 } });
    const result = await investigateCapability(
      "Can I save a note?",
      client([finding("supported"), finding("supported")]),
      budget.lease("capability_check"),
    );
    assert.equal(result.status, "budget_exhausted");
    if (result.status !== "budget_exhausted") return;
    assert.equal(result.attempts, 2);
    assert.equal(result.metrics.llmRequests, 1);
    budget.dispose();
  });

  it("shares a question model-request budget across investigations and still runs a dependent explanation", async () => {
    const budget = questionBudget({ llmRequests: 1 });
    const result = await orchestrateInvestigation(
      "Can I save a note, and how?",
      [
        { category: "capability_check", question: "Can I save a note?" },
        { category: "feature_explanation", question: "How do I save a note?", dependsOn: 0 },
      ],
      {
        capability: (question, lease) =>
          investigateCapability(question, client([tool("search_files", { keyword: "save", directory: null, offset: null }, "s"), finding("unsupported")]), lease),
        explanation: async () => {
          const trace = createTrace("feature_explanation", "How do I save a note?");
          trace.setOutcomeDetail("ran");
          return {
            status: "failed",
            question: "How do I save a note?",
            errors: [{ rule: "unexpected", message: "explanation was started" }],
            toolCalls: 0,
            searches: 0,
            reads: 0,
            attempts: 0,
            metrics: trace.finish("failed"),
          };
        },
        inventory: async () => {
          throw new Error("inventory should not run");
        },
      },
      budget,
    );
    assert.equal(result.intents[0]?.outcome.status, "budget_exhausted");
    assert.equal(result.intents[1]?.outcome.status, "failed");
    if (result.intents[1]?.outcome.status === "failed") {
      assert.equal(result.intents[1].outcome.errors[0]?.message, "explanation was started");
    }
    budget.dispose();
  });
});

function questionBudget(
  question: Partial<BudgetConfig["question"]> = {},
  investigation: Partial<BudgetConfig["investigation"]> = {},
): QuestionBudget {
  return new QuestionBudget({
    question: { ...defaultBudgetConfig.question, ...question },
    investigation: {
      classification: { ...defaultBudgetConfig.investigation.classification, ...investigation.classification },
      feature_inventory: { ...defaultBudgetConfig.investigation.feature_inventory, ...investigation.feature_inventory },
      capability_check: { ...defaultBudgetConfig.investigation.capability_check, ...investigation.capability_check },
      feature_explanation: {
        ...defaultBudgetConfig.investigation.feature_explanation,
        ...investigation.feature_explanation,
      },
    },
  });
}

function client(responses: unknown[]): OpenAI {
  let index = 0;
  return {
    responses: {
      create: async () => {
        const next = responses[index];
        index += 1;
        if (!next) throw new Error("script ended");
        return next;
      },
      parse: async () => {
        const next = responses[index];
        index += 1;
        if (!next) throw new Error("script ended");
        return next;
      },
    },
  } as unknown as OpenAI;
}

function tool(name: string, args: object, id: string) {
  return {
    output: [
      {
        type: "function_call",
        id: `fc_${id}`,
        call_id: id,
        name,
        arguments: JSON.stringify(args),
        status: "completed",
      },
    ],
    usage: { input_tokens: 40, output_tokens: 8, total_tokens: 48 },
  };
}

function finding(verdict: "supported" | "unsupported") {
  return {
    output: [{ type: "message", role: "assistant", content: [] }],
    output_parsed: {
      verdict,
      explanation: "The handler writes the note.",
      citations: [{ path: "note.ts", startLine: 1, endLine: 1 }],
      limitation: null,
    },
    usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 },
  };
}

function usage(inputTokens: number, outputTokens: number) {
  return {
    inputTokens,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    cacheWrite12hTokens: 0,
    outputTokens,
    reasoningTokens: 0,
    totalTokens: inputTokens + outputTokens,
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

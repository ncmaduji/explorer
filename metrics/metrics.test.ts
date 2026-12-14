import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { exploreQuestion } from "../exploreQuestion.ts";
import { aggregateExploration, crossInvestigationRetrieval } from "./aggregate.ts";
import { createTrace } from "./investigationTrace.ts";
import { observeRead, observeSearchRequest } from "./observeRepository.ts";
import { estimateUsageCost, roundUsd, usageFromApi } from "./prices.ts";
import { renderMetrics } from "./renderMetrics.ts";

describe("standard terra pricing", () => {
  it("prices fresh input and output at the standard rates", () => {
    const cost = estimateUsageCost(usage(1_000, 1_000));
    assert.equal(cost, 6_000 / 1_000_000);
  });

  it("bills cached and cache-write tokens instead of the input rate", () => {
    const cost = estimateUsageCost({
      inputTokens: 1_000,
      cachedInputTokens: 400,
      cacheWriteTokens: 100,
      cacheWrite12hTokens: 40,
      outputTokens: 0,
      reasoningTokens: 0,
      totalTokens: 1_000,
    });
    const fresh = 500 * 1;
    const cached = 400 * 0.05;
    const write30m = 60 * 1.25;
    const write12h = 40 * 2.5;
    assert.equal(cost, (fresh + cached + write30m + write12h) / 1_000_000);
  });

  it("uses long-context multipliers only above 272,000 input tokens", () => {
    const below = estimateUsageCost(usage(272_000, 0));
    const above = estimateUsageCost(usage(272_001, 2));
    assert.equal(below, 272_000 / 1_000_000);
    assert.equal(above, (272_001 * 2 + 2 * 5 * 1.5) / 1_000_000);
  });

  it("reads cached, cache-write, and reasoning fields from a response", () => {
    const usage = usageFromApi({
      input_tokens: 10,
      output_tokens: 4,
      total_tokens: 14,
      input_tokens_details: {
        cached_tokens: 3,
        cache_write_tokens: 2,
        cache_write_tokens_details: { ttl_12h_tokens: 5, ttl_30m_tokens: 2 },
      },
      output_tokens_details: { reasoning_tokens: 1 },
    });
    assert.deepEqual(usage, {
      inputTokens: 10,
      cachedInputTokens: 3,
      cacheWriteTokens: 2,
      cacheWrite12hTokens: 2,
      outputTokens: 4,
      reasoningTokens: 1,
      totalTokens: 14,
    });
  });
});

describe("investigation trace", () => {
  it("sums request usage, keeps the largest input, and prices each request", () => {
    let now = 10;
    const trace = createTrace("capability_check", "Can I update a note?", () => now);
    trace.addResponse({ usage: { input_tokens: 1_000, output_tokens: 100, total_tokens: 1_100 } });
    trace.addResponse({
      usage: {
        input_tokens: 300_000,
        output_tokens: 50,
        total_tokens: 300_050,
        input_tokens_details: { cached_tokens: 1_000 },
      },
    });
    trace.addResponse({});
    now = 40;
    trace.setAttempts(2);
    trace.setOutcomeDetail("supported");
    const metrics = trace.finish("completed");

    assert.equal(metrics.llmRequests, 3);
    assert.equal(metrics.inputTokens, 301_000);
    assert.equal(metrics.cachedInputTokens, 1_000);
    assert.equal(metrics.outputTokens, 150);
    assert.equal(metrics.maxInputTokens, 300_000);
    assert.equal(metrics.usageComplete, false);
    assert.equal(metrics.durationMs, 30);
    assert.equal(metrics.validationAttempts, 2);
    assert.equal(metrics.outcomeDetail, "supported");
    assert.equal(metrics.estimatedCostUsd, roundUsd(estimateUsageCost(usage(1_000, 100)) + estimateUsageCost({
      inputTokens: 300_000,
      cachedInputTokens: 1_000,
      cacheWriteTokens: 0,
      cacheWrite12hTokens: 0,
      outputTokens: 50,
      reasoningTokens: 0,
      totalTokens: 300_050,
    })));
    assert.equal(trace.finish("failed"), metrics);
  });

  it("separates repository calls from registry calls and repeated retrieval", () => {
    const trace = createTrace("feature_inventory", "What can Lookup do?", () => 0);
    trace.addTool("search_files");
    trace.addTool("search_files");
    trace.addTool("read_file");
    trace.addTool("read_file");
    trace.addTool("read_file");
    trace.addTool("record_feature");
    trace.addTool("verify_feature");
    observeSearchRequest(trace, JSON.stringify({ keyword: " delete " }));
    observeSearchRequest(trace, JSON.stringify({ keyword: "delete" }));
    observeRead(trace, JSON.stringify({ path: "src/notes/deleteNote.ts", startLine: 1, endLine: 10 }), "src/notes/deleteNote.ts", lines(1, 10));
    observeRead(trace, JSON.stringify({ path: "src/notes/deleteNote.ts", startLine: 11, endLine: 20 }), "src/notes/deleteNote.ts", lines(11, 20));
    observeRead(trace, JSON.stringify({ path: "src/notes/deleteNote.ts", startLine: 8, endLine: 12 }), "src/notes/deleteNote.ts", lines(8, 12));
    observeRead(trace, JSON.stringify({ path: "src/notes/deleteNote.ts", startLine: 1, endLine: 10 }), "src/notes/deleteNote.ts", lines(1, 10));
    trace.noteSearchMatches(["src/notes/deleteNote.ts", "README.md"]);
    trace.noteRejectedVerification();
    trace.noteToolOutput("search_files", "abcd");
    trace.noteToolOutput("read_file", "12345678");
    trace.noteToolOutput("list_directory", "xy");
    trace.noteToolOutput("verify_feature", "z");
    trace.addResponse({ usage: { input_tokens: 40, output_tokens: 5, total_tokens: 45 } });
    trace.addResponse({ usage: { input_tokens: 90, output_tokens: 6, total_tokens: 96 } });
    const metrics = trace.finish("completed");

    assert.equal(metrics.toolCalls, 7);
    assert.equal(metrics.repositoryOperations, 5);
    assert.equal(metrics.registryOperations, 2);
    assert.equal(metrics.repeatedSearches, 1);
    assert.deepEqual(metrics.searchKeywords, ["delete", "delete"]);
    assert.equal(metrics.repeatedReads, 1);
    assert.equal(metrics.overlappingReads, 1);
    assert.equal(metrics.uniqueLinesSupplied, 20);
    assert.deepEqual(metrics.filesRead, ["src/notes/deleteNote.ts"]);
    assert.deepEqual(metrics.filesMatched, ["README.md", "src/notes/deleteNote.ts"]);
    assert.equal(metrics.rejectedVerifications, 1);
    assert.equal(metrics.searchResultChars, 4);
    assert.equal(metrics.readResultChars, 8);
    assert.equal(metrics.directoryResultChars, 2);
    assert.equal(metrics.registryResultChars, 1);
    assert.deepEqual(metrics.requestInputTokens, [40, 90]);
    assert.equal(metrics.maxInputTokens, 90);
  });
});

describe("question rollup", () => {
  it("counts duplicate retrieval across investigations without counting repeats inside one investigation", () => {
    const cross = crossInvestigationRetrieval([
      {
        searchKeywords: ["delete", "delete"],
        readRanges: [
          { path: "src/notes/deleteNote.ts", startLine: 1, endLine: 10 },
          { path: "src/notes/deleteNote.ts", startLine: 1, endLine: 10 },
        ],
      },
      {
        searchKeywords: ["delete", "recover"],
        readRanges: [
          { path: "src/notes/deleteNote.ts", startLine: 1, endLine: 10 },
          { path: "src/notes/deleteNote.ts", startLine: 4, endLine: 12 },
        ],
      },
    ]);
    assert.deepEqual(cross, { repeatedSearches: 1, repeatedReads: 1, overlappingReads: 1 });
  });

  it("rolls a classified question up without another model call", async () => {
    const classification = createTrace("classification", "Can I delete a note, and how do I do it?", () => 0);
    classification.addResponse({ usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 } });
    classification.setOutcomeDetail("2 intents");
    const capability = createTrace("capability_check", "Can I delete a note?", () => 0);
    capability.addTool("search_files");
    capability.noteSearch("delete");
    capability.addResponse({ usage: { input_tokens: 500, output_tokens: 40, total_tokens: 540 } });
    capability.setOutcomeDetail("unsupported");
    const result = await exploreQuestion("Can I delete a note, and how do I do it?", {
      classify: async () => ({
        originalQuestion: "Can I delete a note, and how do I do it?",
        intents: [
          { category: "capability_check", question: "Can I delete a note?" },
          { category: "feature_explanation", question: "How do I delete a note?", dependsOn: 0 },
        ],
        metrics: classification.finish("completed"),
      }),
      runners: {
        capability: async () => ({
          status: "completed",
          question: "Can I delete a note?",
          finding: {
            verdict: "unsupported",
            explanation: "Deletion is not available.",
            citations: [{ path: "src/notes/deleteNote.ts", startLine: 1, endLine: 2 }],
          },
          toolCalls: 1,
          searches: 1,
          reads: 0,
          attempts: 1,
          metrics: capability.finish("completed"),
        }),
        explanation: async () => {
          throw new Error("explanation should be skipped");
        },
        inventory: async () => {
          throw new Error("inventory should not run");
        },
      },
    });

    assert.equal(result.status, "answered");
    assert.equal(result.metrics.investigations[1]?.status, "skipped");
    assert.equal(result.metrics.totals.llmRequests, 2);
    assert.equal(result.metrics.totals.toolCalls, 1);
    assert.equal(result.metrics.totals.repositoryOperations, 1);
    assert.equal(result.metrics.totals.registryOperations, 0);
    assert.match(result.answer, /No\./);
    assert.doesNotMatch(result.answer, /How do I delete a note/);
    const rendered = renderMetrics(result.metrics);
    assert.match(rendered, /Investigation metrics/);
    assert.match(rendered, /skipped — capability_unsupported/);
    assert.match(rendered, /registry 0/);
  });

  it("keeps a classification failure from starting an investigation", async () => {
    const result = await exploreQuestion("What can Lookup do?", {
      classify: async () => {
        const trace = createTrace("classification", "What can Lookup do?", () => 0);
        trace.setOutcomeDetail("Classification returned no intents");
        throw Object.assign(new Error("Classification returned no intents"), {
          investigationMetrics: trace.finish("failed"),
        });
      },
    });
    assert.equal(result.status, "failed");
    if (result.status !== "failed") return;
    assert.equal(result.metrics.investigations.length, 0);
    assert.equal(result.metrics.classification.outcome, "failed");
    assert.equal(result.answer, "I couldn't classify this question. Please try again.");
  });
});

describe("aggregateExploration", () => {
  it("unions files and sums lines without treating a skipped explanation as work", () => {
    const first = createTrace("capability_check", "Can I update a note?", () => 0);
    first.noteRead("src/notes/updateNote.ts", 1, 4, [1, 2, 3, 4]);
    first.noteSearchMatches(["src/notes/updateNote.ts"]);
    const second = createTrace("feature_explanation", "How do I update a note?", () => 0);
    second.noteRead("src/notes/updateNote.ts", 2, 6, [2, 3, 4, 5, 6]);
    second.noteRead("src/notes/validateNoteFields.ts", 1, 1, [1]);
    const classification = createTrace("classification", "Can I update a note, and how?", () => 0);
    const metrics = aggregateExploration({
      question: "Can I update a note, and how?",
      wallDurationMs: 15.4,
      classification: classification.finish("completed"),
      intents: [
        {
          id: "intent-0",
          category: "capability_check",
          question: "Can I update a note?",
          outcome: {
            status: "completed",
            question: "Can I update a note?",
            finding: {
              verdict: "supported",
              explanation: "Notes can be updated.",
              citations: [{ path: "src/notes/updateNote.ts", startLine: 1, endLine: 4 }],
            },
            toolCalls: 0,
            searches: 0,
            reads: 0,
            attempts: 1,
            metrics: first.finish("completed"),
          },
        },
        {
          id: "intent-1",
          category: "feature_explanation",
          question: "How do I update a note?",
          outcome: { status: "skipped", reason: "capability_unsupported", capabilityIntentId: "intent-0" },
        },
        {
          id: "intent-2",
          category: "feature_explanation",
          question: "How does update work?",
          outcome: {
            status: "completed",
            question: "How does update work?",
            explanation: {
              question: "How does update work?",
              claims: [{ status: "unverified", text: "The update path is incomplete.", limitation: "The handler was not read." }],
            },
            toolCalls: 0,
            searches: 0,
            reads: 0,
            attempts: 1,
            metrics: second.finish("completed"),
          },
        },
      ],
    });

    assert.equal(metrics.wallDurationMs, 15);
    assert.deepEqual(metrics.totals.filesRead, ["src/notes/updateNote.ts", "src/notes/validateNoteFields.ts"]);
    assert.equal(metrics.totals.linesSupplied, 10);
    assert.equal(metrics.investigations[1]?.metrics, null);
    assert.equal(metrics.totals.crossInvestigation.overlappingReads, 1);
  });
});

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

function lines(start: number, end: number): { lineNumber: number }[] {
  return Array.from({ length: end - start + 1 }, (_, index) => ({ lineNumber: start + index }));
}

import type { ExplorationMetrics, InvestigationRecord } from "./aggregate.ts";
import type { InvestigationMetrics } from "./investigationTrace.ts";
import { terraStandardPricing } from "./prices.ts";

export function renderMetrics(metrics: ExplorationMetrics): string {
  const totals = metrics.totals;
  const lines = [
    "Investigation metrics",
    `Question: ${metrics.question}`,
    `Wall time: ${formatDuration(metrics.wallDurationMs)}`,
    `Investigation time: ${formatDuration(totals.investigationDurationMs)}`,
    `LLM requests: ${totals.llmRequests}`,
    `Tokens: input ${formatCount(totals.inputTokens)} (max request ${formatCount(totals.maxInputTokens)}, cached ${formatCount(totals.cachedInputTokens)}, cache writes ${formatCount(totals.cacheWriteTokens)}), output ${formatCount(totals.outputTokens)} (reasoning ${formatCount(totals.reasoningTokens)})`,
    `Estimated cost: ${formatCost(totals.estimatedCostUsd, totals.usageComplete)}`,
    `Tool calls: ${totals.toolCalls} (repository ${totals.repositoryOperations}, registry ${totals.registryOperations})`,
    formatToolLine("list_directory", totals.toolCallsByTool.list_directory ?? 0),
    formatToolLine("search_files", totals.toolCallsByTool.search_files ?? 0, `${totals.repeatedSearches} repeated keywords`),
    `Search scope: directory ${totals.scopedSearches}, repository-wide ${totals.repositoryWideSearches}, truncated ${totals.truncatedSearches}, capped ${totals.cappedSearches}`,
    `Search work: ${formatCount(totals.searchFilesExamined)} files examined in ${formatDuration(totals.searchDurationMs)}`,
    `Retrieval: ${formatCount(totals.sourceOpens)} filesystem opens, ${formatCount(totals.sourceCacheHits)} cache hits, ${formatCount(totals.reusedSearchResults)} reused searches, ${formatCount(totals.cachedSourceFiles)} cached files, ${formatBytes(totals.cachedSourceBytes)}`,
    `Context appended: search ${formatBytes(totals.searchResultChars)}, source reads ${formatBytes(totals.readResultChars)}, directories ${formatBytes(totals.directoryResultChars)}, registry ${formatBytes(totals.registryResultChars)}`,
    formatBudget(metrics),
    `Repository map: ${formatCount(totals.repositoryFiles)} files, built in ${formatDuration(totals.mapBuildMs)}`,
    formatToolLine(
      "read_file",
      totals.toolCallsByTool.read_file ?? 0,
      `${totals.repeatedReads} duplicate ranges, ${totals.overlappingReads} overlapping ranges`,
    ),
    formatToolLine("record_feature", totals.toolCallsByTool.record_feature ?? 0),
    formatToolLine(
      "verify_feature",
      totals.toolCallsByTool.verify_feature ?? 0,
      `rejected ${totals.rejectedVerifications}`,
    ),
    `Files read: ${totals.filesRead.length}`,
    `Files matched by search: ${totals.filesMatched.length}`,
    `Lines supplied: ${formatCount(totals.linesSupplied)} (sum of distinct lines in each investigation)`,
    `Cross-investigation: repeated searches ${totals.crossInvestigation.repeatedSearches}, repeated reads ${totals.crossInvestigation.repeatedReads}, overlapping reads ${totals.crossInvestigation.overlappingReads}`,
    "",
    formatWork("classification", metrics.classification),
    ...metrics.investigations.map(formatInvestigation),
  ];
  return lines.join("\n");
}

function formatInvestigation(record: InvestigationRecord): string {
  if (!record.metrics) {
    return `${record.id} ${record.category} — skipped — ${record.skipReason ?? "skipped"}`;
  }
  return formatWork(`${record.id} ${record.category}`, record.metrics);
}

function formatWork(label: string, metrics: InvestigationMetrics): string {
  const detail = metrics.outcomeDetail ? ` (${metrics.outcomeDetail})` : "";
  return [
    `${label} — ${metrics.outcome}${detail}`,
    `${metrics.llmRequests} requests`,
    `${formatCount(metrics.inputTokens)} in / ${formatCount(metrics.outputTokens)} out`,
    formatCost(metrics.estimatedCostUsd, metrics.usageComplete),
    formatDuration(metrics.durationMs),
    `${metrics.toolCalls} tool calls`,
    `${metrics.validationAttempts} validation attempts`,
  ].join(" — ");
}

function formatToolLine(name: string, count: number, detail?: string): string {
  return detail ? `  ${name}: ${count} (${detail})` : `  ${name}: ${count}`;
}

function formatCost(usd: number, complete: boolean): string {
  const amount = `$${usd.toFixed(6)}`;
  const assumptions = `${terraStandardPricing.model} ${terraStandardPricing.tier}`;
  if (complete) return `${amount} (${assumptions})`;
  return `${amount} (${assumptions}; usage missing on one or more responses)`;
}

function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

function formatBudget(metrics: ExplorationMetrics): string {
  const config =
    metrics.classification.configuredBudget ??
    metrics.investigations.find((item) => item.metrics?.configuredBudget)?.metrics?.configuredBudget;
  const limits = config
    ? `Budget: ${config.question.toolCalls} question tool calls, ${config.question.llmRequests} model requests, ${formatCount(config.question.inputTokens)} input tokens, $${config.question.costUsd}, ${formatDuration(config.question.durationMs)}`
    : "Budget: not recorded";
  const stops = metrics.investigations.flatMap((item) => {
    if (!item.metrics?.budgetLimit) return [];
    const overshoot = item.metrics.budgetOvershoot ? " overshoot" : "";
    return [`${item.id} ${item.metrics.budgetScope} ${item.metrics.budgetLimit}${overshoot}`];
  });
  if (stops.length === 0) return limits;
  return `${limits}; stopped ${stops.join("; ")}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(durationMs: number): string {
  if (durationMs < 1000) return `${durationMs}ms`;
  const seconds = durationMs / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60);
  return `${minutes}m ${remainder}s`;
}

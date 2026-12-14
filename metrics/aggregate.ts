import type { OrchestratedIntent } from "../orchestrateInvestigation.ts";
import type { InvestigationMetrics, ReadRange } from "./investigationTrace.ts";
import { roundUsd } from "./prices.ts";

export type InvestigationRecord = {
  id: string;
  category: OrchestratedIntent["category"];
  question: string;
  status: "completed" | "failed" | "skipped" | "budget_exhausted";
  metrics: InvestigationMetrics | null;
  skipReason?: "capability_unsupported";
};

export type CrossInvestigationRetrieval = {
  repeatedSearches: number;
  repeatedReads: number;
  overlappingReads: number;
};

export type ExplorationTotals = {
  wallDurationMs: number;
  investigationDurationMs: number;
  llmRequests: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  maxInputTokens: number;
  estimatedCostUsd: number;
  usageComplete: boolean;
  toolCalls: number;
  repositoryOperations: number;
  registryOperations: number;
  toolCallsByTool: Record<string, number>;
  repeatedSearches: number;
  repeatedReads: number;
  overlappingReads: number;
  rejectedVerifications: number;
  filesRead: string[];
  filesMatched: string[];
  linesSupplied: number;
  directoryLists: number;
  scopedSearches: number;
  repositoryWideSearches: number;
  truncatedSearches: number;
  cappedSearches: number;
  searchFilesExamined: number;
  searchDurationMs: number;
  repositoryFiles: number;
  mapBuildMs: number;
  sourceOpens: number;
  sourceCacheHits: number;
  sourceCacheMisses: number;
  reusedSearchResults: number;
  cachedSourceFiles: number;
  cachedSourceBytes: number;
  snapshotInvalidations: number;
  searchResultChars: number;
  readResultChars: number;
  directoryResultChars: number;
  registryResultChars: number;
  crossInvestigation: CrossInvestigationRetrieval;
};

export type ExplorationMetrics = {
  question: string;
  wallDurationMs: number;
  classification: InvestigationMetrics;
  investigations: InvestigationRecord[];
  totals: ExplorationTotals;
};

export function aggregateExploration(input: {
  question: string;
  wallDurationMs: number;
  classification: InvestigationMetrics;
  intents: OrchestratedIntent[];
}): ExplorationMetrics {
  const investigations = input.intents.map(recordIntent);
  const measured = [input.classification, ...investigations.flatMap((item) => (item.metrics ? [item.metrics] : []))];
  const filesRead = new Set<string>();
  const filesMatched = new Set<string>();
  const toolCallsByTool: Record<string, number> = {};
  const totals: ExplorationTotals = {
    wallDurationMs: Math.round(input.wallDurationMs),
    investigationDurationMs: 0,
    llmRequests: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    maxInputTokens: 0,
    estimatedCostUsd: 0,
    usageComplete: true,
    toolCalls: 0,
    repositoryOperations: 0,
    registryOperations: 0,
    toolCallsByTool,
    repeatedSearches: 0,
    repeatedReads: 0,
    overlappingReads: 0,
    rejectedVerifications: 0,
    filesRead: [],
    filesMatched: [],
    linesSupplied: 0,
    directoryLists: 0,
    scopedSearches: 0,
    repositoryWideSearches: 0,
    truncatedSearches: 0,
    cappedSearches: 0,
    searchFilesExamined: 0,
    searchDurationMs: 0,
    repositoryFiles: 0,
    mapBuildMs: 0,
    sourceOpens: 0,
    sourceCacheHits: 0,
    sourceCacheMisses: 0,
    reusedSearchResults: 0,
    cachedSourceFiles: 0,
    cachedSourceBytes: 0,
    snapshotInvalidations: 0,
    searchResultChars: 0,
    readResultChars: 0,
    directoryResultChars: 0,
    registryResultChars: 0,
    crossInvestigation: crossInvestigationRetrieval(
      investigations.flatMap((item) => (item.metrics ? [item.metrics] : [])),
    ),
  };

  for (const metrics of measured) {
    totals.investigationDurationMs += metrics.durationMs;
    totals.llmRequests += metrics.llmRequests;
    totals.inputTokens += metrics.inputTokens;
    totals.cachedInputTokens += metrics.cachedInputTokens;
    totals.cacheWriteTokens += metrics.cacheWriteTokens;
    totals.outputTokens += metrics.outputTokens;
    totals.reasoningTokens += metrics.reasoningTokens;
    totals.totalTokens += metrics.totalTokens;
    totals.maxInputTokens = Math.max(totals.maxInputTokens, metrics.maxInputTokens);
    totals.estimatedCostUsd += metrics.estimatedCostUsd;
    totals.usageComplete &&= metrics.usageComplete;
    totals.toolCalls += metrics.toolCalls;
    totals.repositoryOperations += metrics.repositoryOperations;
    totals.registryOperations += metrics.registryOperations;
    totals.repeatedSearches += metrics.repeatedSearches;
    totals.repeatedReads += metrics.repeatedReads;
    totals.overlappingReads += metrics.overlappingReads;
    totals.rejectedVerifications += metrics.rejectedVerifications;
    totals.linesSupplied += metrics.uniqueLinesSupplied;
    totals.directoryLists += metrics.directoryLists;
    totals.scopedSearches += metrics.scopedSearches;
    totals.repositoryWideSearches += metrics.repositoryWideSearches;
    totals.truncatedSearches += metrics.truncatedSearches;
    totals.cappedSearches += metrics.cappedSearches;
    totals.searchFilesExamined += metrics.searchFilesExamined;
    totals.searchDurationMs += metrics.searchDurationMs;
    totals.repositoryFiles = Math.max(totals.repositoryFiles, metrics.repositoryFiles);
    totals.mapBuildMs = Math.max(totals.mapBuildMs, metrics.mapBuildMs);
    totals.sourceOpens += metrics.sourceOpens;
    totals.sourceCacheHits += metrics.sourceCacheHits;
    totals.sourceCacheMisses += metrics.sourceCacheMisses;
    totals.reusedSearchResults += metrics.reusedSearchResults;
    totals.cachedSourceFiles = Math.max(totals.cachedSourceFiles, metrics.cachedSourceFiles);
    totals.cachedSourceBytes = Math.max(totals.cachedSourceBytes, metrics.cachedSourceBytes);
    totals.snapshotInvalidations = Math.max(totals.snapshotInvalidations, metrics.snapshotInvalidations);
    totals.searchResultChars += metrics.searchResultChars;
    totals.readResultChars += metrics.readResultChars;
    totals.directoryResultChars += metrics.directoryResultChars;
    totals.registryResultChars += metrics.registryResultChars;
    for (const [name, count] of Object.entries(metrics.toolCallsByTool)) {
      toolCallsByTool[name] = (toolCallsByTool[name] ?? 0) + count;
    }
    for (const path of metrics.filesRead) filesRead.add(path);
    for (const path of metrics.filesMatched) filesMatched.add(path);
  }

  totals.estimatedCostUsd = roundUsd(totals.estimatedCostUsd);
  totals.filesRead = [...filesRead].sort();
  totals.filesMatched = [...filesMatched].sort();

  return {
    question: input.question,
    wallDurationMs: totals.wallDurationMs,
    classification: input.classification,
    investigations,
    totals,
  };
}

// Counts retrieval that repeats work already done by an earlier investigation of the same question.
// Order is classifier order. Repeats inside one investigation stay on that investigation's metrics.
export function crossInvestigationRetrieval(groups: Array<{ searchKeywords: string[]; readRanges: ReadRange[] }>): CrossInvestigationRetrieval {
  const seenKeywords = new Set<string>();
  const seenRanges: ReadRange[] = [];
  const result = { repeatedSearches: 0, repeatedReads: 0, overlappingReads: 0 };

  for (const group of groups) {
    for (const keyword of group.searchKeywords) {
      if (seenKeywords.has(keyword)) result.repeatedSearches += 1;
    }
    for (const keyword of group.searchKeywords) seenKeywords.add(keyword);

    for (const range of group.readRanges) {
      const exact = seenRanges.some(
        (item) => item.path === range.path && item.startLine === range.startLine && item.endLine === range.endLine,
      );
      const overlap = seenRanges.some(
        (item) => item.path === range.path && item.startLine <= range.endLine && range.startLine <= item.endLine,
      );
      if (exact) result.repeatedReads += 1;
      else if (overlap) result.overlappingReads += 1;
    }
    seenRanges.push(...group.readRanges);
  }

  return result;
}

function recordIntent(intent: OrchestratedIntent): InvestigationRecord {
  if (intent.outcome.status === "skipped") {
    return {
      id: intent.id,
      category: intent.category,
      question: intent.question,
      status: "skipped",
      metrics: null,
      skipReason: intent.outcome.reason,
    };
  }
  return {
    id: intent.id,
    category: intent.category,
    question: intent.question,
    status: intent.outcome.status,
    metrics: intent.outcome.metrics,
  };
}

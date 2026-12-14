import { estimateUsageCost, roundUsd, usageFromApi, type ApiUsage } from "./prices.ts";

export type Workflow =
  | "classification"
  | "feature_inventory"
  | "capability_check"
  | "feature_explanation";

export type InvestigationOutcome = "completed" | "failed" | "budget_exhausted";

export type ReadRange = {
  path: string;
  startLine: number;
  endLine: number;
};

export type InvestigationMetrics = {
  workflow: Workflow;
  question: string;
  outcome: InvestigationOutcome;
  outcomeDetail?: string;
  durationMs: number;
  llmRequests: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  maxInputTokens: number;
  usageComplete: boolean;
  estimatedCostUsd: number;
  toolCalls: number;
  toolCallsByTool: Record<string, number>;
  repositoryOperations: number;
  registryOperations: number;
  repeatedSearches: number;
  repeatedReads: number;
  overlappingReads: number;
  rejectedVerifications: number;
  validationAttempts: number;
  filesRead: string[];
  filesMatched: string[];
  uniqueLinesSupplied: number;
  searchKeywords: string[];
  readRanges: ReadRange[];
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
  requestInputTokens: number[];
  budgetScope?: "question" | "investigation";
  budgetLimit?: string;
  budgetOvershoot?: boolean;
  configuredBudget?: {
    investigation: { toolCalls: number; llmRequests: number; durationMs: number };
    question: {
      toolCalls: number;
      llmRequests: number;
      inputTokens: number;
      maxRequestInputTokens: number;
      costUsd: number;
      durationMs: number;
      maxConcurrent: number;
    };
  };
};

const repositoryTools = new Set(["search_files", "read_file", "list_directory"]);
const registryTools = new Set(["record_feature", "verify_feature"]);

export function createTrace(
  workflow: Workflow,
  question: string,
  clock: () => number = () => performance.now(),
): InvestigationTrace {
  return new InvestigationTrace(workflow, question, clock);
}

export class InvestigationTrace {
  private readonly started: number;
  private finished: InvestigationMetrics | undefined;
  private outcomeDetail: string | undefined;
  private llmRequests = 0;
  private inputTokens = 0;
  private cachedInputTokens = 0;
  private cacheWriteTokens = 0;
  private outputTokens = 0;
  private reasoningTokens = 0;
  private totalTokens = 0;
  private maxInputTokens = 0;
  private usageComplete = true;
  private costUsd = 0;
  private toolCalls = 0;
  private readonly toolCallsByTool: Record<string, number> = {};
  private repositoryOperations = 0;
  private registryOperations = 0;
  private readonly searchCounts = new Map<string, number>();
  private readonly searchKeywords: string[] = [];
  private repeatedSearches = 0;
  private readonly ranges = new Map<string, ReadRange[]>();
  private readonly readRanges: ReadRange[] = [];
  private repeatedReads = 0;
  private overlappingReads = 0;
  private rejectedVerifications = 0;
  private validationAttempts = 0;
  private readonly filesRead = new Set<string>();
  private readonly filesMatched = new Set<string>();
  private readonly lines = new Set<string>();
  private directoryLists = 0;
  private scopedSearches = 0;
  private repositoryWideSearches = 0;
  private truncatedSearches = 0;
  private cappedSearches = 0;
  private searchFilesExamined = 0;
  private searchDurationMs = 0;
  private repositoryFiles = 0;
  private mapBuildMs = 0;
  private sourceOpens = 0;
  private sourceCacheHits = 0;
  private sourceCacheMisses = 0;
  private reusedSearchResults = 0;
  private cachedSourceFiles = 0;
  private cachedSourceBytes = 0;
  private snapshotInvalidations = 0;
  private searchResultChars = 0;
  private readResultChars = 0;
  private directoryResultChars = 0;
  private registryResultChars = 0;
  private readonly requestInputTokens: number[] = [];
  private budgetScope: "question" | "investigation" | undefined;
  private budgetLimit: string | undefined;
  private budgetOvershoot = false;
  private configuredBudget: InvestigationMetrics["configuredBudget"];

  constructor(
    private readonly workflow: Workflow,
    private readonly question: string,
    private readonly clock: () => number,
  ) {
    this.started = clock();
  }

  addResponse(response: { usage?: ApiUsage | null }): void {
    this.llmRequests += 1;
    const usage = usageFromApi(response.usage);
    if (!usage) {
      this.usageComplete = false;
      return;
    }
    this.inputTokens += usage.inputTokens;
    this.cachedInputTokens += usage.cachedInputTokens;
    this.cacheWriteTokens += usage.cacheWriteTokens;
    this.outputTokens += usage.outputTokens;
    this.reasoningTokens += usage.reasoningTokens;
    this.totalTokens += usage.totalTokens;
    this.maxInputTokens = Math.max(this.maxInputTokens, usage.inputTokens);
    this.requestInputTokens.push(usage.inputTokens);
    this.costUsd += estimateUsageCost(usage);
  }

  addTool(name: string): void {
    this.toolCalls += 1;
    this.toolCallsByTool[name] = (this.toolCallsByTool[name] ?? 0) + 1;
    if (repositoryTools.has(name)) this.repositoryOperations += 1;
    else if (registryTools.has(name)) this.registryOperations += 1;
  }

  noteSearch(keyword: string): void {
    const normalized = keyword.trim();
    if ((this.searchCounts.get(normalized) ?? 0) > 0) this.repeatedSearches += 1;
    this.searchCounts.set(normalized, (this.searchCounts.get(normalized) ?? 0) + 1);
    this.searchKeywords.push(normalized);
  }

  noteSearchMatches(paths: string[]): void {
    for (const path of paths) this.filesMatched.add(path);
  }

  noteDirectoryList(): void {
    this.directoryLists += 1;
  }

  noteRepositoryMap(repositoryFiles: number, mapBuildMs: number): void {
    this.repositoryFiles = Math.max(this.repositoryFiles, repositoryFiles);
    this.mapBuildMs = Math.max(this.mapBuildMs, mapBuildMs);
  }

  noteSearchStats(stats: {
    scoped: boolean;
    truncated: boolean;
    capped: boolean;
    filesExamined: number;
    durationMs: number;
    repositoryFiles: number;
    mapBuildMs: number;
    sourceOpens: number;
    sourceCacheHits: number;
    sourceCacheMisses: number;
    resultReused: boolean;
    cachedSourceFiles: number;
    cachedSourceBytes: number;
    snapshotInvalidations: number;
  }): void {
    if (stats.scoped) this.scopedSearches += 1;
    else this.repositoryWideSearches += 1;
    if (stats.truncated) this.truncatedSearches += 1;
    if (stats.capped) this.cappedSearches += 1;
    this.searchFilesExamined += stats.filesExamined;
    this.searchDurationMs += stats.durationMs;
    this.noteRepositoryMap(stats.repositoryFiles, stats.mapBuildMs);
    this.noteRetrieval(stats);
    if (stats.resultReused) this.reusedSearchResults += 1;
  }

  noteBudgetConfig(config: NonNullable<InvestigationMetrics["configuredBudget"]>): void {
    this.configuredBudget = config;
  }

  noteBudgetStop(stop: { scope: "question" | "investigation"; limit: string; overshoot: boolean }): void {
    this.budgetScope = stop.scope;
    this.budgetLimit = stop.limit;
    this.budgetOvershoot = stop.overshoot;
  }

  noteToolOutput(name: string, output: string): void {
    const chars = output.length;
    if (name === "search_files") this.searchResultChars += chars;
    else if (name === "read_file") this.readResultChars += chars;
    else if (name === "list_directory") this.directoryResultChars += chars;
    else if (name === "record_feature" || name === "verify_feature") this.registryResultChars += chars;
  }

  noteSourceRead(access: "hit" | "miss" | "direct"): void {
    if (access === "hit") this.sourceCacheHits += 1;
    else this.sourceOpens += 1;
    if (access === "miss") this.sourceCacheMisses += 1;
  }

  private noteRetrieval(stats: {
    sourceOpens: number;
    sourceCacheHits: number;
    sourceCacheMisses: number;
    cachedSourceFiles: number;
    cachedSourceBytes: number;
    snapshotInvalidations: number;
  }): void {
    this.sourceOpens += stats.sourceOpens;
    this.sourceCacheHits += stats.sourceCacheHits;
    this.sourceCacheMisses += stats.sourceCacheMisses;
    this.cachedSourceFiles = Math.max(this.cachedSourceFiles, stats.cachedSourceFiles);
    this.cachedSourceBytes = Math.max(this.cachedSourceBytes, stats.cachedSourceBytes);
    this.snapshotInvalidations = Math.max(this.snapshotInvalidations, stats.snapshotInvalidations);
  }

  noteRead(path: string, startLine: number, endLine: number, lineNumbers: number[]): void {
    const range = { path, startLine, endLine };
    const previous = this.ranges.get(path) ?? [];
    const exact = previous.some((item) => item.startLine === startLine && item.endLine === endLine);
    const overlap = previous.some((item) => item.startLine <= endLine && startLine <= item.endLine);
    if (exact) this.repeatedReads += 1;
    else if (overlap) this.overlappingReads += 1;
    previous.push(range);
    this.ranges.set(path, previous);
    this.readRanges.push(range);
    this.filesRead.add(path);
    for (const lineNumber of lineNumbers) this.lines.add(`${path}:${lineNumber}`);
  }

  noteRejectedVerification(): void {
    this.rejectedVerifications += 1;
  }

  setAttempts(attempts: number): void {
    this.validationAttempts = attempts;
  }

  setOutcomeDetail(detail: string): void {
    this.outcomeDetail = detail;
  }

  finish(outcome: InvestigationOutcome): InvestigationMetrics {
    if (this.finished) return this.finished;
    this.finished = {
      workflow: this.workflow,
      question: this.question,
      outcome,
      ...(this.outcomeDetail === undefined ? {} : { outcomeDetail: this.outcomeDetail }),
      durationMs: Math.round(this.clock() - this.started),
      llmRequests: this.llmRequests,
      inputTokens: this.inputTokens,
      cachedInputTokens: this.cachedInputTokens,
      cacheWriteTokens: this.cacheWriteTokens,
      outputTokens: this.outputTokens,
      reasoningTokens: this.reasoningTokens,
      totalTokens: this.totalTokens,
      maxInputTokens: this.maxInputTokens,
      usageComplete: this.usageComplete,
      estimatedCostUsd: roundUsd(this.costUsd),
      toolCalls: this.toolCalls,
      toolCallsByTool: { ...this.toolCallsByTool },
      repositoryOperations: this.repositoryOperations,
      registryOperations: this.registryOperations,
      repeatedSearches: this.repeatedSearches,
      repeatedReads: this.repeatedReads,
      overlappingReads: this.overlappingReads,
      rejectedVerifications: this.rejectedVerifications,
      validationAttempts: this.validationAttempts,
      filesRead: [...this.filesRead].sort(),
      filesMatched: [...this.filesMatched].sort(),
      uniqueLinesSupplied: this.lines.size,
      searchKeywords: [...this.searchKeywords],
      readRanges: this.readRanges.map((range) => ({ ...range })),
      directoryLists: this.directoryLists,
      scopedSearches: this.scopedSearches,
      repositoryWideSearches: this.repositoryWideSearches,
      truncatedSearches: this.truncatedSearches,
      cappedSearches: this.cappedSearches,
      searchFilesExamined: this.searchFilesExamined,
      searchDurationMs: this.searchDurationMs,
      repositoryFiles: this.repositoryFiles,
      mapBuildMs: this.mapBuildMs,
      sourceOpens: this.sourceOpens,
      sourceCacheHits: this.sourceCacheHits,
      sourceCacheMisses: this.sourceCacheMisses,
      reusedSearchResults: this.reusedSearchResults,
      cachedSourceFiles: this.cachedSourceFiles,
      cachedSourceBytes: this.cachedSourceBytes,
      snapshotInvalidations: this.snapshotInvalidations,
      searchResultChars: this.searchResultChars,
      readResultChars: this.readResultChars,
      directoryResultChars: this.directoryResultChars,
      registryResultChars: this.registryResultChars,
      requestInputTokens: [...this.requestInputTokens],
      ...(this.configuredBudget === undefined ? {} : { configuredBudget: this.configuredBudget }),
      ...(this.budgetLimit === undefined
        ? {}
        : { budgetScope: this.budgetScope, budgetLimit: this.budgetLimit, budgetOvershoot: this.budgetOvershoot }),
    };
    return this.finished;
  }
}

export function metricsFromError(error: unknown): InvestigationMetrics | undefined {
  if (typeof error !== "object" || error === null || !("investigationMetrics" in error)) return undefined;
  const metrics = (error as { investigationMetrics: unknown }).investigationMetrics;
  if (typeof metrics !== "object" || metrics === null) return undefined;
  return metrics as InvestigationMetrics;
}

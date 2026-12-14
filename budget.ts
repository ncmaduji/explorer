import { estimateUsageCost, usageFromApi, type ApiUsage, type TokenUsage } from "./metrics/prices.ts";
import type { InvestigationTrace, Workflow } from "./metrics/investigationTrace.ts";

export type InvestigationBudgetLimits = {
  toolCalls: number;
  llmRequests: number;
  durationMs: number;
};

export type QuestionBudgetLimits = {
  toolCalls: number;
  llmRequests: number;
  inputTokens: number;
  maxRequestInputTokens: number;
  costUsd: number;
  durationMs: number;
  maxConcurrent: number;
};

export type BudgetConfig = {
  question: QuestionBudgetLimits;
  investigation: Record<Workflow, InvestigationBudgetLimits>;
};

// Defaults sit above the largest successful Lookup, Nest, and long-trace runs.
// Tool calls and model requests are refused before they start.
// Token, cost, and request-size limits are checked after a response, so that
// response can cross the limit. A duration limit is checked before the next
// operation. Aborting an in-flight request does not guarantee the provider
// will not bill it.
export const defaultBudgetConfig: BudgetConfig = {
  question: {
    toolCalls: 400,
    llmRequests: 100,
    inputTokens: 2_000_000,
    maxRequestInputTokens: 120_000,
    costUsd: 2,
    durationMs: 600_000,
    maxConcurrent: 4,
  },
  investigation: {
    classification: { toolCalls: 0, llmRequests: 2, durationMs: 60_000 },
    feature_inventory: { toolCalls: 180, llmRequests: 40, durationMs: 240_000 },
    capability_check: { toolCalls: 80, llmRequests: 24, durationMs: 180_000 },
    feature_explanation: { toolCalls: 120, llmRequests: 30, durationMs: 240_000 },
  },
};

export class BudgetStop extends Error {
  readonly scope: "question" | "investigation";
  readonly limit: string;
  readonly overshoot: boolean;

  constructor(scope: "question" | "investigation", limit: string, overshoot: boolean) {
    super(`Investigation stopped: ${scope} ${limit} budget exhausted`);
    this.name = "BudgetStop";
    this.scope = scope;
    this.limit = limit;
    this.overshoot = overshoot;
  }
}

export function budgetConfig(env: NodeJS.ProcessEnv = process.env): BudgetConfig {
  const raw = env.EXPLORER_BUDGET?.trim();
  if (!raw) return defaultBudgetConfig;
  const parsed: unknown = JSON.parse(raw);
  return mergeConfig(defaultBudgetConfig, parsed);
}

export class QuestionBudget {
  private toolCalls = 0;
  private llmRequests = 0;
  private inputTokens = 0;
  private costUsd = 0;
  private inflight = 0;
  private readonly waiters: Array<() => void> = [];
  private readonly started = performance.now();
  private readonly controller = new AbortController();
  private readonly timer: ReturnType<typeof setTimeout>;

  constructor(readonly config: BudgetConfig = budgetConfig()) {
    this.timer = setTimeout(() => this.controller.abort(), this.config.question.durationMs);
    this.timer.unref?.();
  }

  dispose(): void {
    clearTimeout(this.timer);
  }

  lease(workflow: Workflow): InvestigationLease {
    return new InvestigationLease(this, workflow);
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  snapshot(): { toolCalls: number; llmRequests: number; inputTokens: number; costUsd: number } {
    return {
      toolCalls: this.toolCalls,
      llmRequests: this.llmRequests,
      inputTokens: this.inputTokens,
      costUsd: this.costUsd,
    };
  }

  async enter(): Promise<void> {
    if (this.inflight >= this.config.question.maxConcurrent) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
      return;
    }
    this.inflight += 1;
  }

  leave(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.inflight -= 1;
  }

  takeTool(investigationUsed: number, investigationLimit: number): void {
    this.assertQuestionDuration();
    if (investigationUsed + 1 > investigationLimit) {
      throw new BudgetStop("investigation", "toolCalls", false);
    }
    if (this.toolCalls + 1 > this.config.question.toolCalls) {
      throw new BudgetStop("question", "toolCalls", false);
    }
    this.toolCalls += 1;
  }

  takeLlm(investigationUsed: number, investigationLimit: number): void {
    this.assertQuestionDuration();
    if (investigationUsed + 1 > investigationLimit) {
      throw new BudgetStop("investigation", "llmRequests", false);
    }
    if (this.llmRequests + 1 > this.config.question.llmRequests) {
      throw new BudgetStop("question", "llmRequests", false);
    }
    this.llmRequests += 1;
  }

  recordUsage(usage: TokenUsage | undefined): BudgetStop | undefined {
    if (usage) {
      this.inputTokens += usage.inputTokens;
      this.costUsd += estimateUsageCost(usage);
      if (usage.inputTokens > this.config.question.maxRequestInputTokens) {
        return new BudgetStop("question", "maxRequestInputTokens", true);
      }
    }
    if (this.inputTokens > this.config.question.inputTokens) {
      return new BudgetStop("question", "inputTokens", true);
    }
    if (this.costUsd > this.config.question.costUsd) {
      return new BudgetStop("question", "costUsd", true);
    }
    return undefined;
  }

  private assertQuestionDuration(): void {
    if (this.controller.signal.aborted || performance.now() - this.started > this.config.question.durationMs) {
      throw new BudgetStop("question", "durationMs", false);
    }
  }
}

export class InvestigationLease {
  private toolCalls = 0;
  private llmRequests = 0;
  private readonly started = performance.now();
  private readonly limits: InvestigationBudgetLimits;

  constructor(
    private readonly question: QuestionBudget,
    readonly workflow: Workflow,
  ) {
    this.limits = question.config.investigation[workflow];
  }

  bind(trace: InvestigationTrace): void {
    trace.noteBudgetConfig({
      investigation: this.limits,
      question: this.question.config.question,
    });
  }

  beforeTool(): void {
    this.assertDuration();
    this.question.takeTool(this.toolCalls, this.limits.toolCalls);
    this.toolCalls += 1;
  }

  beforeLlm(): AbortSignal {
    this.assertDuration();
    this.question.takeLlm(this.llmRequests, this.limits.llmRequests);
    this.llmRequests += 1;
    const remaining = Math.min(
      2_147_483_647,
      Math.max(1, Math.floor(this.limits.durationMs - (performance.now() - this.started))),
    );
    return AbortSignal.any([this.question.signal, AbortSignal.timeout(remaining)]);
  }

  afterResponse(usage: TokenUsage | undefined): void {
    const stop = this.question.recordUsage(usage);
    if (stop) throw stop;
  }

  translateAbort(signal: AbortSignal, error: unknown): unknown {
    if (!(signal.aborted || isAbortError(error))) return error;
    if (this.question.signal.aborted) return new BudgetStop("question", "durationMs", true);
    return new BudgetStop("investigation", "durationMs", true);
  }

  private assertDuration(): void {
    if (performance.now() - this.started > this.limits.durationMs) {
      throw new BudgetStop("investigation", "durationMs", false);
    }
  }
}

export async function callModel<T extends { usage?: ApiUsage | null }>(
  lease: InvestigationLease,
  trace: InvestigationTrace,
  call: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const signal = lease.beforeLlm();
  let response: T;
  try {
    response = await call(signal);
  } catch (error) {
    throw lease.translateAbort(signal, error);
  }
  trace.addResponse(response);
  lease.afterResponse(usageFromApi(response.usage));
  return response;
}

export function budgetText(stop: BudgetStop, kind: "capability" | "explanation" | "inventory"): string {
  const owner = stop.scope === "question" ? "the question's" : "this investigation's";
  const overshoot = stop.overshoot ? " The operation already in flight crossed the limit." : "";
  if (kind === "capability") {
    return `I stopped before reaching a conclusion because ${owner} ${limitName(stop.limit)} was exhausted.${overshoot} This is not a finding that the capability is unsupported.`;
  }
  if (kind === "explanation") {
    return `I stopped before this explanation was complete because ${owner} ${limitName(stop.limit)} was exhausted.${overshoot} No explanation was accepted.`;
  }
  return `This inventory is incomplete because ${owner} ${limitName(stop.limit)} was exhausted.${overshoot} Features already verified stay listed. Unverified candidates stay unverified, and anything not listed was not established.`;
}

function limitName(limit: string): string {
  if (limit === "toolCalls") return "tool-call budget";
  if (limit === "llmRequests") return "model-request budget";
  if (limit === "inputTokens") return "input-token budget";
  if (limit === "maxRequestInputTokens") return "request-size budget";
  if (limit === "costUsd") return "estimated-cost budget";
  return "time budget";
}

function mergeConfig(base: BudgetConfig, override: unknown): BudgetConfig {
  if (typeof override !== "object" || override === null) return base;
  const record = override as {
    question?: Partial<QuestionBudgetLimits>;
    investigation?: Partial<Record<Workflow, Partial<InvestigationBudgetLimits>>>;
  };
  return {
    question: { ...base.question, ...clean(record.question) },
    investigation: {
      classification: { ...base.investigation.classification, ...clean(record.investigation?.classification) },
      feature_inventory: { ...base.investigation.feature_inventory, ...clean(record.investigation?.feature_inventory) },
      capability_check: { ...base.investigation.capability_check, ...clean(record.investigation?.capability_check) },
      feature_explanation: {
        ...base.investigation.feature_explanation,
        ...clean(record.investigation?.feature_explanation),
      },
    },
  };
}

function clean<T extends Record<string, number>>(value: Partial<T> | undefined): Partial<T> {
  if (!value) return {};
  const next: Partial<T> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "number" && Number.isFinite(item)) next[key as keyof T] = item as T[keyof T];
  }
  return next;
}

function isAbortError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("name" in error)) return false;
  const name = String((error as { name: unknown }).name);
  return name === "AbortError" || name === "TimeoutError" || name === "APIUserAbortError";
}

import { createTrace } from "./metrics/investigationTrace.ts";
import type { InvestigationMetrics } from "./metrics/investigationTrace.ts";
import type { CapabilityInvestigationRun } from "./investigateCapability.ts";
import { investigateCapability } from "./investigateCapability.ts";
import type { ExplanationInvestigationRun } from "./investigateFeatureExplanation.ts";
import { investigateFeatureExplanation } from "./investigateFeatureExplanation.ts";
import type { InventoryInvestigationRun } from "./investigateInventory.ts";
import { investigateInventory } from "./investigateInventory.ts";
import type { ClassifiedIntent } from "./classifyIntent.ts";
import { type InvestigationLease, QuestionBudget } from "./budget.ts";
import OpenAI from "openai";

export type SkippedInvestigation = {
  status: "skipped";
  reason: "capability_unsupported";
  capabilityIntentId: string;
};

export type DependencyWarning = {
  intentId: string;
  message: string;
};

export type OrchestratedIntent =
  | {
      id: string;
      category: "capability_check";
      question: string;
      outcome: CapabilityInvestigationRun;
    }
  | {
      id: string;
      category: "feature_explanation";
      question: string;
      outcome: ExplanationInvestigationRun | SkippedInvestigation;
    }
  | {
      id: string;
      category: "feature_inventory";
      question: string;
      outcome: InventoryInvestigationRun;
    };

export type OrchestrationResult = {
  originalQuestion: string;
  intents: OrchestratedIntent[];
  warnings: DependencyWarning[];
};

export type InvestigationRunners = {
  capability: (question: string, lease?: InvestigationLease) => Promise<CapabilityInvestigationRun>;
  explanation: (question: string, lease?: InvestigationLease) => Promise<ExplanationInvestigationRun>;
  inventory: (question: string, lease?: InvestigationLease) => Promise<InventoryInvestigationRun>;
};

const defaultRunners: InvestigationRunners = {
  capability: (question, lease) => investigateCapability(question, new OpenAI(), lease),
  explanation: (question, lease) => investigateFeatureExplanation(question, new OpenAI(), lease),
  inventory: (question, lease) => investigateInventory(question, new OpenAI(), lease),
};

// Runs classified intents. Each investigation keeps its own conversation and read history.
export async function orchestrateInvestigation(
  question: string,
  intents: ClassifiedIntent[],
  runners: InvestigationRunners = defaultRunners,
  budget: QuestionBudget = new QuestionBudget(),
): Promise<OrchestrationResult> {
  const warnings: DependencyWarning[] = [];
  const targets = intents.map((intent, index) => dependencyTarget(intents, index, warnings));
  const runs: Array<Promise<OrchestratedIntent> | undefined> = [];

  function start(index: number): Promise<OrchestratedIntent> {
    const existing = runs[index];
    if (existing) return existing;
    const run = execute(index).catch((error: unknown) => failedIntent(intents[index], index, error));
    runs[index] = run;
    return run;
  }

  async function execute(index: number): Promise<OrchestratedIntent> {
    const intent = intents[index];
    const target = targets[index];
    if (intent.category === "feature_explanation" && target !== undefined) {
      const capability = await start(target);
      if (isUnsupported(capability)) {
        return {
          id: intentId(index),
          category: "feature_explanation",
          question: intent.question,
          outcome: {
            status: "skipped",
            reason: "capability_unsupported",
            capabilityIntentId: intentId(target),
          },
        };
      }
    }
    await budget.enter();
    try {
      return await runIntent(intent, index, runners, budget);
    } finally {
      budget.leave();
    }
  }

  const settled = await Promise.allSettled(intents.map((_, index) => start(index)));
  return {
    originalQuestion: question,
    intents: settled.map((item, index) =>
      item.status === "fulfilled" ? item.value : failedIntent(intents[index], index, item.reason),
    ),
    warnings,
  };
}

function dependencyTarget(
  intents: ClassifiedIntent[],
  index: number,
  warnings: DependencyWarning[],
): number | undefined {
  const dependsOn = intents[index].dependsOn;
  if (dependsOn === undefined) return undefined;

  const reason = invalidDependency(intents, index, dependsOn);
  if (reason === undefined) return dependsOn;

  warnings.push({ intentId: intentId(index), message: reason });
  return undefined;
}

function invalidDependency(
  intents: ClassifiedIntent[],
  index: number,
  dependsOn: number,
): string | undefined {
  const id = intentId(index);
  if (!Number.isInteger(dependsOn)) {
    return `${id} has a dependsOn value that is not an integer index. The dependency was ignored.`;
  }
  if (dependsOn < 0 || dependsOn >= intents.length) {
    return `${id} dependsOn ${dependsOn}, which is outside the intent list. The dependency was ignored.`;
  }
  if (intents[index].category !== "feature_explanation") {
    return `${id} is a ${intents[index].category} and cannot depend on another intent. The dependency was ignored.`;
  }
  if (intents[dependsOn].category !== "capability_check") {
    return `${id} depends on ${intentId(dependsOn)}, which is a ${intents[dependsOn].category}. Only a capability check can be a dependency target. The dependency was ignored.`;
  }
  return undefined;
}

function isUnsupported(intent: OrchestratedIntent): boolean {
  return (
    intent.category === "capability_check" &&
    intent.outcome.status === "completed" &&
    intent.outcome.finding.verdict === "unsupported"
  );
}

async function runIntent(
  intent: ClassifiedIntent,
  index: number,
  runners: InvestigationRunners,
  budget: QuestionBudget,
): Promise<OrchestratedIntent> {
  const id = intentId(index);
  if (intent.category === "capability_check") {
    return {
      id,
      category: intent.category,
      question: intent.question,
      outcome: await runners.capability(intent.question, budget.lease("capability_check")),
    };
  }
  if (intent.category === "feature_explanation") {
    return {
      id,
      category: intent.category,
      question: intent.question,
      outcome: await runners.explanation(intent.question, budget.lease("feature_explanation")),
    };
  }
  return {
    id,
    category: "feature_inventory",
    question: intent.question,
    outcome: await runners.inventory(intent.question, budget.lease("feature_inventory")),
  };
}

function failedIntent(intent: ClassifiedIntent, index: number, error: unknown): OrchestratedIntent {
  const message = error instanceof Error ? error.message : "The investigation failed unexpectedly.";
  const id = intentId(index);
  if (intent.category === "capability_check") {
    return {
      id,
      category: "capability_check",
      question: intent.question,
      outcome: {
        status: "failed",
        question: intent.question,
        errors: [{ rule: "unexpected", message }],
        toolCalls: 0,
        searches: 0,
        reads: 0,
        attempts: 0,
        metrics: failureMetrics("capability_check", intent.question, message),
      },
    };
  }
  if (intent.category === "feature_explanation") {
    return {
      id,
      category: "feature_explanation",
      question: intent.question,
      outcome: {
        status: "failed",
        question: intent.question,
        errors: [{ rule: "unexpected", message }],
        toolCalls: 0,
        searches: 0,
        reads: 0,
        attempts: 0,
        metrics: failureMetrics("feature_explanation", intent.question, message),
      },
    };
  }
  return {
    id,
    category: "feature_inventory",
    question: intent.question,
    outcome: {
      status: "failed",
      message,
      toolCalls: 0,
      searches: 0,
      reads: 0,
      metrics: failureMetrics("feature_inventory", intent.question, message),
    },
  };
}

function failureMetrics(
  workflow: "capability_check" | "feature_explanation" | "feature_inventory",
  question: string,
  message: string,
): InvestigationMetrics {
  const trace = createTrace(workflow, question);
  trace.setOutcomeDetail(message);
  return trace.finish("failed");
}

function intentId(index: number): string {
  return `intent-${index}`;
}

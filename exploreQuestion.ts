import { BudgetStop, QuestionBudget } from "./budget.ts";
import { classifyIntent, type IntentClassification } from "./classifyIntent.ts";
import OpenAI from "openai";
import { composeResponse } from "./composeResponse.ts";
import { aggregateExploration, type ExplorationMetrics } from "./metrics/aggregate.ts";
import { createTrace, metricsFromError } from "./metrics/investigationTrace.ts";
import {
  orchestrateInvestigation,
  type InvestigationRunners,
  type OrchestrationResult,
} from "./orchestrateInvestigation.ts";

const classificationFailure = "I couldn't classify this question. Please try again.";

export type ExplorerResult =
  | {
      status: "answered";
      classification: IntentClassification;
      orchestration: OrchestrationResult;
      answer: string;
      metrics: ExplorationMetrics;
    }
  | {
      status: "failed";
      stage: "classification";
      message: string;
      answer: string;
      metrics: ExplorationMetrics;
    };

// Classifies a question, runs the matching investigations, and renders the result.
export async function exploreQuestion(
  question: string,
  options?: {
    classify?: (question: string) => Promise<IntentClassification>;
    runners?: InvestigationRunners;
    budget?: QuestionBudget;
  },
): Promise<ExplorerResult> {
  const started = performance.now();
  const budget = options?.budget ?? new QuestionBudget();
  let classification: IntentClassification;
  try {
    classification = await (options?.classify ??
      ((text: string) => classifyIntent(text, new OpenAI(), budget.lease("classification"))))(question);
  } catch (error) {
    budget.dispose();
    if (error instanceof BudgetStop) {
      const recorded = metricsFromError(error);
      const trace = createTrace("classification", question);
      trace.noteBudgetStop(error);
      return {
        status: "failed",
        stage: "classification",
        message: error.message,
        answer: "I stopped before classifying this question because the investigation budget was exhausted.",
        metrics: aggregateExploration({
          question,
          wallDurationMs: performance.now() - started,
          classification: recorded ?? trace.finish("budget_exhausted"),
          intents: [],
        }),
      };
    }
    const message = error instanceof Error ? error.message : "Classification failed.";
    const trace = createTrace("classification", question);
    trace.setOutcomeDetail(message);
    const classificationMetrics = metricsFromError(error) ?? trace.finish("failed");
    return {
      status: "failed",
      stage: "classification",
      message,
      answer: classificationFailure,
      metrics: aggregateExploration({
        question,
        wallDurationMs: performance.now() - started,
        classification: classificationMetrics,
        intents: [],
      }),
    };
  }

  try {
  const orchestration = await orchestrateInvestigation(
    classification.originalQuestion,
    classification.intents,
    options?.runners,
    budget,
  );
  return {
    status: "answered",
    classification,
    orchestration,
    answer: composeResponse(orchestration),
    metrics: aggregateExploration({
      question: classification.originalQuestion,
      wallDurationMs: performance.now() - started,
      classification: classification.metrics,
      intents: orchestration.intents,
    }),
  };
  } finally {
    budget.dispose();
  }
}

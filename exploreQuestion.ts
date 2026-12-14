import { classifyIntent, type IntentClassification } from "./classifyIntent.ts";
import { composeResponse } from "./composeResponse.ts";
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
    }
  | {
      status: "failed";
      stage: "classification";
      message: string;
      answer: string;
    };

// Classifies a question, runs the matching investigations, and renders the result.
export async function exploreQuestion(
  question: string,
  options?: {
    classify?: (question: string) => Promise<IntentClassification>;
    runners?: InvestigationRunners;
  },
): Promise<ExplorerResult> {
  let classification: IntentClassification;
  try {
    classification = await (options?.classify ?? classifyIntent)(question);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Classification failed.";
    return { status: "failed", stage: "classification", message, answer: classificationFailure };
  }

  const orchestration = await orchestrateInvestigation(
    classification.originalQuestion,
    classification.intents,
    options?.runners,
  );
  return {
    status: "answered",
    classification,
    orchestration,
    answer: composeResponse(orchestration),
  };
}

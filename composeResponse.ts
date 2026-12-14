import { budgetText } from "./budget.ts";
import type { OrchestratedIntent, OrchestrationResult } from "./orchestrateInvestigation.ts";
import { renderCapabilityInvestigation } from "./renderCapability.ts";
import { renderFeatureExplanation } from "./renderFeatureExplanation.ts";
import { renderRegistry } from "./structuredAnswer.ts";

const failureMessage =
  "I couldn't complete the investigation successfully. Please try again.";

// Renders an orchestration result in classifier order. A skipped explanation is omitted.
export function composeResponse(result: OrchestrationResult): string {
  const visible = result.intents.filter((intent) => intent.outcome.status !== "skipped");
  if (visible.length === 0) return "";
  if (visible.length === 1) return section(result.originalQuestion, visible[0]);
  return [`**${result.originalQuestion}**`, ...visible.map((intent) => section(intent.question, intent))].join(
    "\n\n",
  );
}

function section(question: string, intent: OrchestratedIntent): string {
  return `**${question}**\n\n${renderOutcome(intent)}`;
}

function renderOutcome(intent: OrchestratedIntent): string {
  if (intent.category === "capability_check") return renderCapabilityInvestigation(intent.outcome);
  if (intent.category === "feature_explanation") {
    if (intent.outcome.status === "skipped") return "";
    return renderFeatureExplanation(intent.outcome, { heading: false });
  }
  if (intent.outcome.status === "failed") return failureMessage;
  if (intent.outcome.status === "budget_exhausted") {
    return `${renderRegistry(intent.outcome.registry)}\n\n${budgetText(intent.outcome.stop, "inventory")}`;
  }
  return renderRegistry(intent.outcome.registry);
}

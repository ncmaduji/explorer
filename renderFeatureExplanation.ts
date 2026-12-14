import type { ExplanationClaim } from "./featureExplanation.ts";
import { budgetText } from "./budget.ts";
import type { ExplanationInvestigationRun } from "./investigateFeatureExplanation.ts";
import type { Citation } from "./read/validateCitation.ts";

const failureMessage =
  "I couldn't complete the investigation successfully. Please try again.";

// Renders a completed explanation from its stored claims. A failed investigation stays a failure message.
export function renderFeatureExplanation(
  result: ExplanationInvestigationRun,
  options?: { heading?: boolean },
): string {
  if (result.status === "budget_exhausted") return budgetText(result.stop, "explanation");
  if (result.status === "failed") return failureMessage;

  const claims = result.explanation.claims;
  const body =
    claims.length === 1
      ? renderSingle(claims[0])
      : claims.map((claim, index) => renderNumbered(claim, index + 1)).join("\n");
  if (options?.heading === false) return body;
  return `**${result.question}**\n\n${body}`;
}

function renderSingle(claim: ExplanationClaim): string {
  if (claim.status === "unverified") return unverifiedText(claim);
  return `${claim.text.trim()}\n\n${formatCitations(claim.citations)}`;
}

function renderNumbered(claim: ExplanationClaim, number: number): string {
  if (claim.status === "unverified") return `${number}. ${unverifiedText(claim)}`;
  return `${number}. ${claim.text.trim()}\n\n   ${formatCitations(claim.citations)}`;
}

function unverifiedText(claim: Extract<ExplanationClaim, { status: "unverified" }>): string {
  return `I couldn't verify this. ${claim.text.trim()} ${claim.limitation.trim()}`;
}

function formatCitations(citations: Citation[]): string {
  return citations.map(formatSource).join(" \u00b7 ");
}

function formatSource(citation: Citation): string {
  const range =
    citation.startLine === citation.endLine
      ? `${citation.startLine}`
      : `${citation.startLine}\u2013${citation.endLine}`;
  return `${citation.path}:${range}`;
}

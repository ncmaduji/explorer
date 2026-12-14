import type { CapabilityInvestigation } from "./capabilityInvestigation.ts";
import type { Citation } from "./read/validateCitation.ts";
import { budgetText } from "./budget.ts";
import type { CapabilityInvestigationRun } from "./investigateCapability.ts";

const failureMessage =
  "I couldn't complete the investigation successfully. Please try again.";

// Renders a completed finding from its stored fields. A failed investigation stays a failure message.
export function renderCapabilityInvestigation(result: CapabilityInvestigationRun): string {
  if (result.status === "budget_exhausted") return budgetText(result.stop, "capability");
  if (result.status === "failed") return failureMessage;
  return renderFinding(result.finding);
}

function renderFinding(finding: CapabilityInvestigation): string {
  const detail = [finding.explanation.trim(), finding.limitation?.trim()]
    .filter((part) => part !== undefined && part !== "")
    .join(" ");
  const lines = [`**${opening(finding.verdict)}** ${detail}`];

  if (finding.citations.length === 0) return lines[0];

  lines.push("", "Source references", "");
  for (const citation of finding.citations) lines.push(formatSource(citation));
  return lines.join("\n");
}

function opening(verdict: CapabilityInvestigation["verdict"]): string {
  if (verdict === "supported") return "Yes.";
  if (verdict === "unsupported") return "No.";
  return "I couldn't determine this from the available evidence.";
}

function formatSource(citation: Citation): string {
  const range =
    citation.startLine === citation.endLine
      ? `${citation.startLine}`
      : `${citation.startLine}\u2013${citation.endLine}`;
  return `${citation.path}:${range}`;
}

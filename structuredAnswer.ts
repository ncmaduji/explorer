import type { Citation } from "./read/validateCitation.ts";
import type { FeatureRegistry } from "./registry.ts";

export type AnsweredCapability = {
  name: string;
  explanation: string;
  citations: Citation[];
};

export type StructuredAnswer = {
  verified: AnsweredCapability[];
  candidates: AnsweredCapability[];
};

export type AnswerRule =
  | "completeness"
  | "uniqueness"
  | "registration"
  | "status"
  | "citation"
  | "evidence";

export type AnswerIssue = {
  rule: AnswerRule;
  message: string;
  name?: string;
};

export type AnswerValidation = {
  ok: boolean;
  errors: AnswerIssue[];
};

export function renderStructuredAnswer(answer: StructuredAnswer): string {
  return [...answer.verified, ...answer.candidates]
    .map((entry) => {
      const citations = entry.citations.map((citation) => formatCitation(citation)).join("\n");
      return `${entry.name}\n${entry.explanation}\n${citations}`;
    })
    .join("\n\n");
}

// Checks a structured answer against the registry. ok is false when errors is non-empty.
export function validateStructuredAnswer(
  answer: StructuredAnswer,
  registry: FeatureRegistry,
): AnswerValidation {
  const errors: AnswerIssue[] = [];
  const byName = new Map(registry.features.map((feature) => [feature.name, feature]));
  const placed = [
    ...answer.verified.map((entry) => ({ entry, placement: "verified" as const })),
    ...answer.candidates.map((entry) => ({ entry, placement: "candidates" as const })),
  ];

  const counts = new Map<string, number>();
  for (const { entry } of placed) {
    counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1);
  }
  for (const [name, count] of counts) {
    if (count > 1) {
      errors.push({
        rule: "uniqueness",
        name,
        message: `"${name}" appears ${count} times. Use that name once.`,
      });
    }
  }

  for (const feature of registry.features) {
    if (feature.status !== "verified") continue;
    if (answer.verified.some((entry) => entry.name === feature.name)) continue;
    errors.push({
      rule: "completeness",
      name: feature.name,
      message: `Verified feature "${feature.name}" is missing from verified.`,
    });
  }

  for (const { entry, placement } of placed) {
    const feature = byName.get(entry.name);
    if (!feature) {
      errors.push({
        rule: "registration",
        name: entry.name,
        message: `"${entry.name}" is not in the registry. Remove it or record it first.`,
      });
      continue;
    }

    if (placement === "verified" && feature.status !== "verified") {
      errors.push({
        rule: "status",
        name: entry.name,
        message: `"${entry.name}" is a candidate. Move it from verified to candidates.`,
      });
    }
    if (placement === "candidates" && feature.status !== "candidate") {
      errors.push({
        rule: "status",
        name: entry.name,
        message: `"${entry.name}" is verified. Move it from candidates to verified.`,
      });
    }

    if (placement === "verified" && entry.citations.length === 0) {
      errors.push({
        rule: "evidence",
        name: entry.name,
        message: `Verified feature "${entry.name}" needs at least one of its stored citations.`,
      });
    }

    for (const citation of entry.citations) {
      const stored = feature.citations.some((item) => sameCitation(item, citation));
      if (stored) continue;
      errors.push({
        rule: "citation",
        name: entry.name,
        message: `${formatCitation(citation)} is not a stored citation for "${entry.name}". Use only citations saved for that feature.`,
      });
    }
  }

  return { ok: errors.length === 0, errors };
}

function sameCitation(left: Citation, right: Citation): boolean {
  return (
    left.path === right.path &&
    left.startLine === right.startLine &&
    left.endLine === right.endLine
  );
}

// Renders verified features from stored fields, then unverified candidates in their own section.
export function renderRegistry(registry: FeatureRegistry): string {
  const verified = registry.features.filter((feature) => feature.status === "verified");
  const candidates = registry.features.filter((feature) => feature.status === "candidate");
  const sections = [renderSection("Verified", verified)];
  if (candidates.length > 0) sections.push(renderSection("Unverified", candidates));
  return sections.join("\n\n");
}

function renderSection(title: string, features: FeatureRegistry["features"]): string {
  const body = features.map((feature) => renderFeature(feature)).join("\n\n");
  return body === "" ? title : `${title}\n\n${body}`;
}

function renderFeature(feature: FeatureRegistry["features"][number]): string {
  const lines = [feature.name, feature.capability];
  for (const citation of feature.citations) lines.push(formatCitation(citation));
  return lines.join("\n");
}

export function formatCitation(citation: Citation): string {
  const range =
    citation.startLine === citation.endLine
      ? `${citation.startLine}`
      : `${citation.startLine}-${citation.endLine}`;
  return `${citation.path}:${range}`;
}

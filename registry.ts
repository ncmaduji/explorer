import {
  validateCitation,
  type Citation,
  type CitationResult,
  type ReadLine,
} from "./read/validateCitation.ts";

export type CandidateFeature = {
  name: string;
  capability: string;
  status: "candidate";
  citations: Citation[];
};

export type VerifiedFeature = {
  name: string;
  capability: string;
  status: "verified";
  citations: [Citation, ...Citation[]];
};

export type DiscoveredFeature = CandidateFeature | VerifiedFeature;

export type FeatureRegistry = {
  features: DiscoveredFeature[];
};

export type RecordResult = {
  created: boolean;
  feature: DiscoveredFeature;
};

export type VerifyResult =
  | { ok: true; feature: VerifiedFeature }
  | {
      ok: false;
      reason: "unregistered" | "empty_citations" | "invalid_citations";
      feature?: DiscoveredFeature;
      results?: CitationResult[];
    };

export function createRegistry(): FeatureRegistry {
  return { features: [] };
}

// Adds a candidate. A second call with the same name leaves the stored feature in place.
export function recordFeature(
  registry: FeatureRegistry,
  input: { name: string; capability: string },
): RecordResult {
  const name = requiredText(input.name, "record_feature", "name");
  const capability = requiredText(input.capability, "record_feature", "capability");
  const existing = registry.features.find((feature) => feature.name === name);
  if (existing) return { created: false, feature: existing };

  const feature: CandidateFeature = {
    name,
    capability,
    status: "candidate",
    citations: [],
  };
  registry.features.push(feature);
  return { created: true, feature };
}

// Marks a recorded candidate verified when every citation passes validateCitation.
export async function verifyFeature(
  registry: FeatureRegistry,
  input: { name: string; citations: Citation[] },
  linesRead: ReadLine[],
): Promise<VerifyResult> {
  const name = requiredText(input.name, "verify_feature", "name");
  const feature = registry.features.find((item) => item.name === name);
  if (!feature) return { ok: false, reason: "unregistered" };

  if (input.citations.length === 0) {
    return { ok: false, reason: "empty_citations", feature };
  }

  const results: CitationResult[] = [];
  for (const citation of input.citations) {
    if (!usableCitation(citation)) {
      results.push({ pass: false, unreadLines: [] });
      continue;
    }
    results.push(await validateCitation(citation, linesRead));
  }

  if (results.some((result) => !result.pass)) {
    return { ok: false, reason: "invalid_citations", feature, results };
  }

  const verified: VerifiedFeature = {
    name: feature.name,
    capability: feature.capability,
    status: "verified",
    citations: [input.citations[0], ...input.citations.slice(1)],
  };
  const index = registry.features.findIndex((item) => item.name === name);
  registry.features[index] = verified;
  return { ok: true, feature: verified };
}

export function runRecordFeature(registry: FeatureRegistry, argumentsJson: string): RecordResult {
  const args: unknown = JSON.parse(argumentsJson);
  return recordFeature(registry, {
    name: readStringArg(args, "name", "record_feature"),
    capability: readStringArg(args, "capability", "record_feature"),
  });
}

export async function runVerifyFeature(
  registry: FeatureRegistry,
  argumentsJson: string,
  linesRead: ReadLine[],
): Promise<VerifyResult> {
  const args: unknown = JSON.parse(argumentsJson);
  return verifyFeature(
    registry,
    {
      name: readStringArg(args, "name", "verify_feature"),
      citations: readCitations(args),
    },
    linesRead,
  );
}

function requiredText(value: string, tool: string, name: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${tool} requires a ${name}`);
  }
  return value.trim();
}

function usableCitation(citation: Citation): boolean {
  return (
    typeof citation.path === "string" &&
    citation.path.trim() !== "" &&
    Number.isInteger(citation.startLine) &&
    Number.isInteger(citation.endLine) &&
    citation.startLine >= 1 &&
    citation.endLine >= citation.startLine
  );
}

function readStringArg(args: unknown, name: string, tool: string): string {
  if (typeof args !== "object" || args === null || !(name in args)) {
    throw new Error(`${tool} requires a ${name}`);
  }
  const value = (args as Record<string, unknown>)[name];
  if (typeof value !== "string") throw new Error(`${tool} requires a ${name}`);
  return value;
}

function readCitations(args: unknown): Citation[] {
  if (typeof args !== "object" || args === null || !("citations" in args)) {
    throw new Error("verify_feature requires citations");
  }
  const value = (args as Record<string, unknown>).citations;
  if (!Array.isArray(value)) throw new Error("verify_feature requires citations");

  return value.map((item) => {
    if (typeof item !== "object" || item === null) {
      throw new Error("verify_feature requires citations");
    }
    const record = item as Record<string, unknown>;
    if (typeof record.path !== "string") {
      throw new Error("verify_feature requires a citation path");
    }
    if (typeof record.startLine !== "number" || typeof record.endLine !== "number") {
      throw new Error("verify_feature requires citation line numbers");
    }
    return { path: record.path, startLine: record.startLine, endLine: record.endLine };
  });
}

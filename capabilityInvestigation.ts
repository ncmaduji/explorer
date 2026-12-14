import {
  validateCitation,
  type Citation,
  type ReadLine,
} from "./read/validateCitation.ts";

export type CapabilityFinding = {
  verdict: "supported" | "unsupported";
  explanation: string;
  citations: [Citation, ...Citation[]];
  limitation?: string;
};

export type InconclusiveFinding = {
  verdict: "inconclusive";
  explanation: string;
  citations: Citation[];
  limitation: string;
};

export type CapabilityInvestigation = CapabilityFinding | InconclusiveFinding;

export type CapabilityRule =
  | "verdict"
  | "explanation"
  | "citations"
  | "limitation"
  | "citation"
  | "unexpected";

export type CapabilityIssue = {
  rule: CapabilityRule;
  message: string;
};

export type ValidationResult = {
  ok: boolean;
  errors: CapabilityIssue[];
};

// Checks one capability conclusion against its evidence requirements.
// A passing citation was returned by read_file. It does not prove the conclusion.
export async function validateCapabilityInvestigation(
  finding: CapabilityInvestigation,
  linesRead: ReadLine[],
): Promise<ValidationResult> {
  const errors: CapabilityIssue[] = [];
  const record = asRecord(finding);
  if (!record) {
    return {
      ok: false,
      errors: [
        {
          rule: "verdict",
          message:
            'The finding must be an object with a verdict of "supported", "unsupported", or "inconclusive".',
        },
      ],
    };
  }

  const verdict = readVerdict(record.verdict);
  if (verdict === undefined) {
    errors.push({
      rule: "verdict",
      message: 'The verdict must be "supported", "unsupported", or "inconclusive".',
    });
  }

  if (meaningfulText(record.explanation) === undefined) {
    errors.push({
      rule: "explanation",
      message: "The finding needs an explanation of the conclusion.",
    });
  }

  if (verdict === "inconclusive" && meaningfulText(record.limitation) === undefined) {
    errors.push({
      rule: "limitation",
      message:
        "An inconclusive finding needs a limitation describing what evidence was missing.",
    });
  }

  const citations = readCitations(record.citations, errors);
  if (
    (verdict === "supported" || verdict === "unsupported") &&
    citations !== undefined &&
    citations.length === 0
  ) {
    errors.push({
      rule: "citations",
      message:
        verdict === "supported"
          ? "A supported finding needs at least one citation showing the capability."
          : "An unsupported finding needs at least one citation showing the capability is absent.",
    });
  }

  if (citations !== undefined) {
    for (let index = 0; index < citations.length; index++) {
      await checkCitation(citations[index], index, linesRead, errors);
    }
  }

  return { ok: errors.length === 0, errors };
}

async function checkCitation(
  citation: unknown,
  index: number,
  linesRead: ReadLine[],
  errors: CapabilityIssue[],
): Promise<void> {
  if (!usableCitation(citation)) {
    errors.push({
      rule: "citation",
      message: `Citation ${index + 1} needs a repository path and a line range that starts at 1 or later.`,
    });
    return;
  }

  const result = await validateCitation(citation, linesRead);
  if (result.pass) return;

  errors.push({
    rule: "citation",
    message: `${formatCitation(citation)} cites lines that were not returned by read_file: ${result.unreadLines.join(", ")}. Cite only lines read_file returned.`,
  });
}

function readVerdict(value: unknown): CapabilityInvestigation["verdict"] | undefined {
  if (value === "supported" || value === "unsupported" || value === "inconclusive") return value;
  return undefined;
}

function readCitations(value: unknown, errors: CapabilityIssue[]): unknown[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push({
      rule: "citation",
      message: "Citations must be a list of path and line range.",
    });
    return undefined;
  }
  return value;
}

function usableCitation(citation: unknown): citation is Citation {
  if (typeof citation !== "object" || citation === null) return false;
  const record = citation as Record<string, unknown>;
  return (
    typeof record.path === "string" &&
    record.path.trim() !== "" &&
    Number.isInteger(record.startLine) &&
    Number.isInteger(record.endLine) &&
    (record.startLine as number) >= 1 &&
    (record.endLine as number) >= (record.startLine as number)
  );
}

function meaningfulText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  return trimmed;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function formatCitation(citation: Citation): string {
  const range =
    citation.startLine === citation.endLine
      ? `${citation.startLine}`
      : `${citation.startLine}-${citation.endLine}`;
  return `${citation.path}:${range}`;
}

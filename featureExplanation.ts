import {
  validateCitation,
  type Citation,
  type ReadLine,
} from "./read/validateCitation.ts";

export type VerifiedClaim = {
  status: "verified";
  text: string;
  citations: [Citation, ...Citation[]];
};

export type UnverifiedClaim = {
  status: "unverified";
  text: string;
  limitation: string;
};

export type ExplanationClaim = VerifiedClaim | UnverifiedClaim;

export type FeatureExplanation = {
  question: string;
  claims: [ExplanationClaim, ...ExplanationClaim[]];
};

export type ExplanationRule =
  | "claims"
  | "text"
  | "status"
  | "citations"
  | "citation"
  | "limitation"
  | "unexpected";

export type ExplanationIssue = {
  rule: ExplanationRule;
  message: string;
  claim?: number;
};

export type ValidationResult = {
  ok: boolean;
  errors: ExplanationIssue[];
};

// Checks each claim against its evidence requirements.
// A passing citation was returned by read_file. It does not prove the claim.
export async function validateFeatureExplanation(
  explanation: FeatureExplanation,
  linesRead: ReadLine[],
): Promise<ValidationResult> {
  const errors: ExplanationIssue[] = [];
  const record = asRecord(explanation);
  if (!record) {
    return {
      ok: false,
      errors: [{ rule: "claims", message: "The explanation needs at least one claim." }],
    };
  }

  const claims = readClaims(record.claims, errors);
  if (claims !== undefined) {
    for (let index = 0; index < claims.length; index++) {
      await checkClaim(claims[index], index + 1, linesRead, errors);
    }
  }

  return { ok: errors.length === 0, errors };
}

async function checkClaim(
  claim: unknown,
  claimNumber: number,
  linesRead: ReadLine[],
  errors: ExplanationIssue[],
): Promise<void> {
  const record = asRecord(claim);
  if (!record) {
    errors.push({
      rule: "status",
      claim: claimNumber,
      message: `Claim ${claimNumber} needs a status of "verified" or "unverified".`,
    });
    return;
  }

  if (meaningfulText(record.text) === undefined) {
    errors.push({
      rule: "text",
      claim: claimNumber,
      message: `Claim ${claimNumber} needs text that states what this claim says.`,
    });
  }

  const status = readStatus(record.status);
  if (status === undefined) {
    errors.push({
      rule: "status",
      claim: claimNumber,
      message: `Claim ${claimNumber} needs a status of "verified" or "unverified".`,
    });
    return;
  }

  if (status === "verified") {
    await checkVerifiedClaim(record.citations, claimNumber, linesRead, errors);
    return;
  }

  checkUnverifiedClaim(record, claimNumber, errors);
}

async function checkVerifiedClaim(
  value: unknown,
  claimNumber: number,
  linesRead: ReadLine[],
  errors: ExplanationIssue[],
): Promise<void> {
  const citations = readCitationList(value, claimNumber, errors);
  if (citations === undefined) return;

  if (citations.length === 0) {
    errors.push({
      rule: "citations",
      claim: claimNumber,
      message: `Claim ${claimNumber} is verified and needs at least one citation. Cite the lines that show it.`,
    });
    return;
  }

  for (let index = 0; index < citations.length; index++) {
    await checkCitation(citations[index], claimNumber, index + 1, linesRead, errors);
  }
}

function checkUnverifiedClaim(
  record: Record<string, unknown>,
  claimNumber: number,
  errors: ExplanationIssue[],
): void {
  if (meaningfulText(record.limitation) === undefined) {
    errors.push({
      rule: "limitation",
      claim: claimNumber,
      message: `Claim ${claimNumber} is unverified and needs a limitation describing what evidence was missing.`,
    });
  }

  if (!hasCitations(record.citations)) return;

  errors.push({
    rule: "citations",
    claim: claimNumber,
    message: `Claim ${claimNumber} is unverified and cannot include citations. Remove them, or move the supported behavior into a verified claim.`,
  });
}

async function checkCitation(
  citation: unknown,
  claimNumber: number,
  citationNumber: number,
  linesRead: ReadLine[],
  errors: ExplanationIssue[],
): Promise<void> {
  if (!usableCitation(citation)) {
    errors.push({
      rule: "citation",
      claim: claimNumber,
      message: `Claim ${claimNumber} citation ${citationNumber} needs a repository path and a line range that starts at 1 or later.`,
    });
    return;
  }

  const result = await validateCitation(citation, linesRead);
  if (result.pass) return;

  errors.push({
    rule: "citation",
    claim: claimNumber,
    message: `Claim ${claimNumber}: ${formatCitation(citation)} cites lines that were not returned by read_file: ${result.unreadLines.join(", ")}. Cite only lines read_file returned.`,
  });
}

function readClaims(value: unknown, errors: ExplanationIssue[]): unknown[] | undefined {
  if (!Array.isArray(value)) {
    errors.push({
      rule: "claims",
      message: "The explanation needs a list of claims.",
    });
    return undefined;
  }
  if (value.length === 0) {
    errors.push({
      rule: "claims",
      message: "The explanation needs at least one claim.",
    });
    return undefined;
  }
  return value;
}

function readCitationList(
  value: unknown,
  claimNumber: number,
  errors: ExplanationIssue[],
): unknown[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push({
      rule: "citations",
      claim: claimNumber,
      message: `Claim ${claimNumber} citations must be a list of path and line range.`,
    });
    return undefined;
  }
  return value;
}

function hasCitations(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (!Array.isArray(value)) return true;
  return value.length > 0;
}

function readStatus(value: unknown): ExplanationClaim["status"] | undefined {
  if (value === "verified" || value === "unverified") return value;
  return undefined;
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

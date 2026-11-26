export type Citation = {
  path: string;
  startLine: number;
  endLine: number;
};

// One line readFile returned, with the repository-relative path it came from.
export type ReadLine = {
  path: string;
  lineNumber: number;
};

export type CitationResult = {
  pass: boolean;
  unreadLines: number[];
};

// Did readFile return every line this citation points to?
export function validateCitation(
  citation: Citation,
  linesRead: ReadLine[],
): CitationResult {
  const returned = new Set(
    linesRead
      .filter((line) => line.path === citation.path)
      .map((line) => line.lineNumber),
  );
  const unreadLines: number[] = [];

  for (let line = citation.startLine; line <= citation.endLine; line++) {
    if (!returned.has(line)) unreadLines.push(line);
  }

  return {
    pass: unreadLines.length === 0,
    unreadLines,
  };
}

// Citations look like frontend/src/App.tsx:5-14, including en dashes.
const citationPattern =
  /([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?:\s*[-–—]\s*(\d+))?/g;

export function findCitations(answer: string): Citation[] {
  const citations: Citation[] = [];

  for (const match of answer.matchAll(citationPattern)) {
    const path = match[1];
    const startLine = Number(match[2]);
    const endLine = match[3] === undefined ? startLine : Number(match[3]);
    citations.push({ path, startLine, endLine });
  }

  return citations;
}

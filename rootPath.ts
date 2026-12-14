const defaultRoot = "/Users/nnamdichuka-maduji/Desktop/lookup/";

// Lookup, unless EXPLORER_ROOT points at another repository for a benchmark or test.
export function getRootPath(): string {
  const configured = process.env.EXPLORER_ROOT?.trim();
  if (!configured) return defaultRoot;
  return configured.endsWith("/") ? configured : `${configured}/`;
}

export const rootPath = defaultRoot;

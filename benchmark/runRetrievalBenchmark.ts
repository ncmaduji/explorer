import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { clearRepositoryMap } from "../repositoryMap.ts";
import { searchRepository, type SearchHit } from "../search/searchFiles.ts";
import { setSourceCacheEnabled, sourceSnapshotStats } from "../sourceSnapshot.ts";

type Query = { keyword: string; directory: string | null; offset?: number };

const suites: { name: string; root: string; queries: Query[] }[] = [
  {
    name: "lookup",
    root: "/Users/nnamdichuka-maduji/Desktop/lookup",
    queries: [
      { keyword: "saveNote", directory: null },
      { keyword: "deleteNote", directory: "src" },
      { keyword: "deleted", directory: null },
      { keyword: "saveNote", directory: null, offset: 10 },
      { keyword: "update", directory: "src" },
    ],
  },
  {
    name: "nest",
    root: "/Users/nnamdichuka-maduji/Desktop/nest",
    queries: [
      { keyword: "Get", directory: null },
      { keyword: "Get", directory: null, offset: 10 },
      { keyword: "password", directory: null },
      { keyword: "reflectConstructorParams", directory: "packages/core/injector" },
      { keyword: "PATH_METADATA", directory: "packages/common" },
      { keyword: "RequestMapping", directory: "packages/common/decorators/http" },
      { keyword: "logger", directory: null },
    ],
  },
];

const directory = path.resolve("benchmark", "results");
await mkdir(directory, { recursive: true });

const suitesOut = [];
for (const suite of suites) {
  process.env.EXPLORER_ROOT = suite.root.endsWith("/") ? suite.root : `${suite.root}/`;
  const direct = await runPass(suite.queries, false, true);
  const cold = await runPass(suite.queries, true, true);
  const warm = await runPass(suite.queries, true, false);
  const mismatches = cold.rows.flatMap((row, index) => {
    const other = direct.rows[index];
    if (!other || row.signature === other.signature) return [];
    return [{ keyword: row.keyword, directory: row.directory, offset: row.offset }];
  });
  const stats = sourceSnapshotStats();
  suitesOut.push({
    name: suite.name,
    root: process.env.EXPLORER_ROOT,
    equivalent: mismatches.length === 0,
    mismatches,
    direct,
    cold,
    warm,
    snapshot: {
      cachedFiles: stats.cachedFiles,
      cachedBytes: stats.cachedBytes,
      filesystemOpens: stats.filesystemOpens,
      cacheHits: stats.cacheHits,
      retainedSkips: stats.retainedSkips,
      invalidations: stats.invalidations,
      byteCap: stats.byteCap,
    },
  });
  console.error(
    `${suite.name}: equivalent=${mismatches.length === 0} direct ${direct.opens} opens ${direct.ms}ms, cold ${cold.opens} opens ${cold.ms}ms, warm ${warm.opens} opens ${warm.ms}ms, cache ${stats.cachedFiles} files ${stats.cachedBytes} bytes`,
  );
}

const output = {
  recordedAt: new Date().toISOString(),
  note: "Direct mode is the Phase 2 scan: every examined file is opened and a later page scans again. Cold builds the map and retains source text up to 32 MiB. Warm repeats the same queries on that snapshot. Search time excludes map construction. Files examined on a reused ranking are 0.",
  suites: suitesOut,
};
const file = path.join(directory, "2026-12-14-phase3-retrieval.json");
await writeFile(file, `${JSON.stringify(output, null, 2)}\n`);
console.error(`Wrote ${file}`);

async function runPass(queries: Query[], cache: boolean, reset: boolean) {
  setSourceCacheEnabled(cache);
  if (reset) clearRepositoryMap();
  const heapBefore = process.memoryUsage().heapUsed;
  const rows = [];
  for (const query of queries) {
    const page = await searchRepository(query.keyword, {
      directory: query.directory,
      offset: query.offset ?? 0,
    });
    rows.push({
      keyword: query.keyword,
      directory: query.directory,
      offset: query.offset ?? 0,
      matches: page.matches,
      collected: page.collected,
      capped: page.capped,
      truncated: page.truncated,
      filesExamined: page.filesExamined,
      sourceOpens: page.sourceOpens,
      sourceCacheHits: page.sourceCacheHits,
      sourceCacheMisses: page.sourceCacheMisses,
      resultReused: page.resultReused,
      durationMs: page.durationMs,
      mapBuildMs: page.mapBuildMs,
      repositoryFiles: page.repositoryFiles,
      cachedSourceFiles: page.cachedSourceFiles,
      cachedSourceBytes: page.cachedSourceBytes,
    });
  }
  const heapAfter = process.memoryUsage().heapUsed;
  return {
    opens: rows.reduce((sum, row) => sum + row.sourceOpens, 0),
    hits: rows.reduce((sum, row) => sum + row.sourceCacheHits, 0),
    examined: rows.reduce((sum, row) => sum + row.filesExamined, 0),
    ms: rows.reduce((sum, row) => sum + row.durationMs, 0),
    mapBuildMs: rows[0]?.mapBuildMs ?? 0,
    reused: rows.filter((row) => row.resultReused).length,
    heapBytes: Math.max(0, heapAfter - heapBefore),
    rows: rows.map(({ matches, ...row }) => ({ ...row, matchCount: matches.length, signature: signature(matches) })),
  };
}

function signature(matches: SearchHit[]): string {
  return matches
    .map((match) => (match.match === "path" ? `path:${match.path}` : `content:${match.path}:${match.lineNumber}:${match.text}`))
    .join("\n");
}

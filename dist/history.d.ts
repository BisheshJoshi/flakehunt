import type { History, ParsedCase, RunInfo } from "./types.js";
export declare const DEFAULT_HISTORY = ".flakehunt/history.json";
export declare function emptyHistory(): History;
export declare function loadHistory(path: string): History;
export declare function saveHistory(path: string, h: History): void;
/**
 * Add one run's results. If the run id already exists (e.g. several report
 * files or shards of the same CI job), results are merged into it.
 */
export declare function addRun(h: History, run: RunInfo, cases: ParsedCase[]): {
    added: number;
};
/** Keep only the newest `keep` runs so the file stays small. */
export declare function prune(h: History, keep: number): void;

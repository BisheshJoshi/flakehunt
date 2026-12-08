import type { History, Report } from "./types.js";
export interface AnalyzeOptions {
    /** Ignore tests with fewer non-skipped runs than this. */
    minRuns?: number;
    /** A trailing streak of this many failures means "broken", not flaky. */
    brokenStreak?: number;
    /** Only look at runs on these branches. */
    branch?: string;
}
export declare const MONSTERS: readonly ["Wisp", "Imp", "Poltergeist", "Banshee", "Hydra"];
export declare function levelFor(rate: number): number;
export declare function analyze(h: History, opts?: AnalyzeOptions): Report;

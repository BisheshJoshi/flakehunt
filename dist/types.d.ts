export type Status = "pass" | "fail" | "skip";
/** One test case as read from a JUnit report. */
export interface ParsedCase {
    id: string;
    name: string;
    suite: string;
    file?: string;
    status: Status;
    /** Failed and passed inside the same run (retries, surefire flakyFailure). */
    retried?: boolean;
    ms?: number;
    message?: string;
}
export interface RunInfo {
    id: string;
    sha?: string;
    branch?: string;
    /** ISO timestamp */
    at: string;
    source?: string;
}
export interface Outcome {
    run: string;
    status: Status;
    retried?: boolean;
    ms?: number;
    msg?: string;
}
export interface TestRecord {
    name: string;
    suite: string;
    file?: string;
    results: Outcome[];
}
export interface History {
    version: 1;
    runs: RunInfo[];
    tests: Record<string, TestRecord>;
    /** Ids that were flaky in the last report, so we can spot brand new ones. */
    lastFlaky?: string[];
}
export type Verdict = "flaky" | "suspect" | "broken" | "healthy";
export interface Cause {
    key: string;
    icon: string;
    label: string;
    hint: string;
}
export interface Finding {
    id: string;
    name: string;
    suite: string;
    file?: string;
    verdict: Verdict;
    runs: number;
    fails: number;
    /** fails / runs */
    rate: number;
    /** Commits where it both passed and failed. */
    sameCommit: number;
    /** Runs where it failed and then passed on retry. */
    retried: number;
    /** Pass<->fail switches in run order. */
    flips: number;
    level: number;
    monster: string;
    causes: Cause[];
    lastFailedAt?: string;
    samples: string[];
    isNew?: boolean;
}
export interface Report {
    generatedAt: string;
    runs: number;
    commits: number;
    tests: number;
    flaky: Finding[];
    suspects: Finding[];
    broken: Finding[];
    /** Total failed runs caused only by flaky tests. */
    wastedRuns: number;
}

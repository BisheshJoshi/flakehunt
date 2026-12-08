import type { History } from "./types.js";
export interface BackfillOptions {
    repo: string;
    token: string;
    workflow?: string;
    branch?: string;
    /** Artifact name glob. Default: every artifact. */
    artifact?: string;
    /** Glob for XML files inside the artifact. */
    files?: string;
    limit: number;
    log?: (s: string) => void;
}
/** Pull JUnit reports from past GitHub Actions runs so you get a report on day one. */
export declare function backfill(h: History, o: BackfillOptions): Promise<{
    runs: number;
    skipped: number;
}>;
export interface IssueOptions {
    repo: string;
    token: string;
    title: string;
    body: string;
    label: string;
    /** Close the issue when there's nothing to report. */
    clean: boolean;
}
/** Keep one tracking issue up to date instead of spamming new ones. */
export declare function upsertIssue(o: IssueOptions): Promise<string | undefined>;

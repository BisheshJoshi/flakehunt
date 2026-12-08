/** Commit under test. CI variables win over the local checkout (PR merge commits differ). */
export declare function currentSha(cwd?: string): string | undefined;
export declare function currentBranch(cwd?: string): string | undefined;
/** True when the working tree has uncommitted changes (so local runs aren't "the same commit"). */
export declare function isDirty(cwd?: string): boolean;
export declare function defaultRunId(): string;
/** An id for "the code as it is right now", including uncommitted edits. */
export declare function worktreeId(cwd?: string): string | undefined;

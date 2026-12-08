import { execFileSync } from "node:child_process";

function git(args: string[], cwd?: string): string | undefined {
  try {
    return execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" }).trim() || undefined;
  } catch {
    return undefined;
  }
}

const env = process.env;

/** Commit under test. CI variables win over the local checkout (PR merge commits differ). */
export function currentSha(cwd?: string): string | undefined {
  return (
    env.FLAKEHUNT_SHA ||
    env.GITHUB_SHA ||
    env.CI_COMMIT_SHA || // GitLab
    env.CIRCLE_SHA1 ||
    env.BUILDKITE_COMMIT ||
    env.BITBUCKET_COMMIT ||
    git(["rev-parse", "HEAD"], cwd)
  );
}

export function currentBranch(cwd?: string): string | undefined {
  return (
    env.FLAKEHUNT_BRANCH ||
    env.GITHUB_HEAD_REF ||
    env.GITHUB_REF_NAME ||
    env.CI_COMMIT_REF_NAME ||
    env.CIRCLE_BRANCH ||
    env.BUILDKITE_BRANCH ||
    git(["rev-parse", "--abbrev-ref", "HEAD"], cwd)
  );
}

/** True when the working tree has uncommitted changes (so local runs aren't "the same commit"). */
export function isDirty(cwd?: string): boolean {
  const s = git(["status", "--porcelain", "--untracked-files=no"], cwd);
  return !!s;
}

export function defaultRunId(): string {
  if (env.GITHUB_RUN_ID) return `gh-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT ?? "1"}${env.GITHUB_JOB ? "-" + env.GITHUB_JOB : ""}`;
  if (env.CI_JOB_ID) return `gl-${env.CI_JOB_ID}`;
  return `local-${new Date().toISOString().replace(/[:.]/g, "-")}-${Math.random().toString(36).slice(2, 6)}`;
}

/** An id for "the code as it is right now", including uncommitted edits. */
export function worktreeId(cwd?: string): string | undefined {
  const head = git(["rev-parse", "HEAD"], cwd);
  if (!head) return undefined;
  if (!isDirty(cwd)) return head;
  const diff = git(["diff", "HEAD"], cwd) ?? "";
  let h = 0;
  for (let i = 0; i < diff.length; i++) h = (Math.imul(31, h) + diff.charCodeAt(i)) | 0;
  return `${head}+dirty.${(h >>> 0).toString(16)}`;
}

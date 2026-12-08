import { causesFor } from "./causes.js";
import type { Finding, History, Outcome, Report, Verdict } from "./types.js";

export interface AnalyzeOptions {
  /** Ignore tests with fewer non-skipped runs than this. */
  minRuns?: number;
  /** A trailing streak of this many failures means "broken", not flaky. */
  brokenStreak?: number;
  /** Only look at runs on these branches. */
  branch?: string;
}

export const MONSTERS = ["Wisp", "Imp", "Poltergeist", "Banshee", "Hydra"] as const;

export function levelFor(rate: number): number {
  if (rate < 0.05) return 1;
  if (rate < 0.12) return 2;
  if (rate < 0.25) return 3;
  if (rate < 0.45) return 4;
  return 5;
}

export function analyze(h: History, opts: AnalyzeOptions = {}): Report {
  const minRuns = opts.minRuns ?? 2;
  const brokenStreak = opts.brokenStreak ?? 3;

  const runs = h.runs
    .filter((r) => !opts.branch || r.branch === opts.branch)
    .sort((a, b) => a.at.localeCompare(b.at));
  const order = new Map(runs.map((r, i) => [r.id, i]));
  const shaOf = new Map(runs.map((r) => [r.id, r.sha]));
  const atOf = new Map(runs.map((r) => [r.id, r.at]));
  const prevFlaky = new Set(h.lastFlaky ?? []);

  const flaky: Finding[] = [];
  const suspects: Finding[] = [];
  const broken: Finding[] = [];
  const wasted = new Set<string>();
  let tests = 0;

  for (const [id, rec] of Object.entries(h.tests)) {
    const res: Outcome[] = rec.results
      .filter((o) => order.has(o.run) && o.status !== "skip")
      .sort((a, b) => order.get(a.run)! - order.get(b.run)!);
    if (res.length === 0) continue;
    tests++;

    const fails = res.filter((o) => o.status === "fail").length;
    const retried = res.filter((o) => o.retried).length;
    if (fails === 0 && retried === 0) continue;

    // Commits where this test both passed and failed: the strongest signal.
    const bySha = new Map<string, Set<string>>();
    for (const o of res) {
      const sha = shaOf.get(o.run);
      if (!sha) continue;
      const set = bySha.get(sha) ?? new Set<string>();
      set.add(o.status);
      if (o.retried) set.add("fail").add("pass");
      bySha.set(sha, set);
    }
    let sameCommit = 0;
    for (const s of bySha.values()) if (s.has("pass") && s.has("fail")) sameCommit++;

    let flips = 0;
    for (let i = 1; i < res.length; i++) if (res[i].status !== res[i - 1].status) flips++;

    let streak = 0;
    for (let i = res.length - 1; i >= 0 && res[i].status === "fail" && !res[i].retried; i--) streak++;

    // Still failing on the newest code and never passed there: that's a real break, not a flake.
    const latestSha = shaOf.get(res[res.length - 1].run);
    const passedOnLatest = latestSha ? !!bySha.get(latestSha)?.has("pass") : false;

    let verdict: Verdict;
    if (streak === res.length || (streak >= brokenStreak && !passedOnLatest)) verdict = "broken";
    else if (sameCommit > 0 || retried > 0) verdict = "flaky";
    else if (flips >= 2) verdict = "suspect";
    else continue; // failed once then stayed fixed/broken: a normal regression, not a flake

    if (verdict !== "broken" && res.length < minRuns) continue;

    const failEvents = fails + res.filter((o) => o.retried && o.status === "pass").length;
    const rate = failEvents / res.length;
    const failedOutcomes = res.filter((o) => o.status === "fail" || o.retried);
    const messages = failedOutcomes.map((o) => o.msg).filter((m): m is string => !!m);
    const durations = res.map((o) => o.ms).filter((m): m is number => typeof m === "number");
    const last = failedOutcomes[failedOutcomes.length - 1];
    const level = levelFor(rate);

    const f: Finding = {
      id,
      name: rec.name,
      suite: rec.suite,
      file: rec.file,
      verdict,
      runs: res.length,
      fails: failEvents,
      rate,
      sameCommit,
      retried,
      flips,
      level,
      monster: MONSTERS[level - 1],
      causes: verdict === "broken" ? [] : causesFor(messages, durations),
      lastFailedAt: last ? atOf.get(last.run) : undefined,
      samples: uniqueSamples(messages),
    };
    if (verdict === "flaky" || verdict === "suspect") {
      f.isNew = h.lastFlaky !== undefined && !prevFlaky.has(id);
      for (const o of res) if (o.status === "fail") wasted.add(o.run);
    }
    (verdict === "flaky" ? flaky : verdict === "suspect" ? suspects : broken).push(f);
  }

  const byImpact = (a: Finding, b: Finding) => b.fails - a.fails || b.rate - a.rate || a.id.localeCompare(b.id);
  flaky.sort(byImpact);
  suspects.sort(byImpact);
  broken.sort((a, b) => a.id.localeCompare(b.id));

  return {
    generatedAt: new Date().toISOString(),
    runs: runs.length,
    commits: new Set(runs.map((r) => r.sha).filter(Boolean)).size,
    tests,
    flaky,
    suspects,
    broken,
    wastedRuns: wasted.size,
  };
}

function uniqueSamples(messages: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = messages.length - 1; i >= 0 && out.length < 3; i--) {
    const key = messages[i].split("\n")[0];
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(messages[i]);
  }
  return out;
}

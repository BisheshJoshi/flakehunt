import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, statSync } from "node:fs";
import { expand } from "./glob.js";
import { parseJUnit } from "./junit.js";
import { addRun } from "./history.js";
import { currentBranch, worktreeId } from "./git.js";
import { c } from "./render.js";
import type { History, ParsedCase } from "./types.js";

export interface HuntOptions {
  times: number;
  junit: string[];
  command: string[];
  /** Stop early once this many flaky tests are caught. 0 = never. */
  stopAfter?: number;
  quiet?: boolean;
  /** Show the test runner's own output. */
  showOutput?: boolean;
}

export interface HuntResult {
  iterations: number;
  caught: string[];
}

/**
 * Run the test command N times on the same code. Any test that both passes and
 * fails across those runs is a confirmed flake (the code didn't change).
 */
export function hunt(h: History, opts: HuntOptions): HuntResult {
  const sha = worktreeId() ?? `hunt-${Date.now()}`;
  const branch = currentBranch();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const seen = new Map<string, Set<string>>();
  const caught: string[] = [];
  const log = (s: string) => {
    if (!opts.quiet) process.stderr.write(s + "\n");
  };

  log(c.bold(`🏹 Hunting: ${opts.command.join(" ")}`) + c.dim(` × ${opts.times}`));
  let i = 0;
  for (; i < opts.times; i++) {
    // Clear old reports so we never read stale results from a previous round.
    const before = expand(opts.junit);
    for (const f of before) rmSync(f, { force: true });

    const started = Date.now();
    const res = spawnSync(opts.command[0], opts.command.slice(1), {
      stdio: opts.showOutput ? "inherit" : "ignore",
      shell: process.platform === "win32",
      env: { ...process.env, FLAKEHUNT_ITERATION: String(i + 1), CI: process.env.CI ?? "true" },
    });
    if (res.error) throw new Error(`Couldn't run ${opts.command[0]}: ${res.error.message}`);

    const files = expand(opts.junit).filter((f) => statSync(f).mtimeMs >= started - 1000);
    const cases: ParsedCase[] = [];
    for (const f of files) cases.push(...parseJUnit(readFileSync(f, "utf8")));
    if (!cases.length) {
      throw new Error(
        `Round ${i + 1} wrote no JUnit results matching ${opts.junit.join(", ")}. ` +
          `Make your test runner write JUnit XML there (see README).`,
      );
    }
    const runId = `hunt-${stamp}-${i + 1}`;
    addRun(h, { id: runId, sha, branch, at: new Date().toISOString(), source: "hunt" }, cases);

    let fails = 0;
    const fresh: string[] = [];
    for (const cs of cases) {
      if (cs.status === "skip") continue;
      if (cs.status === "fail") fails++;
      const s = seen.get(cs.id) ?? new Set<string>();
      const had = s.has("pass") && s.has("fail");
      s.add(cs.status);
      if (cs.retried) s.add("pass").add("fail");
      seen.set(cs.id, s);
      if (!had && s.has("pass") && s.has("fail")) {
        caught.push(cs.id);
        fresh.push(cs.id);
      }
    }
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    const status = fails ? c.red(`${fails} failed`) : c.green("all passed");
    log(`  round ${String(i + 1).padStart(String(opts.times).length)}/${opts.times}  ${status}  ${c.dim(`${cases.length} tests · ${secs}s`)}`);
    for (const id of fresh) log(c.yellow(`    🎯 caught a flake: ${id}`));
    if (opts.stopAfter && caught.length >= opts.stopAfter) {
      i++;
      break;
    }
  }
  return { iterations: i, caught };
}

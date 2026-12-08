#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { analyze } from "./analyze.js";
import { expand } from "./glob.js";
import { currentBranch, currentSha, defaultRunId } from "./git.js";
import { addRun, DEFAULT_HISTORY, loadHistory, prune, saveHistory } from "./history.js";
import { hunt } from "./hunt.js";
import { parseJUnit } from "./junit.js";
import { c, renderBadge, renderMarkdown, renderTerminal } from "./render.js";
const VERSION = "0.1.0";
const HELP = `
${c.bold("🏹 flakehunt")} ${c.dim("v" + VERSION)}  hunt down flaky tests

${c.bold("Usage")}
  flakehunt hunt -n 10 --junit <path> -- <test command>   rerun your suite to catch flakes now
  flakehunt ingest <junit files|dirs|globs...>            record one CI/test run
  flakehunt report                                        show the flaky test bestiary
  flakehunt backfill --repo owner/name                    import past GitHub Actions runs
  flakehunt list                                          print flaky test ids (for quarantine)

${c.bold("Common options")}
  --history <file>     history file (default ${DEFAULT_HISTORY})
  --keep <n>           runs to keep in history (default 300)

${c.bold("ingest")}
  --run-id <id>        id for this run (default: CI run id, else timestamp)
  --sha <sha>          commit under test (default: CI env or git HEAD)
  --branch <name>      branch (default: CI env or git)

${c.bold("report")}
  --verbose            show fix hints and the latest error
  --markdown <file>    write a Markdown report (e.g. $GITHUB_STEP_SUMMARY)
  --json <file>        write the report as JSON
  --badge <file>       write an SVG badge
  --min-runs <n>       ignore tests seen in fewer runs (default 2)
  --branch <name>      only use runs from this branch
  --fail-on <mode>     exit 1 on "any" flaky test, or only "new" ones (default: never)
  --github-issue       create/update one tracking issue (needs GITHUB_TOKEN, --repo or GITHUB_REPOSITORY)

${c.bold("hunt")}
  -n, --times <n>      how many times to run the suite (default 10)
  --junit <glob>       where your runner writes JUnit XML (repeatable)
  --stop-after <n>     stop once n flakes are caught
  --show-output        show the test runner's output

${c.bold("backfill")}
  --repo <owner/name>  repository (default: GITHUB_REPOSITORY)
  --workflow <file>    only runs of this workflow, e.g. ci.yml
  --artifact <glob>    only artifacts with matching names
  --limit <n>          how many past runs to read (default 50)

${c.bold("list")}
  --format <fmt>       lines (default), json, or names

Docs: https://github.com/BisheshJoshi/flakehunt
`;
const BOOL = new Set(["verbose", "github-issue", "show-output", "help", "version", "no-save", "quiet"]);
const MULTI = new Set(["junit"]);
const ALIAS = { n: "times", h: "help", v: "version", q: "quiet" };
export function parseArgs(argv) {
    const pos = [];
    const flags = {};
    let rest = [];
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--") {
            rest = argv.slice(i + 1);
            break;
        }
        if (a.startsWith("-") && a.length > 1) {
            let key = a.replace(/^--?/, "");
            let val;
            const eq = key.indexOf("=");
            if (eq !== -1) {
                val = key.slice(eq + 1);
                key = key.slice(0, eq);
            }
            key = ALIAS[key] ?? key;
            if (BOOL.has(key)) {
                flags[key] = true;
                continue;
            }
            if (val === undefined) {
                val = argv[++i];
                if (val === undefined)
                    throw new Error(`--${key} needs a value`);
            }
            if (MULTI.has(key))
                flags[key] = [...(flags[key] ?? []), val];
            else
                flags[key] = val;
        }
        else
            pos.push(a);
    }
    return { cmd: pos.shift(), pos, flags, rest };
}
function str(f, k) {
    const v = f[k];
    return typeof v === "string" ? v : undefined;
}
function num(f, k, def) {
    const v = str(f, k);
    if (v === undefined)
        return def;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0)
        throw new Error(`--${k} must be a number`);
    return n;
}
function write(path, content) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, path === process.env.GITHUB_STEP_SUMMARY ? { flag: "a" } : undefined);
}
async function outputs(report, flags) {
    const md = str(flags, "markdown");
    const json = str(flags, "json");
    const badge = str(flags, "badge");
    if (md)
        write(md, renderMarkdown(report));
    if (json)
        write(json, JSON.stringify(report, null, 2) + "\n");
    if (badge)
        write(badge, renderBadge(report));
    if (flags["github-issue"]) {
        const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
        const repo = str(flags, "repo") || process.env.GITHUB_REPOSITORY;
        if (!token || !repo)
            throw new Error("--github-issue needs GITHUB_TOKEN and --repo (or GITHUB_REPOSITORY)");
        const { upsertIssue } = await import("./github.js");
        const clean = report.flaky.length + report.suspects.length === 0;
        const url = await upsertIssue({
            repo,
            token,
            title: "🏹 Flaky test bestiary",
            label: "flaky-tests",
            body: renderMarkdown(report, { title: "Flaky test bestiary" }) + "\n<sub>This issue is updated automatically and closes itself when the forest is quiet.</sub>\n",
            clean,
        });
        if (url)
            process.stderr.write(c.dim(`Tracking issue: ${url}\n`));
    }
}
function failCheck(report, flags) {
    const mode = str(flags, "fail-on") ?? "none";
    const flakes = [...report.flaky, ...report.suspects];
    if (mode === "any" && flakes.length) {
        process.stderr.write(c.red(`✖ ${flakes.length} flaky test(s) found (--fail-on any)\n`));
        return 1;
    }
    if (mode === "new") {
        const fresh = flakes.filter((f) => f.isNew);
        if (fresh.length) {
            process.stderr.write(c.red(`✖ ${fresh.length} new flaky test(s): ${fresh.map((f) => f.id).join(", ")}\n`));
            return 1;
        }
    }
    if (!["none", "any", "new"].includes(mode))
        throw new Error(`--fail-on must be none, any or new`);
    return 0;
}
function remember(h, report) {
    h.lastFlaky = [...report.flaky, ...report.suspects].map((f) => f.id);
}
export async function main(argv) {
    const { cmd, pos, flags, rest } = parseArgs(argv);
    if (flags.version) {
        console.log(VERSION);
        return 0;
    }
    if (!cmd || flags.help || cmd === "help") {
        console.log(HELP);
        return 0;
    }
    const historyPath = str(flags, "history") ?? process.env.FLAKEHUNT_HISTORY ?? DEFAULT_HISTORY;
    const keep = num(flags, "keep", 300);
    const analyzeOpts = { minRuns: num(flags, "min-runs", 2), branch: str(flags, "branch") };
    switch (cmd) {
        case "ingest": {
            if (!pos.length)
                throw new Error("Give me some JUnit XML files, folders or globs to ingest.");
            const files = expand(pos);
            if (!files.length)
                throw new Error(`No files matched ${pos.join(", ")}`);
            const cases = [];
            for (const f of files) {
                try {
                    cases.push(...parseJUnit(readFileSync(f, "utf8")));
                }
                catch (e) {
                    process.stderr.write(c.yellow(`skipping ${f}: ${e.message}\n`));
                }
            }
            const h = loadHistory(historyPath);
            const run = {
                id: str(flags, "run-id") ?? defaultRunId(),
                sha: str(flags, "sha") ?? currentSha(),
                branch: str(flags, "branch") ?? currentBranch(),
                at: new Date().toISOString(),
                source: str(flags, "source"),
            };
            const { added } = addRun(h, run, cases);
            prune(h, keep);
            saveHistory(historyPath, h);
            const failed = cases.filter((x) => x.status === "fail").length;
            if (!flags.quiet)
                process.stderr.write(`${c.green("✓")} ingested ${added} results from ${files.length} file(s) ${c.dim(`run ${run.id}${run.sha ? " @ " + run.sha.slice(0, 7) : ""}`)}${failed ? c.red(` · ${failed} failed`) : ""}\n`);
            return 0;
        }
        case "report": {
            const h = loadHistory(historyPath);
            const report = analyze(h, analyzeOpts);
            process.stdout.write(renderTerminal(report, { verbose: !!flags.verbose }) + "\n");
            await outputs(report, flags);
            const code = failCheck(report, flags);
            if (!flags["no-save"]) {
                remember(h, report);
                saveHistory(historyPath, h);
            }
            return code;
        }
        case "hunt": {
            const junit = flags.junit ?? [];
            if (!rest.length)
                throw new Error('Tell me what to run after "--", e.g. flakehunt hunt -n 10 --junit junit.xml -- npm test');
            if (!junit.length)
                throw new Error("Tell me where your runner writes JUnit XML with --junit <path>");
            const h = loadHistory(historyPath);
            const before = new Set(h.runs.map((r) => r.id));
            const result = hunt(h, {
                times: Math.max(2, num(flags, "times", 10)),
                junit,
                command: rest,
                stopAfter: num(flags, "stop-after", 0),
                quiet: !!flags.quiet,
                showOutput: !!flags["show-output"],
            });
            prune(h, keep);
            saveHistory(historyPath, h);
            // Report on this hunt only, so old history doesn't muddy the result.
            const huntOnly = { ...h, runs: h.runs.filter((r) => !before.has(r.id)), lastFlaky: undefined };
            const report = analyze(huntOnly, { minRuns: 2 });
            process.stdout.write(renderTerminal(report, { verbose: !!flags.verbose }) + "\n");
            await outputs(report, flags);
            if (!result.caught.length && !flags.quiet) {
                process.stderr.write(c.dim(`No flakes in ${result.iterations} rounds. Try more rounds (-n 50) to catch rarer ones.\n`));
            }
            return str(flags, "fail-on") ? failCheck(report, flags) : 0;
        }
        case "backfill": {
            const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
            const repo = str(flags, "repo") || process.env.GITHUB_REPOSITORY;
            if (!token)
                throw new Error("backfill needs a GitHub token in GITHUB_TOKEN or GH_TOKEN (try: GH_TOKEN=$(gh auth token))");
            if (!repo)
                throw new Error("backfill needs --repo owner/name");
            const { backfill } = await import("./github.js");
            const h = loadHistory(historyPath);
            process.stderr.write(c.bold(`🏹 Backfilling from ${repo}…\n`));
            const r = await backfill(h, {
                repo,
                token,
                workflow: str(flags, "workflow"),
                branch: str(flags, "branch"),
                artifact: str(flags, "artifact"),
                files: str(flags, "files"),
                limit: num(flags, "limit", 50),
                log: (s) => process.stderr.write(c.dim(s) + "\n"),
            });
            prune(h, keep);
            saveHistory(historyPath, h);
            process.stderr.write(`${c.green("✓")} imported ${r.runs} run(s)${r.skipped ? c.dim(`, skipped ${r.skipped} (already known or no JUnit artifacts)`) : ""}\n`);
            return 0;
        }
        case "list": {
            const report = analyze(loadHistory(historyPath), analyzeOpts);
            const flakes = [...report.flaky, ...report.suspects];
            const fmt = str(flags, "format") ?? "lines";
            if (fmt === "json")
                console.log(JSON.stringify(flakes.map((f) => ({ id: f.id, name: f.name, suite: f.suite, file: f.file, rate: f.rate })), null, 2));
            else if (fmt === "names")
                flakes.forEach((f) => console.log(f.name));
            else
                flakes.forEach((f) => console.log(f.id));
            return 0;
        }
        default:
            throw new Error(`Unknown command "${cmd}". Run flakehunt --help.`);
    }
}
main(process.argv.slice(2)).then((code) => process.exit(code), (err) => {
    process.stderr.write(c.red(`✖ ${err.message}\n`));
    process.exit(2);
});

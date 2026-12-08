import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
export const DEFAULT_HISTORY = ".flakehunt/history.json";
export function emptyHistory() {
    return { version: 1, runs: [], tests: {} };
}
export function loadHistory(path) {
    if (!existsSync(path))
        return emptyHistory();
    const data = JSON.parse(readFileSync(path, "utf8"));
    if (data.version !== 1 || !Array.isArray(data.runs) || typeof data.tests !== "object") {
        throw new Error(`${path} doesn't look like a flakehunt history file`);
    }
    return data;
}
export function saveHistory(path, h) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(h) + "\n");
}
/**
 * Add one run's results. If the run id already exists (e.g. several report
 * files or shards of the same CI job), results are merged into it.
 */
export function addRun(h, run, cases) {
    if (!h.runs.some((r) => r.id === run.id))
        h.runs.push(run);
    let added = 0;
    for (const c of cases) {
        const rec = (h.tests[c.id] ??= { name: c.name, suite: c.suite, file: c.file, results: [] });
        if (c.file && !rec.file)
            rec.file = c.file;
        const existing = rec.results.find((o) => o.run === run.id);
        if (existing) {
            // Same test seen twice in one run (sharding or retries in separate files).
            const mixed = existing.status !== c.status && existing.status !== "skip" && c.status !== "skip";
            if (mixed)
                existing.retried = true;
            if (c.status !== "skip")
                existing.status = c.status;
            existing.msg ??= c.message;
            continue;
        }
        rec.results.push({
            run: run.id,
            status: c.status,
            ...(c.retried ? { retried: true } : {}),
            ...(c.ms !== undefined ? { ms: c.ms } : {}),
            ...(c.message && (c.status === "fail" || c.retried) ? { msg: c.message } : {}),
        });
        added++;
    }
    return { added };
}
/** Keep only the newest `keep` runs so the file stays small. */
export function prune(h, keep) {
    if (h.runs.length <= keep)
        return;
    h.runs.sort((a, b) => a.at.localeCompare(b.at));
    const dropped = new Set(h.runs.slice(0, h.runs.length - keep).map((r) => r.id));
    h.runs = h.runs.slice(-keep);
    for (const [id, rec] of Object.entries(h.tests)) {
        rec.results = rec.results.filter((o) => !dropped.has(o.run));
        if (rec.results.length === 0)
            delete h.tests[id];
    }
}

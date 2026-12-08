import { addRun } from "./history.js";
import { parseJUnit } from "./junit.js";
import { globToRegExp } from "./glob.js";
import { unzip } from "./zip.js";
const API = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
async function gh(path, token, init = {}) {
    const res = await fetch(path.startsWith("http") ? path : API + path, {
        ...init,
        headers: {
            accept: "application/vnd.github+json",
            authorization: `Bearer ${token}`,
            "x-github-api-version": "2022-11-28",
            "user-agent": "flakehunt",
            ...(init.body ? { "content-type": "application/json" } : {}),
            ...(init.headers ?? {}),
        },
    });
    if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`GitHub API ${res.status} on ${path}: ${text.slice(0, 200)}`);
    }
    return res;
}
async function ghJson(path, token, init) {
    return (await (await gh(path, token, init)).json());
}
/** Pull JUnit reports from past GitHub Actions runs so you get a report on day one. */
export async function backfill(h, o) {
    const log = o.log ?? (() => { });
    const known = new Set(h.runs.map((r) => r.id));
    const artifactRe = o.artifact ? globToRegExp(o.artifact) : undefined;
    const fileRe = globToRegExp(o.files ?? "**/*.xml");
    const base = o.workflow
        ? `/repos/${o.repo}/actions/workflows/${encodeURIComponent(o.workflow)}/runs`
        : `/repos/${o.repo}/actions/runs`;
    const runs = [];
    for (let page = 1; runs.length < o.limit && page <= 20; page++) {
        const q = new URLSearchParams({ status: "completed", per_page: "100", page: String(page) });
        if (o.branch)
            q.set("branch", o.branch);
        const data = await ghJson(`${base}?${q}`, o.token);
        runs.push(...data.workflow_runs.filter((r) => r.conclusion === "success" || r.conclusion === "failure"));
        if (data.workflow_runs.length < 100)
            break;
    }
    let added = 0;
    let skipped = 0;
    for (const run of runs.slice(0, o.limit)) {
        const id = `gh-${run.id}-${run.run_attempt ?? 1}`;
        if ([...known].some((k) => k === id || k.startsWith(id + "-"))) {
            skipped++;
            continue;
        }
        const arts = await ghJson(`/repos/${o.repo}/actions/runs/${run.id}/artifacts?per_page=100`, o.token);
        const wanted = arts.artifacts.filter((a) => !a.expired && (!artifactRe || artifactRe.test(a.name)));
        const cases = [];
        for (const a of wanted) {
            const res = await gh(a.archive_download_url, o.token);
            const zip = Buffer.from(await res.arrayBuffer());
            for (const entry of unzip(zip, (n) => fileRe.test(n))) {
                try {
                    cases.push(...parseJUnit(entry.data.toString("utf8")));
                }
                catch {
                    /* not JUnit, ignore */
                }
            }
        }
        if (!cases.length) {
            skipped++;
            continue;
        }
        addRun(h, { id, sha: run.head_sha, branch: run.head_branch ?? undefined, at: run.run_started_at ?? run.created_at, source: run.html_url }, cases);
        added++;
        log(`  ✓ ${run.html_url} (${cases.length} tests)`);
    }
    return { runs: added, skipped };
}
/** Keep one tracking issue up to date instead of spamming new ones. */
export async function upsertIssue(o) {
    const q = new URLSearchParams({ state: "open", labels: o.label, per_page: "100" });
    const open = await ghJson(`/repos/${o.repo}/issues?${q}`, o.token);
    const existing = open.find((i) => !i.pull_request && i.title === o.title);
    if (existing) {
        const patch = { body: o.body };
        if (o.clean)
            patch.state = "closed";
        await gh(`/repos/${o.repo}/issues/${existing.number}`, o.token, { method: "PATCH", body: JSON.stringify(patch) });
        return existing.html_url;
    }
    if (o.clean)
        return undefined;
    const created = await ghJson(`/repos/${o.repo}/issues`, o.token, {
        method: "POST",
        body: JSON.stringify({ title: o.title, body: o.body, labels: [o.label] }),
    });
    return created.html_url;
}

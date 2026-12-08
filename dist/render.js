// ---------- colors ----------
const useColor = process.env.FORCE_COLOR ? process.env.FORCE_COLOR !== "0" : !process.env.NO_COLOR && !!process.stdout.isTTY;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
export const c = {
    bold: paint("1"),
    dim: paint("2"),
    red: paint("31"),
    green: paint("32"),
    yellow: paint("33"),
    cyan: paint("36"),
    magenta: paint("35"),
};
const LEVEL_COLOR = [c.cyan, c.green, c.yellow, c.magenta, c.red];
export const MONSTER_ICON = {
    Wisp: "👻",
    Imp: "😈",
    Poltergeist: "🌀",
    Banshee: "💀",
    Hydra: "🐉",
};
export function plural(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
}
export function pct(r) {
    return `${Math.round(r * 100)}%`;
}
function bar(level) {
    return "▰".repeat(level) + "▱".repeat(5 - level);
}
function trunc(s, n) {
    return s.length <= n ? s : s.slice(0, n - 1) + "…";
}
function wrap(text, width) {
    const lines = [];
    let cur = "";
    for (const word of text.split(" ")) {
        if (cur && cur.length + word.length + 1 > width) {
            lines.push(cur);
            cur = word;
        }
        else
            cur = cur ? cur + " " + word : word;
    }
    if (cur)
        lines.push(cur);
    return lines;
}
export function evidence(f) {
    const bits = [];
    if (f.sameCommit)
        bits.push(f.sameCommit === 1 ? "passed & failed on the same commit" : `passed & failed on ${f.sameCommit} commits`);
    if (f.retried)
        bits.push(`passed on retry ×${f.retried}`);
    if (!bits.length)
        bits.push(`${f.flips} flips`);
    return bits.join(", ");
}
// ---------- terminal ----------
export function renderTerminal(r, opts = {}) {
    const out = [];
    const width = Math.min(process.stdout.columns || 100, 120);
    out.push("");
    out.push(c.bold("🏹 flakehunt") + c.dim(`  ${plural(r.runs, "run")} · ${plural(r.commits, "commit")} · ${plural(r.tests, "test")} tracked`));
    out.push("");
    if (r.runs < 2) {
        out.push(c.yellow("Not enough history yet."));
        out.push(c.dim("Feed me more runs with `flakehunt ingest`, or rerun your suite with `flakehunt hunt -n 10 -- <cmd>`."));
        out.push("");
        return out.join("\n");
    }
    if (!r.flaky.length && !r.suspects.length) {
        out.push(c.green("✨ No flaky tests spotted. The forest is quiet."));
    }
    else {
        out.push(c.bold(`Bestiary: ${r.flaky.length} flaky`) +
            (r.suspects.length ? c.bold(`, ${r.suspects.length} suspected`) : "") +
            c.dim(`  (flakes broke ${r.wastedRuns} of ${r.runs} runs)`));
        out.push("");
        const nameW = Math.max(24, width - 52);
        for (const f of [...r.flaky, ...r.suspects]) {
            const col = LEVEL_COLOR[f.level - 1];
            const tag = f.verdict === "suspect" ? c.dim(" (suspect)") : "";
            const fresh = f.isNew ? c.red(" NEW") : "";
            out.push(`  ${col(bar(f.level))} ${MONSTER_ICON[f.monster]} ${col(f.monster.padEnd(11))} ${c.bold(trunc(f.name, nameW))}${tag}${fresh}`);
            const where = f.file ?? (f.suite === "test" ? "" : f.suite);
            out.push((where ? c.dim(`        ${trunc(where, nameW + 10)}`) + "\n" : "") +
                `        fails ${c.bold(pct(f.rate))} (${f.fails}/${f.runs})  ·  ${evidence(f)}`);
            for (const cause of f.causes) {
                out.push(`        ${cause.icon} ${c.yellow(cause.label)}`);
                if (opts.verbose)
                    for (const line of wrap(cause.hint, nameW + 6))
                        out.push(c.dim(`           ${line}`));
            }
            if (opts.verbose && f.samples[0]) {
                const msg = f.samples[0].split("\n")[0].split(/\s?[+-] actual\b/)[0];
                out.push(c.dim(`        └ ${trunc(msg, nameW + 10)}`));
            }
            out.push("");
        }
    }
    if (r.broken.length) {
        out.push(c.red(c.bold(`💥 ${r.broken.length} broken (failing every recent run, not flaky):`)));
        for (const f of r.broken.slice(0, 10))
            out.push(c.dim(`   - ${trunc(f.id, width - 6)}`));
        if (r.broken.length > 10)
            out.push(c.dim(`   …and ${r.broken.length - 10} more`));
        out.push("");
    }
    if (!opts.verbose && (r.flaky.length || r.suspects.length)) {
        out.push(c.dim("Tip: --verbose shows fix hints and the last error for each flake."));
        out.push("");
    }
    return out.join("\n");
}
// ---------- markdown ----------
function mdEscape(s) {
    return s.replace(/[|<>]/g, (ch) => ({ "|": "\\|", "<": "&lt;", ">": "&gt;" })[ch]);
}
export function renderMarkdown(r, opts = {}) {
    const out = [];
    out.push(`## 🏹 ${opts.title ?? "flakehunt report"}`);
    out.push("");
    out.push(`_${plural(r.runs, "run")} · ${plural(r.commits, "commit")} · ${plural(r.tests, "test")} tracked_`);
    out.push("");
    const all = [...r.flaky, ...r.suspects];
    if (r.runs < 2) {
        out.push("Not enough history yet. flakehunt needs at least two runs to compare.");
    }
    else if (!all.length) {
        out.push("✨ **No flaky tests spotted.** The forest is quiet.");
    }
    else {
        out.push(`**${r.flaky.length} flaky${r.suspects.length ? `, ${r.suspects.length} suspected` : ""}**, which broke **${r.wastedRuns} of ${r.runs}** runs.`);
        out.push("");
        out.push("| Threat | Test | Fails | Evidence | Likely cause |");
        out.push("|---|---|---|---|---|");
        for (const f of all) {
            const name = `**${mdEscape(f.name)}**<br><sub>${mdEscape(f.file ?? f.suite)}</sub>`;
            const threat = `${MONSTER_ICON[f.monster]} ${f.monster} ${"▰".repeat(f.level)}${f.isNew ? " 🆕" : ""}${f.verdict === "suspect" ? "<br><sub>suspect</sub>" : ""}`;
            const causes = f.causes.map((x) => `${x.icon} ${x.label}`).join("<br>") || "–";
            out.push(`| ${threat} | ${name} | ${pct(f.rate)} (${f.fails}/${f.runs}) | ${evidence(f)} | ${causes} |`);
        }
        out.push("");
        const withSamples = all.filter((f) => f.samples.length || f.causes.length);
        if (withSamples.length) {
            out.push("<details><summary>Errors and fix hints</summary>");
            out.push("");
            for (const f of withSamples) {
                out.push(`#### ${mdEscape(f.id)}`);
                for (const cause of f.causes)
                    out.push(`- ${cause.icon} **${cause.label}**: ${cause.hint}`);
                for (const s of f.samples) {
                    out.push("");
                    out.push("```");
                    out.push(s.replace(/```/g, "'''"));
                    out.push("```");
                }
                out.push("");
            }
            out.push("</details>");
            out.push("");
        }
    }
    if (r.broken.length) {
        out.push(`<details><summary>💥 ${plural(r.broken.length, "broken test")} (failing every recent run)</summary>`);
        out.push("");
        for (const f of r.broken)
            out.push(`- ${mdEscape(f.id)}`);
        out.push("");
        out.push("</details>");
        out.push("");
    }
    out.push(`<sub>Generated by [flakehunt](https://github.com/BisheshJoshi/flakehunt)</sub>`);
    return out.join("\n") + "\n";
}
// ---------- badge ----------
export function renderBadge(r) {
    const n = r.flaky.length + r.suspects.length;
    const label = "flaky tests";
    const value = r.runs < 2 ? "unknown" : String(n);
    const color = r.runs < 2 ? "#9f9f9f" : n === 0 ? "#2ea44f" : n <= 3 ? "#f4b942" : "#e63946";
    const w = (s) => Math.round(s.length * 6.6 + 12);
    const lw = w(label);
    const vw = w(value);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${lw + vw}" height="20" role="img" aria-label="${label}: ${value}">
<title>${label}: ${value}</title>
<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
<clipPath id="r"><rect width="${lw + vw}" height="20" rx="3" fill="#fff"/></clipPath>
<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#1d1d2c"/><rect x="${lw}" width="${vw}" height="20" fill="${color}"/><rect width="${lw + vw}" height="20" fill="url(#s)"/></g>
<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
<text x="${lw / 2}" y="14">${label}</text><text x="${lw + vw / 2}" y="14">${value}</text></g>
</svg>
`;
}

import { readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
const SKIP_DIRS = new Set(["node_modules", ".git", ".flakehunt"]);
export function globToRegExp(glob) {
    let re = "";
    for (let i = 0; i < glob.length; i++) {
        const c = glob[i];
        if (c === "*") {
            if (glob[i + 1] === "*") {
                const slash = glob[i + 2] === "/";
                re += slash ? "(?:.*/)?" : ".*";
                i += slash ? 2 : 1;
            }
            else
                re += "[^/]*";
        }
        else if (c === "?")
            re += "[^/]";
        else if (c === "{") {
            const end = glob.indexOf("}", i);
            if (end === -1)
                re += "\\{";
            else {
                re += "(?:" + glob.slice(i + 1, end).split(",").map(escape).join("|") + ")";
                i = end;
            }
        }
        else
            re += escape(c);
    }
    return new RegExp("^" + re + "$");
}
function escape(s) {
    return s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}
function walkFiles(dir, out) {
    let entries;
    try {
        entries = readdirSync(dir, { withFileTypes: true });
    }
    catch {
        return;
    }
    for (const e of entries) {
        const p = join(dir, e.name);
        if (e.isDirectory()) {
            if (!SKIP_DIRS.has(e.name))
                walkFiles(p, out);
        }
        else if (e.isFile())
            out.push(p);
    }
}
/** Expand files, folders (all *.xml inside) and globs like "reports/**\/*.xml". */
export function expand(patterns, cwd = process.cwd()) {
    const found = new Set();
    for (const raw of patterns) {
        const pat = raw.split(sep).join("/");
        if (!/[*?{]/.test(pat)) {
            const abs = join(cwd, pat);
            if (!existsSync(abs) && !existsSync(pat))
                continue;
            const p = existsSync(pat) ? pat : abs;
            if (statSync(p).isDirectory()) {
                const files = [];
                walkFiles(p, files);
                files.filter((f) => f.endsWith(".xml")).forEach((f) => found.add(f));
            }
            else
                found.add(p);
            continue;
        }
        const parts = pat.split("/");
        const firstGlob = parts.findIndex((s) => /[*?{]/.test(s));
        const base = parts.slice(0, firstGlob).join("/") || ".";
        const baseAbs = base.startsWith("/") ? base : join(cwd, base);
        const re = globToRegExp(parts.slice(firstGlob).join("/"));
        const files = [];
        walkFiles(baseAbs, files);
        for (const f of files) {
            const rel = relative(baseAbs, f).split(sep).join("/");
            if (re.test(rel))
                found.add(f);
        }
    }
    return [...found].sort();
}

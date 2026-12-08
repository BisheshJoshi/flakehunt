// Ordered: the first few matches are shown. Hints are short and actionable.
const RULES = [
    {
        key: "timeout",
        icon: "⏱",
        label: "timeout",
        hint: "Waits on a fixed timer or a slow dependency. Wait for a condition instead of sleeping, or raise the timeout for this test only.",
        re: /time[d\s-]?out|timed out|exceeded.*\d+\s?ms|ETIMEDOUT|deadline exceeded|waiting for (selector|locator|element)/i,
    },
    {
        key: "network",
        icon: "🌐",
        label: "network",
        hint: "Talks to a real network or service. Mock it, or make sure the service is ready before the test starts.",
        re: /ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|getaddrinfo|network ?error|\b50[234]\b|connection (refused|reset|closed)/i,
    },
    {
        key: "shared-state",
        icon: "🔀",
        label: "shared state",
        hint: "Collides with other tests (same port, row, file or global). Give each test its own data and clean up after it.",
        re: /EADDRINUSE|address already in use|already exists|duplicate key|unique constraint|deadlock|database is locked|EBUSY|resource busy|lock(ed)? (file|timeout)/i,
    },
    {
        key: "async",
        icon: "⏳",
        label: "async leak",
        hint: "Something async outlives the test. Await every promise and clean up timers, listeners and open handles.",
        re: /not wrapped in act|unhandled (promise )?rejection|after (the )?tests? (are|is|has|have) (done|finished|completed)|Cannot log after tests are done|open handle|did not exit|detached from the DOM|element is not attached/i,
    },
    {
        key: "time",
        icon: "🕰",
        label: "clock/date",
        hint: "Depends on the current time or timezone. Freeze the clock (fake timers) and pin TZ.",
        re: /timezone|\bTZ\b|daylight|Date\.now|new Date|midnight|leap (year|second)/i,
    },
    {
        key: "random",
        icon: "🎲",
        label: "randomness",
        hint: "Uses random data. Seed the generator or log the seed so failures can be replayed.",
        re: /Math\.random|\brandom\b|\bseed\b|\buuid\b|faker/i,
    },
    {
        key: "order",
        icon: "🧩",
        label: "ordering",
        hint: "Assumes an order that isn't guaranteed (object keys, Promise.all, DB rows). Sort before comparing.",
        re: /out of order|wrong order|unexpected order|order (differs|mismatch|changed)|\bnot sorted\b/i,
    },
    {
        key: "resources",
        icon: "🔥",
        label: "resources",
        hint: "Runs out of memory, file handles or CPU under load. Lower parallelism or free resources between tests.",
        re: /out of memory|heap out|EMFILE|too many open files|ENOMEM|SIGKILL|\bOOM\b/i,
    },
];
export const SLOW = {
    key: "slow",
    icon: "🐢",
    label: "erratic speed",
    hint: "Run time swings a lot between runs, which usually means waiting on something outside the test.",
};
export const SHAPESHIFTER = {
    key: "shapeshifter",
    icon: "🎭",
    label: "many faces",
    hint: "Fails with different errors each time. Likely more than one root cause, or shared state from other tests.",
};
export function causesFor(messages, durations) {
    const text = messages.join("\n");
    const out = [];
    for (const r of RULES) {
        if (r.re.test(text))
            out.push({ key: r.key, icon: r.icon, label: r.label, hint: r.hint });
    }
    if (durations.length >= 4) {
        const sorted = [...durations].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        const max = sorted[sorted.length - 1];
        if (max >= 1000 && max > Math.max(median, 50) * 5)
            out.push(SLOW);
    }
    const distinct = new Set(messages.map(normalizeMessage).filter(Boolean));
    if (distinct.size >= 3)
        out.push(SHAPESHIFTER);
    return out.slice(0, 3);
}
/** Strip numbers, ids and paths so "same error, different port" counts as one. */
export function normalizeMessage(m) {
    return m
        .split("\n")[0]
        .split(/\s[+-] (actual|expected)\b|\bexpected\b/i)[0]
        .replace(/0x[0-9a-f]+|[0-9a-f]{8,}|\d+(\.\d+)?/gi, "#")
        .replace(/(["'`]).*?\1/g, "…")
        .trim()
        .slice(0, 80);
}

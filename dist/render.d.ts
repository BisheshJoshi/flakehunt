import type { Finding, Report } from "./types.js";
export declare const c: {
    bold: (s: string) => string;
    dim: (s: string) => string;
    red: (s: string) => string;
    green: (s: string) => string;
    yellow: (s: string) => string;
    cyan: (s: string) => string;
    magenta: (s: string) => string;
};
export declare const MONSTER_ICON: Record<string, string>;
export declare function plural(n: number, word: string): string;
export declare function pct(r: number): string;
export declare function evidence(f: Finding): string;
export declare function renderTerminal(r: Report, opts?: {
    verbose?: boolean;
}): string;
export declare function renderMarkdown(r: Report, opts?: {
    title?: string;
}): string;
export declare function renderBadge(r: Report): string;

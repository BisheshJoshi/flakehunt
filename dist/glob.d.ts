export declare function globToRegExp(glob: string): RegExp;
/** Expand files, folders (all *.xml inside) and globs like "reports/**\/*.xml". */
export declare function expand(patterns: string[], cwd?: string): string[];

#!/usr/bin/env node
type Flags = Record<string, string | boolean | string[]>;
export declare function parseArgs(argv: string[]): {
    cmd?: string;
    pos: string[];
    flags: Flags;
    rest: string[];
};
export declare function main(argv: string[]): Promise<number>;
export {};

import type { History } from "./types.js";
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
export declare function hunt(h: History, opts: HuntOptions): HuntResult;

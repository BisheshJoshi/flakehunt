import type { Cause } from "./types.js";
export declare const SLOW: Cause;
export declare const SHAPESHIFTER: Cause;
export declare function causesFor(messages: string[], durations: number[]): Cause[];
/** Strip numbers, ids and paths so "same error, different port" counts as one. */
export declare function normalizeMessage(m: string): string;

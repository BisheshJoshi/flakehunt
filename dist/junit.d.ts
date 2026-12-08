import type { ParsedCase } from "./types.js";
/** Build a stable id: "suite › name". Suites with file paths keep the path. */
export declare function caseId(suite: string, name: string): string;
/**
 * Parse a JUnit XML report (Jest, Vitest, pytest, Go, Maven, Gradle, Playwright,
 * Cypress, PHPUnit, ...). Repeated cases in one file are merged; a case that
 * both failed and passed is marked as retried.
 */
export declare function parseJUnit(xml: string): ParsedCase[];
export declare function mergeCases(cases: ParsedCase[]): ParsedCase[];

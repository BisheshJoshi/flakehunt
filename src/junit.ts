import { parseXml, type XmlNode } from "./xml.js";
import type { ParsedCase, Status } from "./types.js";

const FAIL_TAGS = new Set(["failure", "error"]);
const MAX_MSG = 600;

const ANSI = /\x1b\[[0-9;]*m/g;

function firstLine(s: string): string {
  return s.replace(ANSI, "").trim().split(/\r?\n/).slice(0, 6).join("\n").slice(0, MAX_MSG);
}

function messageOf(n: XmlNode): string {
  const type = n.attrs.type && !/^(testCodeFailure|failure|error|hookFailure)$/i.test(n.attrs.type) ? n.attrs.type : "";
  const parts = [type, n.attrs.message].filter(Boolean).join(": ");
  return firstLine(parts || n.text || n.name);
}

/** Build a stable id: "suite › name". Suites with file paths keep the path. */
export function caseId(suite: string, name: string): string {
  return suite ? `${suite} › ${name}` : name;
}

function readCase(tc: XmlNode, suite: XmlNode | undefined): ParsedCase {
  const name = tc.attrs.name ?? "(unnamed)";
  const suiteName = tc.attrs.classname || suite?.attrs.name || "";
  const file = tc.attrs.file || suite?.attrs.file || suite?.attrs.filepath || undefined;
  let status: Status = "pass";
  let message: string | undefined;
  let retried = false;
  for (const c of tc.children) {
    if (FAIL_TAGS.has(c.name)) {
      status = "fail";
      message ??= messageOf(c);
    } else if (c.name === "skipped") {
      if (status !== "fail") status = "skip";
    } else if (c.name === "flakyFailure" || c.name === "flakyError") {
      // Maven surefire: failed, then passed on rerun.
      retried = true;
      message ??= messageOf(c);
    } else if (c.name === "rerunFailure" || c.name === "rerunError") {
      status = "fail";
      message ??= messageOf(c);
    }
  }
  const t = parseFloat(tc.attrs.time ?? "");
  return {
    id: caseId(suiteName, name),
    name,
    suite: suiteName,
    file,
    status,
    retried: retried || undefined,
    ms: Number.isFinite(t) ? Math.round(t * 1000) : undefined,
    message,
  };
}

/**
 * Parse a JUnit XML report (Jest, Vitest, pytest, Go, Maven, Gradle, Playwright,
 * Cypress, PHPUnit, ...). Repeated cases in one file are merged; a case that
 * both failed and passed is marked as retried.
 */
export function parseJUnit(xml: string): ParsedCase[] {
  const root = parseXml(xml);
  const out: ParsedCase[] = [];
  const visit = (node: XmlNode, suite: XmlNode | undefined) => {
    for (const c of node.children) {
      if (c.name === "testcase") out.push(readCase(c, suite));
      else if (c.name === "testsuite") visit(c, c);
      else if (c.name === "testsuites" || c.name === "#root") visit(c, suite);
    }
  };
  visit(root, undefined);
  return mergeCases(out);
}

export function mergeCases(cases: ParsedCase[]): ParsedCase[] {
  const byId = new Map<string, ParsedCase>();
  for (const c of cases) {
    const prev = byId.get(c.id);
    if (!prev) {
      byId.set(c.id, { ...c });
      continue;
    }
    const mixed =
      (prev.status === "fail" && c.status === "pass") || (prev.status === "pass" && c.status === "fail");
    // Last attempt wins, like retries in Jest/Playwright/pytest-rerunfailures.
    const merged: ParsedCase = {
      ...prev,
      status: c.status === "skip" ? prev.status : c.status,
      retried: prev.retried || c.retried || mixed || undefined,
      ms: c.ms ?? prev.ms,
      message: prev.message ?? c.message,
    };
    byId.set(c.id, merged);
  }
  return [...byId.values()];
}

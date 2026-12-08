import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { deflateRawSync } from "node:zlib";
import {
  parseJUnit,
  analyze,
  addRun,
  emptyHistory,
  prune,
  causesFor,
  renderMarkdown,
  renderBadge,
  unzip,
  globToRegExp,
  levelFor,
} from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n) => readFileSync(join(here, "fixtures", n), "utf8");
const CLI = join(here, "..", "dist", "cli.js");

test("parses jest-junit output", () => {
  const cases = parseJUnit(fx("jest.xml"));
  assert.equal(cases.length, 3);
  const coupon = cases.find((c) => c.name === "Cart applies coupon");
  assert.equal(coupon.status, "fail");
  assert.match(coupon.message, /Exceeded timeout/);
  assert.equal(coupon.ms, 900);
  assert.equal(cases.find((c) => c.name === "Cart legacy").status, "skip");
});

test("parses vitest output with entities", () => {
  const cases = parseJUnit(fx("vitest.xml"));
  assert.deepEqual(cases.map((c) => c.id), ["src/api.test.ts › api > fetches user", "src/api.test.ts › api > parses json"]);
  assert.match(cases[0].message, /TypeError: fetch failed/);
});

test("parses pytest output and keeps the file", () => {
  const [a, b] = parseJUnit(fx("pytest.xml"));
  assert.equal(a.id, "tests.test_db › test_insert_user");
  assert.equal(a.file, "tests/test_db.py");
  assert.equal(a.status, "fail");
  assert.equal(b.status, "pass");
});

test("understands surefire flakyFailure and rerunFailure", () => {
  const cases = parseJUnit(fx("surefire.xml"));
  const placed = cases.find((c) => c.name === "placesOrder");
  assert.equal(placed.status, "pass");
  assert.equal(placed.retried, true);
  assert.equal(cases.find((c) => c.name === "cancelsOrder").status, "fail");
});

test("merges retried cases in one report (Playwright/Jest retries)", () => {
  const [c] = parseJUnit(fx("retries.xml"));
  assert.equal(c.status, "pass");
  assert.equal(c.retried, true);
  assert.match(c.message, /Timeout 5000ms/);
});

function history(seq) {
  // seq: [[sha, {testId: "pass"|"fail"|"retry"}], ...]
  const h = emptyHistory();
  seq.forEach(([sha, results], i) => {
    const at = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
    const cases = Object.entries(results).map(([id, s]) => ({
      id,
      name: id,
      suite: "",
      status: s === "retry" ? "pass" : s,
      retried: s === "retry" || undefined,
      message: s !== "pass" ? "Error: connect ECONNREFUSED 127.0.0.1:5432" : undefined,
    }));
    addRun(h, { id: `r${i}`, sha, at }, cases);
  });
  return h;
}

test("same commit pass+fail is a confirmed flake", () => {
  const h = history([
    ["a", { t: "pass", ok: "pass" }],
    ["a", { t: "fail", ok: "pass" }],
    ["b", { t: "pass", ok: "pass" }],
  ]);
  const r = analyze(h);
  assert.equal(r.flaky.length, 1);
  const f = r.flaky[0];
  assert.equal(f.id, "t");
  assert.equal(f.sameCommit, 1);
  assert.equal(f.fails, 1);
  assert.equal(f.runs, 3);
  assert.equal(f.causes[0].key, "network");
  assert.equal(r.wastedRuns, 1);
});

test("passing on retry is a confirmed flake", () => {
  const r = analyze(history([["a", { t: "retry" }], ["b", { t: "pass" }]]));
  assert.equal(r.flaky.length, 1);
  assert.equal(r.flaky[0].retried, 1);
});

test("flip-flopping across commits is only a suspect", () => {
  const r = analyze(history([["a", { t: "pass" }], ["b", { t: "fail" }], ["c", { t: "pass" }]]));
  assert.equal(r.flaky.length, 0);
  assert.equal(r.suspects.length, 1);
});

test("a regression that stays failing is broken, not flaky", () => {
  const r = analyze(history([["a", { t: "pass" }], ["b", { t: "fail" }], ["c", { t: "fail" }], ["d", { t: "fail" }]]));
  assert.equal(r.flaky.length + r.suspects.length, 0);
  assert.equal(r.broken.length, 1);
});

test("a single failure then fixed is ignored", () => {
  const r = analyze(history([["a", { t: "pass" }], ["b", { t: "fail" }]]));
  assert.equal(r.flaky.length + r.suspects.length + r.broken.length, 0);
});

test("a failing streak on a commit where it also passed stays flaky", () => {
  const r = analyze(history([["a", { t: "pass" }], ["a", { t: "fail" }], ["a", { t: "fail" }], ["a", { t: "fail" }]]));
  assert.equal(r.flaky.length, 1);
  assert.equal(r.broken.length, 0);
});

test("new flakes are flagged against the previous report", () => {
  const h = history([["a", { t: "pass", u: "pass" }], ["a", { t: "fail", u: "fail" }], ["a", { t: "pass", u: "pass" }]]);
  h.lastFlaky = ["t"];
  const r = analyze(h);
  assert.equal(r.flaky.find((f) => f.id === "t").isNew, false);
  assert.equal(r.flaky.find((f) => f.id === "u").isNew, true);
});

test("levels scale with fail rate", () => {
  assert.deepEqual([0.01, 0.1, 0.2, 0.4, 0.9].map(levelFor), [1, 2, 3, 4, 5]);
});

test("cause detection", () => {
  const keys = (m, d = []) => causesFor(m, d).map((c) => c.key);
  assert.deepEqual(keys(["Exceeded timeout of 5000 ms"]), ["timeout"]);
  assert.deepEqual(keys(["listen EADDRINUSE: address already in use :::3000"]), ["shared-state"]);
  assert.deepEqual(keys(["Warning: An update to App inside a test was not wrapped in act(...)"]), ["async"]);
  assert.deepEqual(keys(["expected 1 to be 2"], [10, 12, 11, 3000]), ["slow"]);
  assert.deepEqual(keys(["random order id collided"]), ["random"]);
  assert.deepEqual(keys(["boom 1", "kaboom 2", "splat 3"]), ["shapeshifter"]);
});

test("prune keeps the newest runs", () => {
  const h = history([["a", { t: "pass" }], ["b", { t: "fail" }], ["c", { t: "pass" }]]);
  prune(h, 2);
  assert.deepEqual(h.runs.map((r) => r.id), ["r1", "r2"]);
  assert.equal(h.tests.t.results.length, 2);
});

test("markdown and badge render", () => {
  const r = analyze(history([["a", { t: "pass" }], ["a", { "t": "fail" }]]));
  const md = renderMarkdown(r);
  assert.match(md, /1 flaky/);
  assert.match(md, /\| t\b|\*\*t\*\*/);
  assert.match(renderBadge(r), /flaky tests: 1/);
});

test("glob matching", () => {
  const re = globToRegExp("**/junit-*.xml");
  assert.ok(re.test("junit-1.xml"));
  assert.ok(re.test("a/b/junit-2.xml"));
  assert.ok(!re.test("a/b/other.xml"));
  assert.ok(globToRegExp("reports/*.{xml,junit}").test("reports/x.junit"));
});

test("unzip reads deflated and stored entries", () => {
  const files = [
    ["a/junit.xml", Buffer.from("<testsuites/>"), 8],
    ["readme.txt", Buffer.from("hi"), 0],
  ];
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, data, method] of files) {
    const body = method === 8 ? deflateRawSync(data) : data;
    const nameBuf = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, nameBuf, body);
    central.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  const zip = Buffer.concat([...locals, cd, eocd]);
  const entries = unzip(zip);
  assert.deepEqual(entries.map((e) => [e.name, e.data.toString()]), [["a/junit.xml", "<testsuites/>"], ["readme.txt", "hi"]]);
  assert.equal(unzip(zip, (n) => n.endsWith(".xml")).length, 1);
});

test("CLI: ingest + report + list end to end", () => {
  const dir = mkdtempSync(join(tmpdir(), "flakehunt-"));
  const hist = join(dir, "h.json");
  const pass = `<testsuite name="s"><testcase classname="s" name="flaky one"/><testcase classname="s" name="steady"/></testsuite>`;
  const fail = `<testsuite name="s"><testcase classname="s" name="flaky one"><failure message="Timed out"/></testcase><testcase classname="s" name="steady"/></testsuite>`;
  const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", GITHUB_SHA: "", GITHUB_RUN_ID: "" };
  ["p1", "f1", "p2"].forEach((id, i) => {
    const f = join(dir, `${id}.xml`);
    writeFileSync(f, id.startsWith("p") ? pass : fail);
    execFileSync("node", [CLI, "ingest", f, "--history", hist, "--run-id", id, "--sha", "abc", "-q"], { env });
  });
  const out = execFileSync("node", [CLI, "report", "--history", hist, "--markdown", join(dir, "r.md")], { env, encoding: "utf8" });
  assert.match(out, /1 flaky/);
  assert.match(out, /flaky one/);
  assert.ok(existsSync(join(dir, "r.md")));
  const list = execFileSync("node", [CLI, "list", "--history", hist], { env, encoding: "utf8" });
  assert.equal(list.trim(), "s › flaky one");
  // fail-on new: it was remembered by the last report, so nothing new now.
  const again = spawnSync("node", [CLI, "report", "--history", hist, "--fail-on", "new"], { env });
  assert.equal(again.status, 0);
  const any = spawnSync("node", [CLI, "report", "--history", hist, "--fail-on", "any"], { env });
  assert.equal(any.status, 1);
});

test("CLI: hunt catches a flake by rerunning", () => {
  const dir = mkdtempSync(join(tmpdir(), "flakehunt-hunt-"));
  const script = join(dir, "fake-runner.mjs");
  const out = join(dir, "junit.xml");
  // Fails on odd iterations, passes on even ones.
  writeFileSync(
    script,
    `import { writeFileSync } from "node:fs";
const i = Number(process.env.FLAKEHUNT_ITERATION);
const body = i % 2 ? '<failure message="socket hang up"/>' : "";
writeFileSync(${JSON.stringify(out)}, '<testsuite name="x"><testcase classname="x" name="wobbly">' + body + '</testcase><testcase classname="x" name="solid"/></testsuite>');
process.exit(i % 2 ? 1 : 0);`,
  );
  const res = spawnSync("node", [CLI, "hunt", "-n", "4", "--junit", out, "--history", join(dir, "h.json"), "--", "node", script], {
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    encoding: "utf8",
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /caught a flake: x › wobbly/);
  assert.match(res.stdout, /1 flaky/);
  assert.match(res.stdout, /network/);
});

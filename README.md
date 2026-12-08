# 🏹 flakehunt

**Hunt down the tests that randomly fail.**

flakehunt reads the JUnit XML your test runner already writes, remembers which tests passed and failed across runs, and tells you which ones are flaky, how much they're costing you, and what's probably wrong with them. Each flake shows up as a monster in your bestiary, from a harmless 👻 Wisp to a 🐉 Hydra that breaks half your builds.

Works with **Jest, Vitest, node:test, pytest, Go, JUnit/Maven/Gradle, Playwright, Cypress, PHPUnit** and anything else that speaks JUnit XML. Zero runtime dependencies.

![flakehunt catching three flaky tests](assets/demo.png)

## Why

Flaky tests are the worst kind of bug: they waste CI minutes, train your team to hit "re-run" and ignore red builds, and hide real failures. The tools that track them are mostly paid SaaS. flakehunt is a small, free, local-first alternative you can drop into any repo in a couple of minutes.

## What it does

- 🎯 **Hunt mode**: reruns your suite N times on the same code. Anything that both passes and fails is a confirmed flake. Great before merging a test you don't trust.
- 📜 **History**: ingests a JUnit report from every CI run and spots tests that flip on the same commit, pass only on retry, or keep flip-flopping.
- 🧠 **Likely causes**: reads the failure messages and timings and points at the usual suspects (timeouts, network, shared state, async leaks, clocks, randomness, ordering, resource limits) with a fix hint for each.
- 💥 **Broken vs flaky**: a test that fails every run since a commit is a regression, not a flake, so it's reported separately.
- 🤖 **GitHub Action**: keeps history in the Actions cache, posts the bestiary to the job summary, can keep one "Flaky test bestiary" issue up to date and fail the build on *new* flakes.
- ⏪ **Backfill**: pulls JUnit artifacts from your last N GitHub Actions runs so you get a report on day one.
- 🚧 **Quarantine list**: `flakehunt list` prints flaky test ids/names to feed into your skip list.

## Quick start

> Not on npm yet. Until it is, swap `npx flakehunt` for `npx github:BisheshJoshi/flakehunt`.

### Catch flakes right now (local)

Make your runner write JUnit XML, then let flakehunt rerun it:

```bash
# node:test
npx flakehunt hunt -n 20 --junit junit.xml -- node --test --test-reporter=junit --test-reporter-destination=junit.xml

# Vitest
npx flakehunt hunt -n 20 --junit junit.xml -- npx vitest run --reporter=junit --outputFile=junit.xml

# Jest (npm i -D jest-junit)
npx flakehunt hunt -n 20 --junit junit.xml -- npx jest --reporters=jest-junit

# pytest
npx flakehunt hunt -n 20 --junit junit.xml -- pytest --junitxml=junit.xml
```

Use `--stop-after 1` to stop as soon as one flake is caught, `--verbose` for fix hints and the last error, and `--show-output` to see your runner's output. Each round gets `FLAKEHUNT_ITERATION` in its environment.

Want to see it work first? Clone this repo and run `npm install && npm run build && npm run demo`.

### Track flakes in CI (GitHub Actions)

```yaml
jobs:
  test:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      issues: write # only if you turn on `issue`
    steps:
      - uses: actions/checkout@v4
      - run: npx vitest run --reporter=junit --outputFile=reports/junit.xml

      - uses: BisheshJoshi/flakehunt@main
        if: ${{ !cancelled() }} # run even when tests fail, that's the point
        with:
          junit: reports/**/*.xml
          fail-on: new # fail only when a brand new flaky test shows up
          issue: true  # keep a "Flaky test bestiary" issue up to date
```

| Input | Default | What it does |
|---|---|---|
| `junit` | (required) | JUnit files, folders or globs, one per line |
| `history-key` | `flakehunt` | Cache key prefix. Use different keys for separate suites |
| `summary` | `true` | Post the bestiary to the job summary |
| `fail-on` | `none` | `any` flaky test, only `new` ones, or `none` |
| `issue` | `false` | Create/update one tracking issue, closed when everything is clean |
| `min-runs` | `2` | Ignore tests seen in fewer runs |
| `keep` | `300` | How many runs of history to keep |
| `badge` | | Path to write an SVG badge |

Outputs: `flaky`, `new`, `wasted-runs`.

History lives in the Actions cache, so pull requests read the history from your default branch. Run the action in one job per suite (not in every matrix shard) so the shards don't race each other, or give each shard its own `history-key`.

### Any other CI

```bash
npx flakehunt ingest "reports/**/*.xml"   # after each test run
npx flakehunt report --markdown report.md --fail-on new
```

Persist `.flakehunt/history.json` between runs with your CI's cache. The commit and branch are picked up from GitHub Actions, GitLab, CircleCI, Buildkite and Bitbucket variables, or from git.

### Backfill from past GitHub Actions runs

If your workflow already uploads JUnit reports as artifacts:

```bash
GH_TOKEN=$(gh auth token) npx flakehunt backfill --repo you/your-app --workflow ci.yml --limit 100
npx flakehunt report --verbose
```

## How it decides

| Verdict | Rule |
|---|---|
| **flaky** | Passed and failed on the same commit, or passed only after a retry |
| **suspect** | Flip-flopped pass → fail → pass across different commits |
| **broken** | Fails every run lately and never passed on the newest commit |

The threat level comes from how often it fails: 👻 Wisp (under 5%), 😈 Imp, 🌀 Poltergeist, 💀 Banshee, 🐉 Hydra (45% and up). The list is sorted by how many runs each flake broke, so the top one is the one to fix first.

## CLI reference

```
flakehunt hunt -n 10 --junit <path> -- <test command>
flakehunt ingest <files|dirs|globs...> [--run-id id] [--sha sha] [--branch name]
flakehunt report [--verbose] [--markdown f] [--json f] [--badge f] [--fail-on any|new] [--github-issue]
flakehunt backfill --repo owner/name [--workflow ci.yml] [--artifact glob] [--limit 50]
flakehunt list [--format lines|json|names]

Common: --history <file> (default .flakehunt/history.json), --keep <runs>
```

It's also a library: `import { parseJUnit, analyze, renderMarkdown } from "flakehunt"`.

## Roadmap

- [ ] PR comment: "this PR touches 2 known flaky tests"
- [ ] Auto-quarantine helpers for Jest/Vitest/pytest
- [ ] GitLab and Buildkite backfill
- [ ] HTML dashboard with a flake timeline
- [ ] Smarter cause detection from stack traces

Ideas and PRs welcome!

## License

MIT © Bishesh Joshi

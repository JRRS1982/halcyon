# CI/CD: how a change reaches production

**What:** GitHub Actions runs lint/tests/migration; Vercel deploys independently; production only promotes when both agree.  
**Key points:**
- Eight CI jobs: `lint-and-test`, `integration-tests`, `e2e` (one leg per browser, side by side), `e2e-tests` (passes only when every `e2e` leg did), `mixed-schema-check`, `security-audit`, `lighthouse`, `migrate-prod`
- `migrate-prod` runs `prisma migrate deploy` against production Supabase before Vercel promotes — this is what prevents code reaching an un-migrated schema
- `mixed-schema-check` rejects PRs that bundle migration files with application code changes
- Required checks live in the Vercel dashboard (not this repo) — changing that list changes the release guarantee

Two systems react to a push to `master`, independently:

1. **GitHub Actions** runs `ci.yml` — lint, tests, then `migrate-prod`, which
   applies pending Prisma migrations to production Supabase.
2. **Vercel** builds and deploys, triggered by its own GitHub App. It is *not*
   started by the workflow.

Nothing in this repository sequences them.

## The flow, at a glance

Three gates, passed in order. Gates 1 and 2 *block*: nothing bad gets through.
Gate 3 *detects*: by then the code is live, so it can only tell you. At every
gate, "no" leaves production exactly as it was.

```mermaid
flowchart TD
  PR["Pull request opened or pushed"] --> CI
  CI["CI runs · ci.yml (event: pull_request)<br/>lint-and-test starts at once · mixed-schema-check answers in ~30s<br/>integration-tests and the e2e legs run only if it did not fail · migrate-prod does not run on a PR"]
  CI --> G1
  G1{{"GATE 1 · GitHub ruleset master<br/>Required checks: lint-and-test · integration-tests · e2e-tests · migrate-prod · mixed-schema-check<br/>Branch must be up to date with master · no bypass actors, owner included<br/>Also blocks deleting master and force-pushing to it"}}
  G1 -- "a required check is red" --> X1["PR cannot merge<br/>mixed-schema-check fails in ~30s → both test suites skip, e2e-tests goes red, PR blocked"]
  G1 --> M["Merged to master (event: push)"]
  M -- "two systems react to the same push, independently" --> GH
  M --> V
  GH["GitHub · ci.yml again, now with migrate-prod<br/>runs only if lint, integration and e2e all succeeded"]
  V["Vercel · builds, then HOLDS<br/>its own GitHub App saw the push · not live yet"]
  GH --> G2
  V --> G2
  G2{{"GATE 2 · Vercel Deployment Checks<br/>Must be green: lint-and-test · integration-tests · e2e-tests · migrate-prod<br/>migrate-prod on this list is what stops new code going live against an old schema<br/>Lives in the Vercel dashboard, not in the repo — changing it changes the guarantee"}}
  G2 -- "any red" --> X2["Not promoted<br/>deployment marked failed · production stays as it was"]
  G2 --> P["Promoted → www.balanced.money<br/>the moment users get the new code · Vercel tells GitHub: deployment_status = success"]
  P --> G3
  G3{{"GATE 3 · Post-deploy smoke test · smoke.yml<br/>Triggered only by that deployment_status event — nothing else starts it<br/>Runs against the newly deployed app at www.balanced.money · read-only, no sign-in, no writes"}}
  G3 -- "any red" --> X3["You get an email<br/>the deploy is already live — this gate detects, it cannot block"]
  H["health.yml · every day at 08:00 UTC · NOT part of a release<br/>same /api/health probe as gate 3, different trigger — catches what breaks between releases"]

  classDef gate fill:#0F1116,stroke:#0F1116,color:#FFFFFF
  classDef bad fill:#FBEDED,stroke:#B33B3B,color:#7A1F1F
  classDef ok fill:#E6F3EB,stroke:#1A7A43,color:#0F4D2A
  classDef ghost fill:#F7F7F7,stroke:#D4D4D4,color:#525252,stroke-dasharray:4 3
  class G1,G2,G3 gate
  class X1,X2,X3 bad
  class P ok
  class H ghost
```

## What sequences them: Vercel's Deployment Checks

Vercel promotes a build only once these GitHub checks pass:

`lint-and-test` · `integration-tests` · `e2e-tests` · **`migrate-prod`**

That last one is the whole guarantee. `migrate-prod` declares `needs:` on the
other three, so it always finishes last — if Vercel is not told to wait for it,
Vercel always promotes first.

> **The list lives in the Vercel dashboard and is invisible from this
> repository.** Changing it changes the release guarantee, silently.

`security-audit` is deliberately off the list: a red audit means a new advisory
landed against the lockfile, not that the release is wrong.

## Both failure directions have happened

| | Direction | Cause |
|---|---|---|
| 27 Aug 2026 | old code, new schema | a workflow re-run migrated but **created no deployment**; `/plan` threw |
| 9–14 Sep 2026 | new code, old schema | `migrate-prod` failed; it was **not yet on the Deployment Checks list**, so Vercel promoted 4s after `e2e-tests`. `/budget` was broken for 5 days |

Adding `migrate-prod` to the list (17 Sep 2026) closes the second. **The first is
still open:** if a migration succeeds but promotion does not follow, the fix is a
*new deployment* — Vercel's Redeploy, or another merge. Never a workflow re-run.

## `mixed-schema-check`

Fails a PR that changes `prisma/migrations/**` *and* application code
(`src/**`, `tests/**`). Run locally with `pnpm check:mixed-schema`; the
`mixed-schema-ok` label overrides it.

**What it buys:** clean reverts (reverting a mixed PR deletes the migration file
while the migration stays applied, so `prisma/migrations/` then disagrees with
the database); a red signal while production is still *consistent*, before
anything depends on the missing column; defence in depth if the Deployment
Checks list regresses again; and the precondition for expand → use → contract.

**What it does not buy:** safety. It would not have prevented September — the
Deployment Checks entry does that. And for a `DROP COLUMN` or `RENAME`,
separation *lengthens* the window where old code meets new schema, from minutes
to however long until the follow-up code PR ships. Only expand → use → contract
fixes that, and nothing here can verify you followed it.

### It must be a required check (and has been since 23 Sep 2026)

`integration-tests` and the `e2e` legs declare `needs: [mixed-schema-check]`, so a
violating PR is rejected in ~30s rather than after ~2 and ~8 minutes.
`lint-and-test` stays unchained — fastest job, likeliest to fail, should always
report.

When the check fails, `integration-tests` and the `e2e` legs are **skipped**,
and GitHub counts a skipped required check as *satisfied*. (`e2e-tests` goes red
instead, since it fails unless every leg passed, but `integration-tests` would
still read as satisfied.) So without `mixed-schema-check` in the required list,
a violating PR could merge without its integration tests ever running.

Both chained jobs carry:

```yaml
if: ${{ !cancelled() && needs.mixed-schema-check.result != 'failure' }}
```

Without it, the default "a skipped dependency skips its dependents" rule would
skip them on every push to master — where `mixed-schema-check` never runs.

**That guard alone was not enough.** `migrate-prod` needs those two jobs, and a
job with no status function gets the implicit `success()`, which inspects the
*entire* upstream graph, not just direct dependencies. On 22 Sep 2026 (run
35783204285) all three of `migrate-prod`'s direct needs succeeded and it was
skipped anyway, because `mixed-schema-check` two hops up was skipped. Vercel
promoted — a skipped check satisfies Deployment Checks — with no migration step
having run. Nothing was pending, so nothing broke; the next PR carrying a
migration would have shipped unmigrated.

`migrate-prod` therefore carries its own condition: `!cancelled()` to replace
the implicit `success()`, plus an explicit `result == 'success'` for each direct
dependency. **Any job downstream of `mixed-schema-check` on the master path
needs this**, or the skip reaches it.

### Two wirings that look tighter and are not

- **`needs: [mixed-schema-check]` on `migrate-prod`.** Same skip cascade, with
  nothing left to catch it: `migrate-prod` stops running, a skipped check
  satisfies both gates, and the deploy goes out unmigrated.
- **Adding it to Vercel's Deployment Checks.** It never runs on a master push,
  so it either never arrives or counts as satisfied.

There is also nothing for it to do at release time: by then the merge has
happened, and refusing to migrate *creates* the broken state rather than
preventing it.

## Verifying a release

CI green does not mean deployed. Read the deployment, not the workflow:

```sh
gh api repos/JRRS1982/halcyon/deployments \
  --jq '[.[] | select(.environment=="Production")][0] | "\(.sha[0:7]) \(.created_at)"'
gh api repos/JRRS1982/halcyon/deployments/<id>/statuses --jq '.[].state'
```

Then the running app. Two workflows do this automatically:

| | Question | Trigger |
|---|---|---|
| `health.yml` | is production alive? | daily, 08:00 UTC |
| `smoke.yml` | did *this deployment* work? | `deployment_status` |
| `lighthouse-badges.yml` | how does production score? | `deployment_status` |

The first two probe `GET /api/health` (bearer-gated, `SELECT 1`) expecting
`200 {"ok":true}`.

After each Production deploy, `lighthouse-badges.yml` runs Lighthouse
(mobile, three runs) against production and writes the median scores to the
`badges` branch, which the README's badges read. That branch holds no app, so
Vercel is told not to deploy it, both in master's `vercel.json` (by branch
name) and in a `vercel.json` the workflow writes onto the branch; without
that, every badge commit showed as a failed preview ("No Next.js version
detected"). It never fails on a low score. Regressions are the job
of the `lighthouse` job in `ci.yml`, which builds the PR and fails it if a
public page drops below the scores in `lighthouserc.json`. That job is not a
required check yet.

`smoke.yml` cannot be a step in `ci.yml`: that workflow finishes before Vercel
promotes, so nothing in it can run *after* a deploy. `deployment_status` is the
only signal that the deployed thing changed.

It probes the **production alias** (`www.balanced.money`), not
`deployment_status.target_url`. That URL is the raw `*.vercel.app` deployment
address, which sits behind Vercel Deployment Protection — every request gets a
302 to Vercel SSO and an HTML interstitial. The first real run (619c7df) tested
that login wall, not the app: redirect assertions saw 302 instead of 307, the
health probe got HTML instead of JSON, and `serves /` passed *because the
interstitial is also a 200*. The alias is public, and at `state == success` it
points at exactly the deployment that was promoted.

It fires on **every** production promotion — a merge, a dashboard Redeploy, or a
rollback — and checks out `github.event.deployment.sha` rather than the branch
tip, so a rollback is judged by the spec that shipped with the commit it
promoted. A real run is titled `Post-deploy smoke → Production · <sha>` and its summary
carries the short sha, subject, probed URL and deployment id, so a red row in
the Actions list names the deploy that broke it without opening anything. The
trigger also fires for every preview event, which GitHub cannot filter at the
trigger level; those rows are skipped before a runner is assigned and are
titled `Skipped — Preview deploy success (smoke runs only when a Production
deploy succeeds)` so they explain themselves.

**Two Playwright configs, and they must not overlap.** `playwright.config.ts`
runs `tests/e2e/` against a local dev server and mock Supabase;
`playwright.smoke.config.ts` runs `tests/smoke/` against a deployed URL with no
`webServer`. The folder split (`tests/smoke/` versus `tests/e2e/`) keeps them
apart. Both the `e2e` legs and `smoke.yml` run in the pinned
`mcr.microsoft.com/playwright` image, so no browser install step can hang.
**A 401 means `CRON_SECRET` in GitHub does not match
Vercel's — a drifted secret, not an outage.** `smoke.yml` additionally checks
that signed-out authed routes return **307 → /sign-in**; a **500** there is the
schema/code split.

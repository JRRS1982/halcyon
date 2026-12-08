# AI Category Suggestions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Opt-in AI suggestions (Claude Haiku 5.5) for merchants the category memory cannot suggest, after an import and from a backlog button, shown as AI-marked pencil rows.

**Architecture:** A pure module builds the request and reads the answer (`src/lib/categorise/`); a server-only client wraps `@anthropic-ai/sdk` behind one function (`src/lib/ai/`); one server action, `suggestCategoriesWithAi`, finds eligible rows, checks the switch and the limits, calls the client and writes pencil rows. `commitImport` is unchanged; the import panel calls the action after it returns.

**Tech Stack:** Next.js 16 server actions, Prisma, zod, `@anthropic-ai/sdk` (new), Upstash rate limiter, Jest, Playwright.

**Spec:** [2026-12-08-ai-category-suggestions-design.md](2026-12-08-ai-category-suggestions-design.md)

## Global Constraints

- Model id `claude-haiku-5-5`, exactly. No date suffix.
- Payload per merchant group: `{ merchant: descriptionKey(description), direction: "in" | "out" }`. Categories: `{ ref, name, kind, section }` with `ref` = `c1`, `c2`, …. Nothing else is sent.
- At most `MAX_AI_MERCHANTS_PER_CALL = 100` groups per call; the backlog client runs at most `MAX_AI_ROUNDS = 5` calls per click.
- Rate limits: `ai-suggest` per `userId`, 20 per 24 h, `whenStoreFails: "block"`; `ai-suggest-global`, subject `"all"`, 3,000 per 30 days, `whenStoreFails: "block"`.
- `ANTHROPIC_API_KEY` is optional everywhere (`blankAsAbsent`). Absent means the switch is hidden and the action refuses.
- An AI row is written as `categoryId` set, `isCategoryConfirmed: false`, `isCategorySuggestedByAi: true`. Every user-set category write sets `isCategorySuggestedByAi: false`.
- Memory (`loadCategoryHistory`) never returns a row with `isCategorySuggestedByAi: true` and `isCategoryConfirmed: false`.
- The migration ships alone in PR 1 (mixed-schema check). Everything else is PR 2.
- The Privacy Policy change ships in the same PR as the feature (PR 2), never after.
- Copy: UK English, plain words, one-word labels where possible.

## Review Focus

1. **A row categorised by the user while the AI call is in flight** keeps the user's category. Test in Task 5 (write filters on `categoryId: null`).
2. **The same merchant both in and out** (a refund) is two groups and may get two categories. Test in Task 3.
3. **The model returns a ref it was not given or a merchant it was not asked about**: dropped, no throw (Task 3). **Output that fails the schema** is a `failed` call, not a crash, and changes no rows (Task 5).
4. **The switch turned off, or the key missing**, between page load and click: the action refuses before any call. Test in Task 5.
5. **Undo after re-filing an AI row** puts the AI pencil back, AI tag included. Test in Task 4.

---

## PR 1: schema

### Task 1: Migration for the switch and the AI marker

**Files:**
- Modify: `prisma/schema.prisma` (`UserSettings`, `Transaction`)
- Create: `prisma/migrations/<timestamp>_add_ai_category_suggestions/migration.sql` via `make migrate-create name=add_ai_category_suggestions`

**Interfaces:**
- Produces: `UserSettings.aiCategorySuggestionsEnabled Boolean @default(false)`; `Transaction.isCategorySuggestedByAi Boolean @default(false)`. Both additive with defaults, so the old code runs against the new schema.

- [ ] **Step 1:** Add both columns with a comment each saying what they mean (see spec, "How it shows" and "Switch").
- [ ] **Step 2:** `make migrate-create name=add_ai_category_suggestions`. Expected: one migration with two `ADD COLUMN … NOT NULL DEFAULT false`.
- [ ] **Step 3:** `pnpm check:mixed-schema` passes; `pnpm typecheck` passes.
- [ ] **Step 4:** Commit; open PR 1; merge once green so `migrate-prod` applies it before PR 2.

---

## PR 2: feature

### Task 2: The Anthropic client, env and limits

**Files:**
- Modify: `package.json` (add `@anthropic-ai/sdk`, latest at build time, pinned exactly)
- Modify: `src/lib/env.ts` (optional `ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL`), `.env.example`
- Create: `src/lib/ai/client.ts` (`import "server-only"`)
- Modify: `src/lib/rateLimit/index.ts` (two actions), `docs/engineering/rate-limiting.md` (two table rows)
- Test: `tests/unit/lib/env.test.ts` (extend), `tests/unit/lib/rateLimit/index.test.ts` (extend)

**Interfaces:**
- Produces: `isAiConfigured(): boolean`; `askClaude<T>(input: { system: string; user: string; schema: z.ZodType<T>; maxTokens: number }): Promise<{ ok: true; value: T } | { ok: false; reason: "refused" | "failed" }>`. Uses `client.messages.parse` with `output_config: { format: zodOutputFormat(schema), effort: "low" }`, `timeout: 20_000`, `maxRetries: 1`. A `stop_reason` of `refusal` returns `refused`; any SDK error is logged at error level and returns `failed`.
- Produces: `RateLimitedAction` gains `"ai-suggest"` and `"ai-suggest-global"`.

- [ ] **Step 1: Failing tests.** env: a blank `ANTHROPIC_API_KEY` parses as absent and `isAiConfigured()` is false; set, it is true. rateLimit: the 21st `ai-suggest` in a window is `limited`; `ai-suggest-global` with a throwing store is `unavailable`.
- [ ] **Step 2:** `pnpm test -- env rateLimit` fails.
- [ ] **Step 3:** Implement. Read `typescript/claude-api/tool-use.md` in the claude-api skill for the `zodOutputFormat` import before writing `askClaude`; let the SDK read `ANTHROPIC_BASE_URL` itself.
- [ ] **Step 4:** Tests pass; `pnpm typecheck`.
- [ ] **Step 5:** Commit.

### Task 3: Building the request and reading the answer (pure)

**Files:**
- Create: `src/lib/categorise/aiSuggest.ts`
- Test: `tests/unit/lib/categorise/aiSuggest.test.ts`

**Interfaces:**
- Consumes: `descriptionKey` from `src/lib/transactions/memory.ts`; `LedgerCategory` from `src/lib/transactions/server.ts`.
- Produces:
  - `type MerchantGroup = { merchant: string; direction: "in" | "out"; transactionIds: string[] }`
  - `groupMerchants(rows: { id: string; description: string; amount: number }[]): MerchantGroup[]`: drops rows whose key is `""`, orders by group size descending, so the cap keeps the merchants covering most rows.
  - `buildPrompt(groups: MerchantGroup[], categories: LedgerCategory[]): { system: string; user: string; refs: Map<string, string> }`: `refs` maps `c1…` to category id.
  - `answerSchema`: zod for `{ suggestions: { merchant: string; direction: "in" | "out"; ref: string | null }[] }`.
  - `readAnswer(answer, groups, refs, categories): { transactionIds: string[]; categoryId: string }[]`.

- [ ] **Step 1: Failing tests.**
  - `groupMerchants`: `"TESCO STORES 3421"` and `"TESCO STORES 2211"` both out → one group with both ids; same merchant with one positive amount → a second `in` group.
  - `buildPrompt` payload: parse `user` as JSON and assert `Object.keys` of each merchant entry equal `["merchant", "direction"]` and of each category equal `["ref", "name", "kind", "section"]`; assert no digit appears in any merchant; assert no category id string appears anywhere in `system` or `user`.
  - `readAnswer`: an unknown ref is dropped; a merchant not in `groups` is dropped; `ref: null` is dropped; an `INCOME` category for an `out` group is dropped; an `EXPENSE` category for an `in` group is kept.
- [ ] **Step 2:** Run; fails.
- [ ] **Step 3:** Implement. The `system` prompt says: pick the single best category ref for each merchant from the list, or null when none fits; never invent refs. Keep it under 150 words and free of per-request values, so it can be cached later.
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5:** Commit.

### Task 4: AI rows through memory, ledger and Undo

**Files:**
- Modify: `src/lib/transactions/server.ts` (`loadCategoryHistory` where clause; `LedgerTransaction` gains `isCategorySuggestedByAi: boolean` and the ledger select returns it)
- Modify: `src/lib/transactions/possibleTransfers.ts` (`RowTag` gains `isCategorySuggestedByAi`), `src/lib/transactions/categoryUndo.ts` (`categoryTag` and `transferTag` set it `false`; `tagOf` carries it)
- Modify: `src/app/(app)/transactions/actions.ts`: every write that sets `isCategoryConfirmed: true` with a user-chosen category also sets `isCategorySuggestedByAi: false` (seven sites today; `grep -n "isCategoryConfirmed: true"`), and `restoreRows` restores the flag.
- Modify: `src/app/(app)/transactions/Ledger.tsx` (an "AI" tag beside a pencilled category when the flag is set), `src/lib/transactions/picker.ts` (Suggested line reads "Suggested by AI" for such a row)
- Test: `tests/unit/lib/transactions/categoryUndo.test.ts`, `tests/unit/lib/transactions/picker.test.ts`, `tests/integration/app/(app)/transactions/actions.aiRows.integration.test.ts`

**Interfaces:**
- Produces: `LedgerTransaction.isCategorySuggestedByAi`; `RowTag.isCategorySuggestedByAi`.

- [ ] **Step 1: Failing tests.**
  - Integration `memory skips unapproved AI rows`: seed an AI pencil row for `"NEWSHOP"`; `suggestCategory({ description: "NEWSHOP 12" })` returns `null`. Approve it; it now returns that category.
  - Integration `choosing a category clears the AI mark`: AI row → `setCategory` → row has `isCategorySuggestedByAi: false`. Same for bulk categorise and mark-as-transfer.
  - Integration `undo restores the AI mark`: AI row → `setCategory` → `restoreRows` with the recorded change → row is pencilled, AI-marked, original category.
  - Unit `categoryUndo`: `recordChanges` keeps `isCategorySuggestedByAi: true` in `before`.
  - Unit `picker`: an AI-marked hint renders "Suggested by AI".
- [ ] **Step 2:** `pnpm test` and `pnpm test:integration -- aiRows` fail (check no other DB suite is running first, per CLAUDE.md).
- [ ] **Step 3:** Implement. Memory filter in `loadCategoryHistory`: `NOT: { isCategorySuggestedByAi: true, isCategoryConfirmed: false }`.
- [ ] **Step 4:** Both suites pass, including the existing `restoreRows`, `bulk`, `confirm` and `suggest` suites unchanged.
- [ ] **Step 5:** Commit.

### Task 5: `suggestCategoriesWithAi` server action

**Files:**
- Create: `src/app/(app)/transactions/aiActions.ts` (`"use server"`)
- Test: `tests/integration/app/(app)/transactions/aiActions.integration.test.ts`

**Interfaces:**
- Consumes: Task 2 `askClaude`, `isAiConfigured`, `checkRateLimit`; Task 3 module; `loadCategoryHistory`, `buildCategoryMemory`, `getOrProvisionCategories`, `requireTransactionsEnabled`; `pairPossibleTransfers` for the transfer exclusion.
- Produces: `suggestCategoriesWithAi(input: { batchId?: string }): Promise<AiSuggestResult>` where
  `type AiSuggestResult = { status: "done"; suggested: number; fromMemory: number; noFit: number; remaining: number } | { status: "off" } | { status: "limited" } | { status: "failed" }`.
  `remaining` is how many eligible merchant groups were left beyond the cap.

Order inside the action: switch and key → eligible rows (user's, live, no category, no transfer, in `batchId` if given, not a side of a possible transfer) → memory pass (writes plain memory pencil rows, `fromMemory`) → group → if no groups, `done` → `ai-suggest`, then `ai-suggest-global` → `askClaude` → `readAnswer` → one `$transaction` of `updateMany` per category, each filtered on `id in …, userId, categoryId: null, transferAccountId: null, deletedAt: null` → `revalidatePath` for `/transactions`, `/budget`, `/dashboard`.

Mock `@/lib/ai/client` in this suite (the auth boundary and limiter are mocked as in the other transaction suites; the store is `fakeRateLimitStore`).

- [ ] **Step 1: Failing tests.**
  - `refuses when the switch is off` → `{ status: "off" }`, `askClaude` not called.
  - `refuses when no key` (`isAiConfigured` false) → `off`.
  - `writes AI pencil rows` → rows get the category, `isCategoryConfirmed: false`, `isCategorySuggestedByAi: true`.
  - `memory first`: a merchant approved since the import gets the memory category, unmarked, and is not in the prompt.
  - `leaves user-filed rows alone`: `askClaude` mock categorises a row via Prisma before resolving; that row keeps the user's category.
  - `never touches another user's rows`.
  - `skips possible transfers`: a matching out/in pair across two accounts is not sent.
  - `limited` once the user's 20 calls are spent; `askClaude` not called on the 21st.
  - `failed` when `askClaude` returns `failed` (including output that failed the schema); no rows change.
  - `refused` from `askClaude` → `done` with `suggested: 0` and `noFit` equal to the number of groups sent.
  - `remaining` is 20 when 120 groups are eligible.
- [ ] **Step 2:** Run; fails.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Passes.
- [ ] **Step 5:** Commit.

### Task 6: Settings switch

**Files:**
- Modify: `src/app/(app)/settings/actions.ts` (`toggleAiCategorySuggestions(enabled: boolean)`, same shape as `toggleTransfers`, revalidates `/transactions` and `/settings`)
- Modify: `src/app/(app)/settings/page.tsx`, `SettingsForm.tsx` (switch and disclosure line, rendered only when `isAiConfigured()`, passed in as a prop from the page)
- Modify: `src/lib/settings/server.ts` (`getCurrentUserSettings` returns the column)
- Modify: `docs/features/settings.md`
- Test: `tests/unit/app/(app)/settings/SettingsForm.test.tsx` (extend), `tests/integration/app/(app)/settings/actions.integration.test.ts` (extend)

- [ ] **Step 1: Failing tests.** Component: with `isAiAvailable` false there is no "Suggest categories with AI" switch; true, the switch and the line "Sends merchant names (with numbers removed), whether money went in or out, and your category names to Anthropic. Never amounts, dates, account names or your email." are shown. Integration: the toggle writes the column; default is `false` for a new user.
- [ ] **Step 2–4:** Fail, implement, pass.
- [ ] **Step 5:** Commit.

### Task 7: After-import and backlog triggers

**Files:**
- Modify: `src/app/(app)/transactions/ImportPanel.tsx` (after `commitImport`, when the switch is on and rows were left uncategorised, call `suggestCategoriesWithAi({ batchId })` and show its outcome in the result notice)
- Modify: `src/app/(app)/transactions/actions.ts`: `commitImport`'s `ImportResult` gains `batchId: string | null` and `uncategorised: number` (both already known there)
- Modify: `src/app/(app)/transactions/LedgerControls.tsx` (the "Suggest categories" button beside Approve all, shown when the switch is on and uncategorised rows exist; loops up to `MAX_AI_ROUNDS` while `remaining > 0` and status is `done`)
- Create: `src/lib/categorise/aiNotice.ts`: `aiNotice(result: AiSuggestResult): string` (pure)
- Test: `tests/unit/lib/categorise/aiNotice.test.ts`, `tests/unit/app/(app)/transactions/ImportPanel.ai.test.tsx` (feature level: action and router mocked)

- [ ] **Step 1: Failing tests.** `aiNotice`: `limited` → "You've used today's AI suggestions. Try again tomorrow."; `failed` → "Couldn't get AI suggestions just now."; `done` with `suggested: 12, noFit: 3` → "12 suggested by AI. No fit for 3." Feature: with the switch off the import never calls the action; on, it calls it once with the new `batchId`; the backlog button calls again while `remaining > 0`, at most five times.
- [ ] **Step 2–4:** Fail, implement, pass.
- [ ] **Step 5:** Commit.

### Task 8: Privacy Policy and docs

**Files:**
- Modify: `src/app/(app)/privacy/PrivacyPolicy.tsx`: short version ("Six service providers … Supabase, Vercel, Resend, Upstash, ImprovMX and, if you turn on AI suggestions, Anthropic"); processors table row; lawful-basis item (consent, withdrawn by the switch); automated-decision paragraph (replace "nothing outside your own account is used to make it"); a sentence that a merchant name can be a person's name.
- Modify: `docs/data-privacy-statement.md` (Anthropic in the processors list), `docs/features/transactions.md` (an "AI suggestions" section under Auto-categorisation), `src/app/(app)/how-its-built/HowItsBuilt.tsx` (the memory card adds that AI is asked only for merchants memory cannot place, and only if switched on), `CLAUDE.md` feature map (one clause on `transactions/`)
- Test: `tests/e2e/legal.spec.ts` (extend)

- [ ] **Step 1: Failing test.** `/privacy` lists Anthropic in the processors table and no longer contains "nothing outside your own account".
- [ ] **Step 2–4:** Fail, edit, pass (`make test-e2e name=legal`).
- [ ] **Step 5:** Commit.

### Task 9: End-to-end journey with a mocked Anthropic

**Files:**
- Modify: `tests/e2e/_mock/supabase.mjs`: a `POST /v1/messages` handler that answers from the request's merchants with a fixed map (`"greggs" → the ref named "Eating out"`, anything else `null`) in the structured-output shape, and counts calls (`GET /_ai/calls`, reset per test)
- Modify: `playwright.config.ts`: `ANTHROPIC_API_KEY: "sk-ant-test-for-e2e"`, `ANTHROPIC_BASE_URL: mockSupabaseURL`
- Create: `tests/e2e/ai-suggestions.spec.ts` (server-action journey: gate with `test.skip(browserName !== "chromium", …)` and add it to the gated list in `CLAUDE.md`)

- [ ] **Step 1: Failing spec.**
  - Switch on in Settings → import a CSV with `GREGGS 1234` and `UNKNOWN LTD` → `GREGGS 1234` shows "Eating out" in pencil with the AI tag; `UNKNOWN LTD` stays uncategorised; the notice says "1 suggested by AI. No fit for 1."
  - Approve it → import another CSV with `GREGGS 5678` → it is pencilled from memory, no AI tag, and the mock's call count did not rise.
  - Switch off → import → call count unchanged.
- [ ] **Step 2–4:** Fail, implement the mock, pass (`make test-e2e name=ai-suggestions browser=chromium`).
- [ ] **Step 5:** `pnpm verify`, `pnpm test:integration`, full `pnpm test:e2e` (alone, per the shared-DB warning). Commit; open PR 2 as draft.

## Rollout

1. PR 1 (migration) merges and deploys. Nothing visible.
2. PR 2 merges with no `ANTHROPIC_API_KEY` in Vercel. The switch is hidden; the Privacy Policy already names Anthropic, which is accurate because the provider is named as optional.
3. Owner: create an Anthropic workspace for Balanced Money, set its monthly spend limit (suggest $10), accept the DPA in Anthropic's Commercial Terms, add `ANTHROPIC_API_KEY` to Vercel **Production** only, redeploy.
4. Owner turns the switch on for their own account and runs the backlog button on the 486 waiting rows. Check the Anthropic console usage matches the estimate.

# AI category suggestions: design

**Status:** Not yet built. Design for review, 8 Dec 2026.
**Plan:** [2026-12-08-ai-category-suggestions-plan.md](2026-12-08-ai-category-suggestions-plan.md)

## Why

A first import, or a backlog like the owner's 486 rows waiting, is mostly merchants the app has never seen. Today a suggestion only comes from the user's own history (`src/lib/transactions/memory.ts`: the category this merchant was last filed under), so a new user starts with every row uncategorised. An AI suggestion fills that first-import gap. After one approval, memory takes over and the AI is never asked about that merchant again.

## Goals

- Suggest a category for merchants that memory cannot, after an import and on demand for rows already waiting.
- Suggestions look and behave like today's pencil suggestions, marked as AI, and nothing is final until the user approves it.
- Send as little as possible: no amounts, dates, account names, email, user id, or reference digits.
- Opt-in per user, off by default, with what is sent and to whom stated beside the switch.
- Bounded cost and abuse: a per-user allowance and an app-wide monthly cap.

## Non-goals

- No AI categorisation without the user turning it on, and no silent approval.
- No AI anywhere else (budget notes, plan, quick-entry line). The quick-entry `suggestCategory` stays memory-only.
- No training, fine-tuning or stored model. The prompt is built fresh each call.
- No re-suggesting rows that already have a category or a transfer, pencilled or not.

## Anti-goals (would be a failure even if it worked)

- An unapproved AI guess becoming "Filed here last time" for the next import. Memory must never learn from an AI pencil row.
- Anything reaching Anthropic for a user who has the switch off, or before the Privacy Policy names Anthropic.
- An import that fails, or waits, because the AI is slow or down.
- A failure that looks like "no suggestions found". When a call fails or a limit is hit, the user is told.

## Constraints from the codebase

- **Pencil counts.** A pencilled row (`categoryId` set, `isCategoryConfirmed = false`) already counts in budget and dashboard actuals. Approval only records agreement.
- **Memory reads pencil rows.** `loadCategoryHistory` returns pencilled and approved rows alike. Today that is harmless, because a pencilled row's category came from memory in the first place. An AI pencil row would not have, so memory has to skip it.
- **Mixed-schema check.** CI rejects a PR that changes `prisma/migrations/**` together with `src/**` or `tests/**`. The migration ships in its own PR first.
- **Rate limiter** (`src/lib/rateLimit/index.ts`): fixed windows in Upstash, keyed on a SHA-256 of the subject, per-action `whenStoreFails`. With no store configured (local, CI, preview) it allows everything.
- **Optional env pattern** (`src/lib/env.ts`): optional services use `blankAsAbsent` and an `isXConfigured()` check, so local, CI and preview run without the key.
- **Privacy docs** (`docs/data-privacy-statement.md`): any AI provider must be named in the Privacy Policy before shipping. The live policy currently says category suggestions use "nothing outside your own account", which becomes false.
- **Undo** (`src/lib/transactions/categoryUndo.ts`) snapshots what a row held before a change. Any new column that describes the category must travel through that snapshot, or Undo silently loses it.
- **No AI SDK yet.** This adds `@anthropic-ai/sdk`, the one new dependency.

## Approaches considered

1. **Inline in `commitImport`.** Call the model inside the import action, before the rows are written, so they land already pencilled. One round trip, but the import waits on an outside service, its failure modes leak into a transaction that today never fails for outside reasons, and the backlog button still needs a second path.
2. **A separate action, run after the import and from the backlog button (chosen).** `commitImport` stays as it is. When it returns and the switch is on, the import panel calls `suggestCategoriesWithAi({ batchId })`. The backlog button calls the same action without a batch. One code path, the import never waits on the AI, and a failure only affects the suggestions.
3. **A background job** (cron or queue) that fills suggestions later. Survives a closed tab, but adds moving parts this app does not have and makes the result arrive at an unknown time. Out of proportion for a call that takes a few seconds.

Approach 2 is the recommendation: the smallest change that keeps imports independent of the AI.

## The design

### Switch

`UserSettings.aiCategorySuggestionsEnabled Boolean @default(false)`. Named to match its neighbours (`transactionsEnabled`, `monthlyReminderEnabled`) rather than the `is` prefix, since it sits in that row of toggles *(builder's call; easy to rename before the migration ships)*.

Settings → Transactions shows "Suggest categories with AI", with one line under it:

> Sends merchant names (with numbers removed), whether money went in or out, and your category names to Anthropic. Never amounts, dates, account names or your email.

The switch is shown only when the server has an Anthropic key (`isAiConfigured()`). With no key, which is every environment until the owner adds it, the feature does not exist for users. That is the rollout gate.

Turning it off stops new calls. AI suggestions already on rows stay, as suggestions to approve or change.

### Which rows

A row is eligible when it is the user's, live, has no category and no transfer. Pencilled rows already have a memory suggestion and are left alone.

Before calling the model the action re-runs memory over the eligible rows. Anything memory can now suggest (because the user approved a sibling row since the import, say) gets the memory suggestion, not an AI one.

Rows that form one side of a possible transfer (`pairPossibleTransfers`, not dismissed) are also left out, so money moved between the user's own accounts is never pencilled as spending *(builder's call)*.

The write is `updateMany` filtered on `categoryId: null, transferAccountId: null`, so a row the user categorised while the call was in flight keeps the user's choice.

The rest are grouped by **merchant key and direction**: `descriptionKey(description)` (lowercase letters only, digits and punctuation stripped) plus `in` or `out`. Each group is sent once, and its answer is applied to every row in it.

### What is sent

One request per call, at most 100 merchant groups:

- the merchant key (already free of digits, so card numbers and references never leave);
- `in` or `out`;
- the user's live categories as `{ ref, name, kind, section }`, where `ref` is a short index (`c1`, `c2`, …), never the database id.

Nothing else. A unit test asserts the exact shape of the payload, so a new field cannot slip in.

### Model and call

- `claude-haiku-5-5` through `@anthropic-ai/sdk`, server-only (`src/lib/ai/`), key in `ANTHROPIC_API_KEY` (Vercel, Production only).
- Structured output: a JSON schema of `[{ merchant, direction, ref | null }]`, so the answer is parsed, never string-matched. The model may answer `null` for "no good fit".
- Low effort, a short `max_tokens`, a 20-second timeout and one retry.
- A `refusal` stop reason, an unknown `ref`, or a merchant that was not asked about is dropped, not guessed at.
- An `INCOME` category on money going out is dropped. Money coming in may get an expense category, since refunds are common.

### How it shows

- An AI suggestion is a pencil row like any other: `categoryId` set, `isCategoryConfirmed = false`, plus `Transaction.isCategorySuggestedByAi = true`.
- The ledger marks those rows with a small "AI" tag beside the pencilled category. The picker's Suggested line reads "Suggested by AI" instead of "Filed here last time (date)".
- Approve, Approve all, the headline count and Undo work exactly as today.
- **Memory ignores a row that is both AI-suggested and unapproved.** Once approved it is the user's own filing, so the next import's memory picks it up and the AI is not asked again.

What the new column means: "the category on this row came from the AI". Any write where the user sets a category clears it. Approval keeps it, so unapproving an AI row returns it to an AI pencil row. The Undo snapshot carries it.

**Owner's decision (8 Dec 2026):** an unapproved AI suggestion counts in the budget straight away, as a memory suggestion does. The alternative, holding it in a separate `suggestedCategoryId` with the row left uncategorised until approved, was turned down: it needs a second kind of suggestion through the ledger, Approve all and the "to approve" count, for a wrong guess that is one click to fix either way.

### When it runs

- **After an import:** if the switch is on and the import left rows uncategorised, the import panel calls the action with the new `batchId`, shows "Suggesting categories…" in the result notice, then refreshes the ledger.
- **Backlog:** a "Suggest categories" button in the controls card, shown when the switch is on and there are uncategorised rows. Each click processes up to 100 merchant groups. The client repeats while more remain, at most five rounds, and stops early on any limit or error.

### Limits and cost

- **Per user:** a new rate-limit action `ai-suggest`, keyed on `userId`, 20 calls a day, `whenStoreFails: "block"`.
- **App-wide:** `ai-suggest-global`, one fixed subject, 3,000 calls per 30 days, `whenStoreFails: "block"`. The per-call cap (100 merchants, about 4,000 tokens in and 2,000 out) makes this a spend cap: about $0.0014 a call at Haiku 5.5's $0.10 / $0.50 per million tokens, so at most about $4 a month.
- **Provider backstop:** a monthly spend limit on the Anthropic workspace (owner, in the Anthropic Console).
- **Typical cost:** a first import of 200 merchants is two calls, well under £0.01. Repeat imports cost close to nothing, because memory answers.

### Failure

The import itself never fails because of the AI. The suggestion step reports what happened:

- limit reached: "You've used today's AI suggestions. Try again tomorrow."
- call failed or timed out: "Couldn't get AI suggestions just now." and an error-level log line;
- refusal or no fits: "No suggestions for N merchants."

This departs from the draft's "quietly falls back": the owner prefers failures to be visible. Memory suggestions are unaffected either way.

### Privacy

In the same PR as the feature:

- Privacy Policy: Anthropic added to the processors table ("Suggests categories, if you turn it on" / "Merchant names with numbers removed, money in or out, and your category names; never amounts, dates, account names or your email"). The short version's provider count goes from five to six. A new lawful-basis line: AI suggestions, basis consent, withdrawn by turning the switch off. The automated-decision paragraph is rewritten: memory suggestions use your own history; if you turn on AI suggestions, merchants memory does not know are sent to Anthropic; either way nothing is final until you approve it.
- The Privacy Policy states that a merchant name can be a person's name, for a payment to someone.
- `docs/data-privacy-statement.md` lists Anthropic as a processor.
- Export and deletion need nothing new: the two columns sit on tables the export and the delete paths already read whole.

## Left to the builder

- Exact prompt wording, within the shape above.
- Copy for the AI tag and notices, following the repo's one-word-label and plain-English rules.
- Whether the backlog button lives in the controls card or the page header, following the Approve all precedent.

# ADR-005: AI Category Suggestions

- Status: Accepted
- Created by: @jrrs1982
- Date: 2026-12-09
- Decision maker: @jrrs1982
- Technical Story: [PR #302](https://github.com/JRRS1982/halcyon/pull/302) (schema) and the feature PR that follows it

**Decision:** When the user switches it on, merchants that their own category memory cannot place are sent to Anthropic's Claude Haiku 5.5. The model suggests a category from the user's own list. The suggestion is pencilled, its Approve button says it came from the AI, and it is not final until the user approves it. The feature is off by default, sends no amounts, dates, accounts or identity, skips rows that look like payments between people, and is capped per user and across the app.

## Context

Imports are categorised from the user's own history (`src/lib/transactions/memory.ts`). Memory only knows merchants the user has filed before. A new user starts with an empty history, and every import brings merchants they have never seen, so these rows arrive uncategorised and have to be filed one by one. A language model can usually tell that "GREGGS" is eating out. To do that, though, data leaves the app for a processor the Privacy Policy did not name, and the policy promised that nothing outside the user's account was used for suggestions. This ADR records what is sent, and why, so that the policy and the code stay in step.

## Decision

### Provider

- **Anthropic API, `claude-haiku-5-5`** (`src/lib/ai/client.ts`, `AI_MODEL`). Classifying a short merchant name is a small task, and Haiku is the cheapest current model that does it reliably.
- **Structured output.** The request uses `output_config.format` from the answer's zod schema at `effort: "low"` with thinking disabled: picking from a list needs none, and it was most of the answer's tokens. The reply is still parsed and validated with `answerSchema.safeParse`, so a reply that fails validation is a failure and is never pencilled.
- **Calls.** Timeout 30 s, one retry. Refused credit (402, or a 400 saying the credit balance is too low) and a bad key (401, 403) are the owner's account, not the request: the run stops and the owner is emailed, at most once a day. The server key is `ANTHROPIC_API_KEY` and is optional everywhere. Without it the Settings switch is hidden and the action answers `off` (`isAiConfigured`).

### Opt-in, off by default

- `UserSettings.aiCategorySuggestionsEnabled` defaults to `false`. The switch sits in Settings → Transactions, and its hint states plainly what is sent and to whom.
- The legal basis is **consent**. The user gives it by turning the switch on and withdraws it by turning it off, which stops anything further being sent.
- Only the user's own actions start a run, and only while the switch is on:
  - an import, once it has committed;
  - the ledger's **Suggest categories** button.
- The calls themselves happen just after the response, through Next's `after()` within the page's 90-second `maxDuration`, so the import is never held up and the rows fill in while the user watches. No scheduled job or queue sends anything.

### Exactly what is sent

The whole request is built by `buildPrompt` in `src/lib/transactions/aiSuggest.ts`. It sends:

- **Merchant names as `descriptionKey` makes them**: lowercased, with every digit and punctuation mark removed. That strips card numbers, references and dates embedded in a description. A card payment's town and country, which banks pad onto the end in their own columns, are dropped too, so "PRET A MANGER  BRISTOL  GBR" is sent as "pret a manger". Rows are grouped by merchant and direction, so each name is sent once.
- **Direction**, `in` or `out`.
- **The user's category names**, with their kind (`income` or `expense`) and budget section. Each carries a short ref (`c1`, `c2`, …) in place of its database id.
- A fixed system prompt.

It never sends:

- amounts or dates;
- account names;
- notes, or CSV columns the user kept;
- database ids, the user id, the email address, or anything else about the user;
- the rows below.

### Rows that look like payments between people are not sent

`looksLikePersonalPayment` in `src/lib/transactions/aiSuggest.ts` holds the rule, and `tests/unit/lib/transactions/aiSuggest.test.ts` tests it. `groupMerchants` drops every row it matches, so the row never reaches the prompt and can only ever be categorised from memory. A row is skipped when:

- **Its description starts with `to ` or `from `.** Transfer apps write "To Jane Doe".
- **Its description starts with a title**: `mr`, `mrs`, `ms`, `miss`, `mx` or `dr`, followed by a name.
- **Its description starts with initials and then a word**, as in "J SMITH" or "J R SMITH 1234". Dots are removed first, and words are split on whitespace only, so "M&S" is not read as initials.
- **Its description is a bare name**: two or three words, ignoring any with a digit and the word `ref`, where the first is a common first name from `FIRST_NAMES` (`src/lib/transactions/firstNames.ts`), as in "JANE DOE" or "PRIYA PATEL REF 12". Names that are also everyday words or brands (Will, Rose, Max, Jack, Mark, Grace, …) are left off the list, so "ROSE GARDEN CAFE" and "MAX FASHIONS" still go to the model. Matching every two-word capitalised description instead would hold back most merchants ("BRITISH GAS", "COSTA COFFEE"). A shop named after its founder, such as "JOHN LEWIS", is held back, and memory files it from then on.
- **Its description, or any column the user kept from the CSV (`extra`), contains a payment-type word**: `fp`, `fpi`, `fpo`, `tfr`, `trf`, `transfer`, `sto`, `s/o`, `so`, `bgc`, `bacs`, `paym`, `p2p`.
- **The same text contains a payment-type phrase**: `faster payment(s)`, `standing order`, `bank giro`, `payment to`, `payment from`.

The rule is broad on purpose. A real merchant caught by it costs one manual filing, and from then on memory handles it. A person's name sent to a US processor cannot be taken back. The rule cannot catch everything: a bare name whose first name is not on the list is still sent, and a sole trader may trade under their own name. The Settings switch and the Privacy Policy both say so.

The action also leaves out rows that are part of a possible transfer pair (`possibleTransferIds`), and rows that already have a category or a transfer.

### Limits and the spend cap

- **Batches:** 20 merchants first, then at most 100 per call (`FIRST_BATCH_MERCHANTS`, `MAX_AI_MERCHANTS_PER_CALL`), three in flight at once.
- **At most 5,000 candidate rows read** per run. These are the newest uncategorised rows.
- **Limits count merchants, not presses.** A run is charged its merchant count up front, so one large import cannot outspend a small one by the same click.
- **Per user:** 1,500 merchants a day. This is the `ai-suggest` rate-limit action.
- **Whole app:** 150,000 merchants per 30 days. This is the `ai-suggest-global` action, and it is the spend cap.
  - Haiku 5.5 costs $0.10 per million input tokens and $0.50 per million output tokens.
  - **A typical call** costs about $0.001. With the 41 default categories and 100 merchants, the prompt is about 9,800 characters, which is roughly 4,000 input tokens. With thinking off and the answer grouped by category, the answer is a few hundred output tokens.
  - **The most a call can cost** is about $0.004. A user at the 500-category maximum sends about 20,000 input tokens ($0.002). The answer is capped at 4,096 output tokens ($0.002).
  - 150,000 merchants is 1,500 full calls, so the cap holds spend to at most about $6 a month, and typical use is well under that. A user without an account cannot make a call at all.
- **Both limits fail closed** (`whenStoreFails: "block"`). If Upstash is unreachable, no run starts and the user is told the AI could not be reached.
- **No store means no calls in production.** With no Upstash configured at all, the limiter normally allows everything. For these two buckets in production (`NODE_ENV=production`, which includes Vercel previews), it answers `unavailable` instead (`isRefusedWithoutStoreInProduction`), so a deploy that has the key but no Upstash makes no calls. Local dev and the e2e suite, which have no store, are unaffected.
- **Backstop:** the owner also sets a monthly spend limit on the Anthropic workspace that the key belongs to.

### How a suggestion is treated: option A

- **An AI suggestion is a pencilled category** (`isCategoryConfirmed = false`) with `isCategorySuggestedByAi = true`.
- **It counts in the budget at once**, like a memory suggestion.
- **The Approve button's hover text says "Suggested by AI"**, as does the picker's suggestion. There is no separate tag in the row: it added noise to every AI row without changing what the user does.
- **Approving keeps the mark.** Any category the user sets, including the same one, clears it. Every write path in `transactions/actions.ts` sets the flag to `false`.
- **Undo restores the flag** with the rest of the row (`RowTag`).
- **Memory ignores an AI row until it is approved.** `loadCategoryHistory` excludes rows that are both unconfirmed and AI-suggested, so a wrong guess cannot teach itself to the next import.
- **Memory goes first.** It is re-run just before the call, and only what it cannot answer is sent.
- **No fit is remembered.** A merchant the AI leaves out gets `Transaction.aiNoFitAt`. A run after an import skips such merchants, so the next import does not pay to ask again; **Suggest categories** asks again on purpose.

### Prompt injection

A merchant name comes from a bank statement, so in principle a third party can write it. The system prompt tells the model to treat names as data. More importantly, the answer can only choose among refs the request offered. `readAnswer` drops:

- unknown merchant ids;
- unknown refs;
- duplicates;
- an income category on money going out.

So the worst a hostile name can do is get a wrong category pencilled on its own rows, and that waits for the user's approval.

### Retention and transfer

- Anthropic processes requests in the United States. The transfer is covered by the UK International Data Transfer Addendum to the EU Standard Contractual Clauses in Anthropic's Data Processing Addendum, which is incorporated into its Commercial Terms.
- Under Anthropic's API terms, as last updated on 1 July 2026, inputs and outputs are deleted within 30 days, with two exceptions: a request flagged under its Usage Policy is kept for up to 2 years, and data may be kept longer where the law requires.
- API data is not used for training.
- The Privacy Policy lists Anthropic as the sixth processor and states all of this.

## Considered Alternatives

- **Calling the model inside `commitImport`.** Rejected because it holds the import's transaction open across network calls of up to 30 seconds each, and it makes a failed AI call fail the import. The import commits first and the run follows.
- **Calls driven from the open page**, a round per request until the backlog is done. Built first, and replaced: the user watched a single slow call, the whole import waited on it, and closing the tab stopped the work.
- **A queue or scheduled worker.** Rejected because nothing in the app runs one and it would be new infrastructure. `after()` gives the same "answer now, work after" within the request's own time limit, and a run that outlives it is read as failed after three minutes.
- **A separate `suggestedCategoryId` column**, keeping AI guesses out of the budget until approved. Rejected because the budget would read differently from the ledger, which shows the category, and because a second category field doubles every write path that options B and C would have needed. Option A reuses the existing pencil, and its only cost is one boolean.
- **Other providers or a self-hosted model.** Rejected because they would add a second vendor relationship or infrastructure the app does not have. Anthropic's API terms already give 30-day deletion and no training by default.
- **A merchant list or rules shipped with the app.** Rejected because it goes stale, it is UK-bank-specific, and it would still miss the long tail that is the actual problem.

### Consequences

- **Good:**
  - New users get most of a first import categorised without filing it by hand.
  - Nothing changes for anyone who leaves the switch off.
- **Good:** every guess stays visible, reversible and out of memory until it is approved.
- **Bad:**
  - A new processor, so the owner has a DPA to keep and the Privacy Policy has a US transfer to state.
  - A small recurring cost.
- **Bad:** the personal-payment rule is a heuristic. It will skip some merchants, and it cannot promise to catch every name.
- **Neutral:**
  - Without `ANTHROPIC_API_KEY` the feature does not exist: the switch is hidden and no call can be made.
  - Tests run against a mocked client, or in e2e against a mock `/v1/messages` endpoint, so CI needs no key.

# AI category suggestions

**What:** An opt-in switch that lets the ledger ask Anthropic's Claude Haiku 5.5 for categories that the user's own history cannot suggest. Off by default. The decision record, including exactly what is sent, is [ADR-005](../adrs/adr-005-ai-category-suggestions.md).
**Key points:**
- Turn it on in Settings → Transactions with **Suggest categories with AI**. The switch is shown only when the server has `ANTHROPIC_API_KEY`.
- Only merchants that memory cannot place are sent. Each is sent as a merchant name with its numbers removed, plus whether the money went in or out, together with the user's category names.
- Rows that look like payments to or from people are not sent (`looksLikePersonalPayment`). It is a heuristic, so a name it does not recognise can get through.
- An answer arrives in pencil, like a memory suggestion. Its Approve button says it came from the AI. Memory ignores it until the user approves it.
- A run starts after an import or from the ledger's **Suggest categories** button. The import finishes at once; the AI's answers fill in afterwards, newest merchants first, while a three-dot loader sits in each row still waiting.

## When it runs

- **After an import.** Once `commitImport` has committed and left rows uncategorised, `ImportPanel` calls `onImported(batchId)`, which `TransactionsView` wires to the ledger's run (`useAiRun`) only while the switch is on. The run covers that batch's empty rows and skips merchants the AI already found no fit for.
- **From the ledger.** The **Suggest categories** button sits in the review actions beside **Approve all**. It is shown while there are uncategorised rows or a run is going, and reads **Suggesting…** (and ignores presses) while one is. It covers every empty row, and asks again about merchants that had no fit before.

Only one run per user is live at a time. Starting a second answers `running` with the first run's id, so the ledger follows that one instead.

## What a run does

`startAiSuggestions` (`src/app/(app)/transactions/aiActions.ts`) answers quickly and hands the slow part to Next's `after()`, which runs it once the response has gone, within the page's `maxDuration` of 90 seconds. The work is in `src/lib/transactions/aiRun.ts`.

Starting (`startRun`), before the response:

1. Answers `off` if Transactions or the switch is off, or the key is missing.
2. Answers `running` if the user already has a live run.
3. Reads the newest empty rows, up to 5,000, leaving out rows that are part of a possible transfer pair.
4. Runs memory again. Rows that memory can now answer get an ordinary memory suggestion and are not sent.
5. Groups the rest by merchant and direction, newest first, and drops personal payments (`groupMerchants`). After an import it also drops merchants with a row marked `aiNoFitAt`. If none are left it answers `nothing`.
6. Charges both rate limits by the number of merchants: 1,500 merchants a day per user, and 150,000 per 30 days for the whole app. Over the first it answers `stopped` with `limited`; over the second, `paused`. Both fail closed, and in production both refuse when Upstash is not configured (`failed`).
7. Writes an `AiSuggestRun` listing the rows it will ask about, and answers `started`.

Running (`executeRun`), after the response:

- Splits the merchants into batches: 20 first, so the top of the ledger fills quickly, then 100 at a time (`batchMerchants`). Up to three batches are in flight at once.
- Each answer is pencilled onto rows that are still empty, so a category the user picked meanwhile stands. Merchants the AI left out get `aiNoFitAt`. A refusal counts as no fit for the whole batch. The run's counts go up as each batch lands.
- A batch that fails (timeout, outage, bad reply) leaves its rows empty and the others carry on. An account problem (no credit, bad or revoked key) stops the run and emails the owner, at most once a day, at `OWNER_ALERT_EMAIL` (`alertOwnerAiUnavailable`).
- The run closes as `DONE` if any batch answered, otherwise `FAILED`, with a stop reason when one applies.

## In the ledger

- **Waiting rows show three dots** in the category cell. `page.tsx` asks `waitingRows` which rows on screen the live run is still to fill: listed in the run, still empty, and not yet answered with no fit.
- **The ledger follows the run.** `useAiRun` reads it every 1.5 seconds with `readAiSuggestions` and refreshes the page whenever more answers have landed, so rows fill in batch by batch. A run that is still `RUNNING` three minutes after it started was killed and reads as failed, so the dots never spin for ever.
- **One line says how it went**, under the button (`startNotice`, `runNotice` in `src/lib/transactions/aiNotice.ts`), for example "Suggested categories for 12 rows. Check the pencilled ones and approve them. 3 merchants had no good fit and are left for you." A limit or failure is always said as one, never as "no suggestions", and the user is never asked to fix the owner's account.
- **An AI suggestion is pencilled like any other**, and it counts in the budget straight away. Its Approve button reads "Suggested by AI. Approve it if it's right." In the picker it is labelled "Suggested by AI".
- **Approving keeps the AI mark.** Choosing any category, or a transfer, clears it.
- **Category undo restores the mark** along with the category.
- **Memory leaves an AI row out until it is approved** (`loadCategoryHistory`), so a wrong guess is not repeated on the next import.

## Setup

- `ANTHROPIC_API_KEY`: server only, in Vercel Production. Without it the feature does not exist.
- `OWNER_ALERT_EMAIL`: where the out-of-credit alert goes. Optional; without it, or without email configured, no alert is sent.
- A monthly spend limit on the Anthropic workspace, as a backstop to the app's own cap.

## Testing

- **Unit:**
  - the prompt, batching, answer and personal-payment rule: `tests/unit/lib/transactions/aiSuggest.test.ts`;
  - the client against a mocked SDK, including which errors are the owner's account: `tests/unit/lib/ai/client.test.ts`;
  - every message: `aiNotice.test.ts`;
  - the UI: `Ledger.ai`, `SettingsForm.ai`, `ImportPanel.ai`, and `AiSuggestButton` (the button with `useAiRun`, polling under fake timers).
- **Integration:** `aiActions.integration.test.ts` runs the real actions against Postgres with `@/lib/ai/client`, `after()` and email mocked, then runs what was handed to `after()`. `actions.aiRows.integration.test.ts` covers the flag through every write path and Undo.
- **E2E:** `tests/e2e/ai-suggestions.spec.ts` drives the journey against a fake `POST /v1/messages` in the mock server (`tests/e2e/_mock/supabase.mjs`), with `ANTHROPIC_BASE_URL` pointing at it. No real key is used anywhere in the test suites.

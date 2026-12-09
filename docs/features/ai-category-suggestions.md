# AI category suggestions

**What:** An opt-in switch that lets the ledger ask Anthropic's Claude Haiku 5.5 for categories that the user's own history cannot suggest. Off by default. The decision record, including exactly what is sent, is [ADR-005](../adrs/adr-005-ai-category-suggestions.md).
**Key points:**
- Turn it on in Settings → Transactions with **Suggest categories with AI**. The switch is shown only when the server has `ANTHROPIC_API_KEY`.
- Only merchants that memory cannot place are sent. Each is sent as a merchant name with its numbers removed, plus whether the money went in or out, together with the user's category names.
- Rows that look like payments to or from people are not sent (`looksLikePersonalPayment`). It is a heuristic, so a name it does not recognise can get through.
- An answer arrives in pencil, marked **AI**. Memory ignores it until the user approves it.
- It runs only when the user asks: after an import, or from the ledger's **Suggest categories** button.

## When it runs

- **After an import.** Once `commitImport` has committed, `ImportPanel` calls `suggestCategoriesWithAi({ batchId })` for that batch's rows that are still empty. The import is already saved, so a slow or failed call cannot undo it. The import toast gains a second line when the answer arrives, for example "1 row suggested by AI. No fit for 1 merchant."
- **From the ledger.** The **Suggest categories** button sits in the review actions beside **Approve all**, and is shown while the switch is on and rows are still uncategorised. It works through the backlog in rounds of up to 100 merchants, at most five rounds per press (`suggestInRounds`), and reports the total under the button. Each round skips the merchants that earlier rounds of the same press asked about (`skip`, keyed by `merchantKey`). Without that, merchants with no fit, which stay uncategorised, would be sent again in every round. A later press starts afresh, so it asks about them again.

## What one call does

`suggestCategoriesWithAi` (`src/app/(app)/transactions/aiActions.ts`) does the following, in order:

1. Answers `off` if Transactions or the switch is off, or the key is missing.
2. Reads the newest uncategorised rows, up to 5,000, leaving out rows that are part of a possible transfer pair.
3. Runs memory again. Rows that memory can now answer get an ordinary memory suggestion and are not sent.
4. Groups the rest by merchant and direction, drops personal payments, and takes the 100 largest groups (`groupMerchants`).
5. Spends one call from each rate limit: 20 a day per user, and 1,200 per 30 days for the whole app (at most about $4.80 a month). Both fail closed, and in production both refuse when Upstash is not configured.
6. Sends the prompt (`buildPrompt`). It writes back only the answers that name a category it offered (`readAnswer`), and only onto rows that are still empty.

The result reports rows suggested by AI, rows filed from memory, merchants with no fit, and merchants left over. A limit or a failure also reports the rows filed before it: memory writes first, so those rows stand, and the budget and dashboard are redrawn for them. `aiNotice` turns the result into the sentence the user sees, for example "2 rows filed from your history. You've used today's AI suggestions. Try again tomorrow." When merchants are left over, it ends with "N merchants left: press Suggest categories for more."

## In the ledger

- **An AI suggestion is pencilled like any other**, and it counts in the budget straight away. It carries a small **AI** tag. Its Approve button reads "Suggested by AI. Approve it if it's right." In the picker it is labelled "Suggested by AI".
- **Approving keeps the AI mark.** Choosing any category, or a transfer, clears it.
- **Category undo restores the mark** along with the category.
- **Memory leaves an AI row out until it is approved** (`loadCategoryHistory`), so a wrong guess is not repeated on the next import.

## Testing

- **Unit:**
  - the prompt, answer and personal-payment rule: `tests/unit/lib/transactions/aiSuggest.test.ts`;
  - the client against a mocked SDK: `tests/unit/lib/ai/client.test.ts`;
  - the notice: `aiNotice.test.ts`;
  - the UI: `Ledger.ai`, `SettingsForm.ai`, `ImportPanel.ai`, `AiSuggestButton`.
- **Integration:** `aiActions.integration.test.ts` runs the real action against Postgres with `@/lib/ai/client` mocked. `actions.aiRows.integration.test.ts` covers the flag through every write path and Undo.
- **E2E:** `tests/e2e/ai-suggestions.spec.ts` drives the journey against a fake `POST /v1/messages` in the mock server (`tests/e2e/_mock/supabase.mjs`), with `ANTHROPIC_BASE_URL` pointing at it. No real key is used anywhere in the test suites.

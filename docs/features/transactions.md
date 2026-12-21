# Ledger and Transactions

**What:** A paginated transaction ledger with CSV import, batch reversal, single and bulk categorisation, approval of the categories an import suggests, and a "write a line" box for typing one transaction. Hidden when `transactionsEnabled = false`.  
**Route:** `/transactions`  
**Key points:**
- CSV import is two steps: `previewImport` flags likely duplicates, then `commitImport` writes an `ImportBatch` and its `Transaction` rows in one `$transaction`.
- Dedupe key: `accountId | date | amountCents | normalizedDescription`. A match is flagged for the user to keep or drop, never merged silently.
- Import pre-categorises rows from the user's own history (`src/lib/transactions/memory.ts`). Those categories are suggestions, shown in pencil until the user approves them (`Transaction.isCategoryConfirmed`).
- An import that writes rows ends by asking for the account's balance in the month the statement ran to, so Balance is updated in the same go: see [The balance step](#the-balance-step).
- The ways to add transactions are the page's own actions, beside the headline rather than on a card: one line of `Import…` (primary, named "Import statement" for assistive tech), `Add…` (named "Add transaction") and a quiet text button `Undo import…`, with the CSV limits under the line. On a desktop the line sits right, with the CSV limits under it level with the bottom of the title block; on a phone it drops under the standfirst, left-aligned, in the same order (the DOM order, so tab order matches). `Undo import…` wraps to its own line only where the line cannot hold it. The line is a group named "Add transactions" for assistive tech. `Undo import` keeps its full name, so it is never confused with the ledger's category undo. Below the header is one section, **Review transactions** (the controls card, then the ledger). Approving belongs to reviewing, so `Approve all N suggested` sits in the controls card, not with the import buttons.
- Filters, search and the controls card: see [ledger-filters.md](ledger-filters.md).
- **Possible transfers** (a drawer filter) pairs rows that cancel out across accounts, so an untagged transfer can be marked as one, both sides at once, or dismissed as not one. Each row's transfer is suggested in pencil; one click approves a pair, or every pair on the page without a warning, and a second click puts the rows back: see [ledger-filters.md](ledger-filters.md#possible-transfers).

All actions in `src/app/(app)/transactions/actions.ts` call `requireTransactionsEnabled`, so the route and its server actions both refuse a user who has the feature off.

## Ledger

Columns: select, date, description, account, amount, category, details. Dates read the UK way (`28 Oct`, with the year only when it isn't this year; `shortDate` in `src/lib/date/humanDate.ts`), and amounts go through `formatAmount`, so they follow the user's currency and number format. The page size is `PAGE_SIZE` (50). The footer nets the rows on screen and is labelled `Total ·` when every matching row fits the page, `This page ·` otherwise.

The page headline says what the ledger needs from you: `N transactions to approve` counts rows with no category plus rows still in pencil, and the standfirst splits the two. With nothing to approve it reads `Every transaction is approved`. A user with no transactions at all is told `Import your first statement` instead. That is `isLedgerEmpty` (`src/lib/transactions/ledger.ts`), asked of the whole ledger, so a filter or search with no matches does not count as having none.

Amount filters match **magnitude**, not sign: filtering for £50 matches a £50 debit and a £50 credit.

### Details and notes

Each row ends with one toggle, always labelled **Details**, with a dot after it
(`Details ●`, named "Details, with a note") when the row holds a note. It is
accent and bold when the row has a note or kept import columns, dim otherwise.

- **Details opens a read-only card**, the `DetailCard` hanging off the row with
  its notch under the toggle: the columns the import kept (`ExtraColumns`, with
  a line saying where they came from), then the note as plain text. No text box
  is showing.
- **Add note**, or **Edit note** when there is one, sits at the foot of the
  card. It swaps the note text for the editor with Cancel and Save. Cancel goes
  back to the read-only card and stores nothing; Save stores the note
  (`setTransactionNote`, trimmed, empty clears it) and goes back to the card,
  which now shows it. A row with no kept columns and no note opens to a card
  holding only Add note.
- **One editor at a time.** Opening another note's editor closes the first,
  and folding a card away closes its editor; an unsaved draft is dropped.
- **The Details pill** in the Show strip (`?details=1`) opens the card on every
  row at once, each with its own Add note or Edit note button. A row's own
  toggle still folds its card away. With the pill on, the import-columns line
  is left out, as it would repeat down the page. See
  [ledger-filters.md](ledger-filters.md#the-details-pill).
- **In the possible-transfers view** a row offers Details only when its import
  kept columns, and shows no note and no Add note: the job there is matching
  the two sides.

The toggle is in a fixed 76px column on a desktop and a fixed 4rem track on a
phone, wide enough for `Details ●`, so every row's category box ends in the
same place.

## CSV import

Pipeline: parse the file in the browser, `previewImport`, user reviews left-out rows and duplicates, `commitImport`.

- **Folded settings:** the card leads with the destination account, then three one-line settings (Columns, Details, Skipping), each a summary of the current choice with a Change link that opens its controls in place. Columns opens by itself when the guess leaves rows unreadable. The preview below formats dates and amounts the way the ledger does.
- **Preview details:** each preview row has a Details toggle, the first open by default, showing the kept columns with the same `ExtraColumns` component the ledger's Details panel uses, so the preview shows exactly what the ledger will. In both, the open panel is a `DetailCard`: it starts under Description, with a notch pointing up at the toggle, so it reads as part of the row above rather than a row of its own.
- **Column and date guess** (`guessMapping` in `src/lib/transactions/import.ts`): the header names pick the date, description and amount columns, and `guessDateFormat` (`src/lib/transactions/date.ts`) reads the date order off that column's cells: the first of day-month-year, year-month-day or month-day-year that parses every row, falling back to day first. The user sees and can change both before anything is written.
- **Description fallback** (`fallbackDescriptionColumn`): read when the description cell is empty. A column headed exactly `Name` is guessed, because some banks leave Description blank on pot transfers and put the payee there. The card says how many rows it filled, so the choice is confirmed against the preview.
- **Leaving rows out** (`guessLeaveOut`, `columnValues`, `isLeftOut`): the user picks a column and ticks values; matching rows are not imported. A `Type` column holding `Pot transfer` is pre-ticked, since moving money to or from a pot is neither income nor spending. Nothing is dropped silently: the review step lists every skipped row, ticked, and unticking one imports it. `pairOpposites` groups rows of equal size and opposite sign within `PAIR_WINDOW_DAYS` as one "cancels out" unit, so a move into a pot sits beside its move back. The grouping is display only and never changes what is imported; rows with no opposite are listed alone with their net, since those did move money. Left-out rows travel to `commitImport` as `skipIndexes`, the same path confirmed duplicates use, so the server needs no rule of its own.

- **Dedupe** (`src/lib/transactions/dedupe.ts`): the preview compares the CSV against live transactions in the chosen account on the dates the CSV names. A brand-new account has nothing to match.
- **Limits** (`src/lib/transactions/limits.ts`): `MAX_IMPORT_ROWS` (5,000) rows and `MAX_IMPORT_FILE_BYTES` (2 MB) per import; each CSV cell is at most 300 characters.
- **Per-user cap:** `MAX_TRANSACTIONS_PER_USER` (250,000), counted over every row including soft-deleted ones, so reversing an import frees no room. `createTransaction` (quick-add) enforces the same cap.
- **Atomic:** the batch and its rows are created in one transaction. A failed write leaves no batch behind.
- **Auto-categorisation:** `commitImport` rebuilds a description-to-category memory (`loadCategoryMemory`) from the user's most recent `MEMORY_WINDOW` (2,000) categorised transactions and applies it to the new rows. Only live categories count. Nothing is stored. A row given a category this way is written with `isCategoryConfirmed = false`; a row with no match stays uncategorised.

### The balance step

Importing a statement never changed the Balance page, so balances went stale behind an up-to-date ledger. An import that writes at least one row now ends on one short step in place of the toast: it says how the import went, then asks for the account's balance.

- **The import is already saved** when the step shows. `Not now` and Esc close it and change nothing. A click on the dimmed page does not close it, unlike the import dialog: the app raised this question unasked, and a stray second click on Import would otherwise dismiss it unseen.
- **Which month:** the month of the newest row the import wrote (`newestMonth`), never today's month and never a skipped row. `commitImport` returns it as `balancePrompt`, with the account's kind and what Balance already holds for that month. The read runs before the rows are written, so if it fails the import stops with nothing saved, where after the write it would report a saved import as failed.
- **Which day:** Balance holds one value per account per month and no day, so the step can only advise. A month that has reached its last day asks for that day's figure; an unfinished one takes today's for now and says to update it on the last day. Using the same day every month is what keeps months comparable.
- **A value already there** is put in the field and said beneath it, so it is replaced knowingly. One carried over by Balance's "Fill from another month" reads as copied, not confirmed. Nothing is written until Save.
- **A liability** (`kindOf`) is asked for the amount owed, as a plain figure, the way the balance sheet holds it.
- **What the field accepts** (`readBalance`): one whole amount in the user's own number format, with or without their currency symbol, such as `1,250` or `£1,250.00`. Anything else is refused with a reason and the typed text is kept; nothing is saved in part. `parseEditable` reads the number, behind a check of its shape, because on its own it reads the front of anything.
- **Saving** calls `saveBalanceAfterImport`, which writes through Balance's own `upsertBalanceValue` and revalidates `/balance` and `/dashboard`. An account archived since the import is refused in words. The toast then confirms the save.
- **AI suggestions** start when the import returns, not when the step is answered.
- **Keyboard and screen readers:** focus moves to the field, and the dialog is described by the import's result, so that is read out as focus arrives. Tab stays inside the step, and closing it returns focus to `Import…`.

The month and wording rules are pure functions in `src/lib/transactions/balancePrompt.ts`; the step is `BalanceStep` in `ImportPanel.tsx`.

Not yet built: reading the balance from a column in the bank's file, asking about more than one month, and a setting for the day. Reversing an import leaves the balance as it is.

## Batch reversal

`reverseImport` soft-deletes the batch's live transactions and stamps `ImportBatch.reversedAt`. Reversed batches leave the picker, as do batches with no live rows left. Transactions already deleted individually are unaffected. Rows get `deletedAt`; nothing is removed from the database.

## Categorisation

- **Single:** a row's category cell opens a picker (`CategoryCombobox.tsx`) that can also create a category or mark the row as a transfer to another account.
- **Bulk:** select rows, and the controls card's search box becomes a category picker. One server action updates every selected row. Selected rows can also be bulk-deleted (soft) or marked as transfers.

Choosing a category or a transfer, singly or in bulk, also approves the row.

- **AI suggestions:** if the user has switched them on, merchants that memory cannot place can be sent to Anthropic for a suggestion. This happens after an import, or when the user presses **Suggest categories**. The import finishes at once and the answers fill in afterwards, newest first. Each is pencilled, its Approve button says it came from the AI, and memory ignores it until the user approves it. See [AI category suggestions](ai-category-suggestions.md).

### The picker

What it lists, and in what order, is one pure function, `pickerGroups` in `src/lib/transactions/picker.ts`; the component only draws it.

- **Likely choices first.** On a spending row: Suggested, Recent, Expenses (one group per section: Fixed, Variable, Discretionary), Move to an account, Debt payments, Income. On a money-in row: Suggested, Income, Move from an account, Debt payments, Expenses. The money-in order is a mirror of the spending one, not something the owner asked for; it lives in `GROUP_ORDER`, so changing it is one line.
- **Suggested** is the category memory the import and quick entry use (`buildCategoryMemory`): the category this merchant (`descriptionKey`) was last filed under, among the latest `MEMORY_WINDOW` categorised rows, shown as "Filed here last time (28 Oct)". "Last" is the row saved most recently (`updatedAt`), not the one with the latest transaction date, so correcting an older row is what the next import and the picker follow, and the date shown is when that row was saved. Last used, not most used. It is offered only on a row with no category or transfer yet, because a filed row's own filing is its merchant's latest and would only suggest itself.
- **Recent** is the categories of the user's latest confirmed rows, newest transaction date first, three of them, leaving out the suggested one. Pencilled rows are not picks. It reads the same history as Suggested and orders by transaction date, so editing a note does not reorder it. Approving does: an approved row becomes a pick, so pressing Approve all on a fresh import brings that import's categories to the top, because its rows carry the newest dates. Spending rows only.
- Both come from one read, `loadCategoryHistory`, which the page runs alongside its ledger query; `pickerHints` (`src/lib/transactions/memory.ts`) then derives them for the merchants on the page, so the list never shifts after it opens.
- **Searching** drops Suggested and Recent and lists plain matches in every group, each with its section (or `transfer to` / `repay`). With no search the section column is left out: the group headings carry it. The exception is a name two sections share: under Suggested, Recent and Income it says its section, as do the filter drawer, the filter chip and the Undo notice (`categoryNamer`, `src/lib/categories/naming.ts`).
- **Create.** While no category has exactly the typed name (any case), a last row offers `＋ Create "<text>"…`, so "Gas" beside "Gas & electric" can still be created. Choosing it asks whether the name is a spending category, an income category or (with transfers on, and no account of that name) an account. A new spending category goes in Variable and a new income one in Other; both can be moved in Settings. Enter with nothing highlighted files the row only under an exact name; a new name opens that choice instead of filing under the nearest partial match, and a name two sections share highlights the first and waits for a pick.
- **State.** The current value is ticked and `aria-selected`; the keyboard highlight is the search box's `aria-activedescendant`. The trigger carries `aria-haspopup="listbox"` and `aria-expanded`. Picking, Esc or Cancel hands focus back to the trigger.
- **Tablet and desktop** get a popover fixed to the window at the trigger, re-anchored as the page or the ledger pans (#284).
- **Phones** (below 768px) get `PickerPanel`: a modal panel from the foot of the screen over a dimmed page, titled "Category for <description>" (bulk: "<n> selected"), with Cancel, a 16px search (so iOS does not zoom) and 44px rows. It sits above the on-screen keyboard by reading `visualViewport`, since iOS shrinks only the visual viewport when the keyboard rises. Cancel, a tap on the dimmed page, a swipe down on its head, Esc or a pick closes it. It is not the shared `Drawer`, whose close cross, footer and scrolling body suit a form, and which does not know about the keyboard.
- Popover and panel are filled with the `overlay` colour, a step lighter than the page in dark mode.

### Undo

Every category change in the ledger (a category, a transfer, or a new category or account created and assigned, singly or in bulk) says what it did in the corner: `TESCO STORES 3021 → Groceries`, or `3 rows → Transfer to Savings`. The message carries `Undo`, and `Ctrl+Z` / `Cmd+Z` does the same while it is showing, except while focus is in a text field or the category picker's box, which keep their own undo. It is the notice the Possible transfers view uses (see [ledger-filters.md](ledger-filters.md)): eight seconds, a bar that drains over them, both paused while the pointer or keyboard focus is on it, and a newer change replaces it, so Undo always reverses the latest one. On a phone it spans the width inside the gutter, above the home bar.

After Undo sits a quiet `Keep`, plain underlined text rather than a button box, so Undo stays the message's main action, first in the tab order. It accepts the change and closes the message at once instead of waiting out the eight seconds. Its accessible name says what it keeps (`Keep TESCO STORES 3021 as Groceries`, `Keep 3 rows as Transfer to Savings`), from `changeNotice`. It looks lighter but is the same size as Undo, at least 44px tall under a finger. Only a category change offers it; the Possible transfers notices keep Undo alone.

The live region (`role="status"`) holds the message alone, not the buttons, so a change is announced without "Undo, Keep …" read after it. Closing the message from Undo or Keep sends focus to the category box of the first changed row still on screen, else the search box, rather than dropping it to the page; `Ctrl+Z` from elsewhere leaves focus where it was.

The ledger remembers what each row held before (category, transfer, and whether it was still pencilled) and what the change set (`src/lib/transactions/categoryUndo.ts`). Undo hands both to `restoreRows`, which puts a row back only if it is the user's and still holds exactly what the change set: a row changed since, in another tab say, keeps its newer change, and the message says how many did. A category deleted since can still go back (the row held it); a transfer to an account archived since cannot. Undo leaves a newly created category or account in place.

The edits and their Undo record live in `useRowEdits.ts`, and the notice, its timer and `Ctrl+Z` in `useNotice.ts`, both beside `Ledger.tsx`.

Changed rows stay where they were until the query changes, even when the filter (`Uncategorised only`, `To approve only`) no longer lists them: each flashes green (`positive-soft`; not under reduced motion), and a row the refreshed page no longer lists greys out with a tick. Rows the refreshed page newly lists join at the end, so none is passed over. After a bulk change the search box clears for the next batch, which is a new query, so the kept rows go then.

## Approval

A pencilled row (a category with `isCategoryConfirmed = false`) still counts in the budget; approval only records that the user agrees with it. `setCategoryApproval` flips the flag:

- **One row:** the row's `Approve` button approves it, and pressing `✓ Approved` takes the approval back.
- **Every row:** `Approve all N suggested`, beside the ledger's search box, sends no ids and approves every pencilled row the user has.

Withdrawing approval always needs the rows it applies to. Only rows that carry a category have an approval to give or take. A transfer suggested in the Possible transfers view is also shown in pencil, but nothing is stored for it until its pair is approved: see [ledger-filters.md](ledger-filters.md#the-suggested-transfer). The filter drawer's `To approve only` (`?check=1`) narrows the ledger to rows still needing you; see [ledger-filters.md](ledger-filters.md).

## Adding one transaction

For cash spending that no statement captures, or anything that shouldn't wait for the next export.

- **Quick entry:** the first field of the add dialog takes a transaction typed as you would jot it (`4.35 Pret coffee`, `+2,850 Salary`, `12/10 30 Fuel`). `parseLine` (`src/lib/transactions/writeLine.ts`) reads the amount, direction, date and description into the fields below as it is typed, and `suggestCategory` (debounced) offers the category that description was last filed under, from the same `loadCategoryMemory` the import uses. A line it can't read leaves the fields alone and, once the user moves on, asks for an amount. It used to be a bare box on the page, which read as a puzzle; inside the dialog it explains itself.
- **The add dialog:** `QuickAdd.tsx`, on the shared `Drawer`, opens empty from `Add…` (accessible name "Add transaction"). Saving calls `createTransaction`, which adds one `Transaction` with no `ImportBatch`. A category chosen here is the user's own choice, so the row is approved.

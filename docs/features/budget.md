# Budget Table

**What:** Per-month spreadsheet of planned vs actual income, spending, transfers and debt repayments across four row kinds.  
**Route:** `/budget`  
**Key points:**
- Four row kinds: `INCOME`, `EXPENSE`, `TRANSFER`, `REPAYMENT`. Each keys on a `Category` or an `Account`.
- Columns are Category, Budget, Actual, vs budget, Share and Notes. A "Left over" footer shows the surplus for both Budget and Actual.
- The page opens with a headline and a month-in-brief strip computed from the rows (`monthBrief`, `src/lib/insights/monthBrief.ts`).
- Transactions mode off: Actual is a number you type. Transactions mode on: Actual is read-only and computed from transactions, and clicking it lists the transactions behind it.
- `REPAYMENT` rows render inside Expenses and count in that total. `TRANSFER` rows get their own section and do not count as spending.

## The month in brief

`monthBrief` turns the month's rows into a headline (for example "Spending came in £570 under plan, led by Holidays"), a standfirst, the left-over figure against plan, and up to three notes led `Where it ran over.`, `Where you saved.`, `What held.` or `Where it goes.`. Every sentence is computed from the user's own rows, and a row has to move past a threshold before it earns one. A run-over note can compare the category with its own earlier months, read by `getCategoryHistory` (`src/lib/insights/server.ts`) from the months the user actually recorded.

## Variance and share

- **vs budget:** `describeVariance` (`src/lib/budget/totals.ts`) says how far a row landed from its budget in its kind's words: spending runs `over`/`under`, income comes in `above`/`below`, transfers move `more`/`less`. Green when the variance helped, red when it didn't, `On budget` when level. A row with a budget draws its progress under the figure as a thin bar. A row with no budget or no figure keeps the room for both, so every row stays one height as a value is typed. The column's floor is wide enough for an amount and its word (`--variance-floor`, `src/components/sheet/SheetRow/SheetRow.styled.ts`), so the first variance does not widen it and slide the columns beside it; a figure wider than its column's floor still does ([DESIGN.md](../../DESIGN.md#the-sheet-grid)).
- **Share:** expense and repayment rows show their share of the month's actual spending, and income rows their share of the month's actual income (`shareOf`), as a bar in their section's colour. Each expense section has one colour wherever it appears (`sectionFixed`, `sectionVariable`, `sectionDiscretionary` in `src/lib/palette.ts`), including the dashboard's charts; each income section takes the plan cash-flow chart's hue for the same kind of income. Transfers take no share.

A "Past months" table under the sheet lists income, expenses and net for each of the last twelve recorded months (`loadPastMonths`, `src/lib/budget/pastMonths.ts`). Each month's income and expenses equal the Income and Expenses totals on that month's own sheet. In transactions mode they are read from the transactions by the same rule as the sheet (`loadCategoryAmounts`, and the transfer flow for repayment rows), in one query for the whole window, and they count a category that has transactions in the month but no row yet. With transactions off they are the typed Actuals. Net is income minus expenses, and transfers are in neither, as on the sheet.

## Four row kinds

| Kind | Keyed on | Renders in | Actual source (transactions mode) |
|------|---------|---------|--------------|
| `INCOME` | `Category` + income section | Income | Transactions categorised as that category |
| `EXPENSE` | `Category` + expense section | Expenses | Transactions categorised as that category |
| `REPAYMENT` | `Account` (liability) | Expenses, under "Debt payments" | Transfer flow of that account |
| `TRANSFER` | `Account` (asset) + direction | "Transfers and saving" | Transfer flow of that account |

`sectionOf()` in `src/lib/budget/sections.ts` decides where a row renders. The reasoning, the surplus formula and the limits of the anchored kinds are in [`budget-transfers.md`](budget-transfers.md).

## Sections within each kind

- `EXPENSE` rows carry a `CategorySection`: `FIXED`, `VARIABLE` or `DISCRETIONARY`.
- `INCOME` rows carry one of `SALARY`, `SIDE_INCOME`, `INVESTMENTS`, `PENSIONS` or `OTHER`.
  - Income is entered as it reaches the bank, so `SALARY` and `PENSIONS` are take-home figures, after tax. The Salary subhead says "take-home pay" beside its name, and beneath it where the column is narrow.
  - Side income is money paid before tax, such as freelance work. Its help says a second job paid through payroll is already taxed and belongs under Salary.
  - Plan Sync adds those two sections to a plan as already taxed and the other three as before tax. The reasons are in [`income-tax.md`](income-tax.md#which-budget-sections-arrive-already-taxed).
- `TRANSFER` and `REPAYMENT` rows carry no section. They anchor to an account.

## Actuals

With the transactions feature off, `BudgetItem.actual` is stored and editable. With it on (Settings toggle), the page overlays a computed figure for display and the stored column is left alone. Category-keyed rows net their category's transactions in the month; account-keyed rows net their account's transfer flow. Which transactions a category's Actual counts is decided in one place, `loadCategoryAmounts` (`src/lib/transactions/categoryAmounts.ts`), which the dashboard and the month brief read too: the user's own, not deleted, filed under the category (pencilled or approved; a transfer-tagged row never counts), dated from the month's first day through its last. When transactions mode is on, any category with a categorised transaction in the month gets a £0 budget row materialised on page load, so categorised spend always appears.

### What makes up an Actual

In transactions mode each Actual is a button. It opens a popover beside the
figure listing the transactions the figure is made of: date, account,
description and signed amount, with a pencilled row (a category an import
suggested, `isCategoryConfirmed = false`) marked "pencil". The header names the
row and its section and counts the rows ("7 transactions · 1 still in pencil");
the footer reads "Actual £X of £Y budgeted" and links to the same rows in the
ledger. The list scrolls after about eight rows.

It is view only — changes happen in the ledger — and it does not exist with
transactions mode off, where the Actual is typed and has nothing behind it.

| Row | Lists | Signs | Open in ledger |
|---|---|---|---|
| Income, Expense | the category's transactions in the month | as stored (spending negative) | `?cat=<id>&from=&to=`, the drawer's own filters |
| Transfer, Debt payment | the legs the Actual counted, one source per counterparty pair ([budget-transfers.md](budget-transfers.md#one-source-per-counterparty-pair)) | as seen from the row's account | `?counted=<accountId>:<YYYY-MM>` ([ledger-filters.md](ledger-filters.md#counted-in-budget)) |

A leg recorded on the other account's side is labelled "Recorded on <account>'s
side" and sign-flipped, so the list nets to the figure.

**The list and the figure come from one calculation.** The breakdown is read
through the same queries the page's overlay uses (`categoryActualWhere` in
`src/lib/transactions/categoryAmounts.ts`, `transferLegs` in
`src/lib/transactions/transferAmounts.ts`, both on the same half-open
`DateSpan`), the transfer legs through the same rule
(`countedTransferLegs`, which `netTransfersForAccounts` sums), and the footer's
figure is derived from the listed amounts by the same `netActual` /
`accountActual` (`breakdownActual`, `src/lib/transactions/breakdown.ts`).

It is fetched by the `getActualBreakdown` server action when the popover opens,
not with the sheet. The popover (`ActualBreakdown.tsx`) renders inline, right
after its figure, so Tab and Shift+Tab move through it in reading order and a
click inside it does not change the sheet's selected cell. It is
fixed-positioned, like the sheet's info popover, so the sheet's overflow cannot
clip it. It closes on a click outside, on focus moving elsewhere on the page,
on Esc (focus returns to the figure), on a second click of the figure, and on a
page scroll or resize, which would otherwise strand it.

## Saving edits

A cell saves half a second after the last keystroke (`updateItem`, debounced per row in `BudgetSheet.tsx`).

- **Edits to one row inside that half second go as one request.** A rename followed at once by a budget saves both. If the name is refused, which saves nothing sent with it, the rest is sent again without the name.
- **Changing month or leaving the page sends what is still waiting**, to the month it was typed in (`flushOnUnmount` in `src/lib/hooks/useDebouncedCallback.ts`). The ledger search and the add dialog's suggestions use the same hook without it, and drop what is waiting.
- **Closing the tab or reloading inside the half second loses that edit.** The browser does not run the sheet's clean-up then, and a request started while the page is going away is not guaranteed to arrive.

## Period management

- Viewing a month never creates its `FinancialPeriod`; the page shows an empty sheet. The period is created on the first write (adding a row or filling from another month) through `ensurePeriodForMonthIn` (`src/lib/budget/ensurePeriod.ts`).
- New users get a seeded £0 sheet for the current month (`src/lib/onboarding/defaults.ts`, see [`onboarding.md`](onboarding.md)).
- **Fill from another month** (`copyPeriodFrom` in `src/app/(app)/budget/actions.ts`) replaces every row in the target month with a copy of the source month's rows. Budgeted amounts carry over and actuals reset to 0. The replaced rows are hard-deleted. Rows whose anchor account has since been archived, deleted or re-kinded are skipped, and the sheet reports the count.
- There are no budget templates. The only copy path is month to month.
- A period holds at most 500 live rows (`MAX_ITEMS_PER_PERIOD`, `src/lib/budget/limits.ts`).

## One row per category per month

A category's Actual belongs to one row. Two rows on one category each show all of it, and every total above them counts it twice, so the database refuses the second: `BudgetItem_period_category_live` is a partial unique index on `(periodId, categoryId)` over live rows. Deleting a row frees its place, and rows with no category (blank ones, and the account-keyed kinds) never collide.

- **A category is its type, section and name together.** "Insurance" under Fixed and "Insurance" under Variable are two categories with separate transactions. Case and extra spaces do not count. `Category_user_type_section_name_live` enforces it, and `findOrCreateCategory` (`src/lib/categories/createWithinCap.ts`) is how naming a row finds or makes its category.
- **A row sits in its category's section.** Moving a category (Settings, or `updateItem` with a `section`) moves its rows in every month, past ones included, so past section subtotals and the dashboard's section figures change while each month's total does not (`moveCategory`, `src/lib/categories/move.ts`). Switching a category between expense and income switches its rows too, and that does change past totals. A move onto a name the section already has is refused, "Insurance is already in Variable", and nothing moves.
- **A refused add or rename** comes back as `{ ok: false, reason: "Groceries is already in this month" }`, shown where the name was typed: in the Add drawer, which opens again with the entry still in it, or under the name on the row. It is a returned value because Next hides the message of an error thrown by a server action in production. After a refused rename the typed name stays in the cell, unsaved, to be corrected.
- **The page's own fill-in is silent.** It adds missing categories with `skipDuplicates` and uses whatever row is already there. Two renders of one month at once are ordinary: the month arrows ask for the page twice (`router.push`, then `router.refresh`).
- **Writers that add rows to a month take turns.** Adding, filling from another month and the fill-in all lock the month first (`lockPeriod`, `src/lib/budget/ensurePeriod.ts`).

### The clean-up that came with the rule

The migration `20261215180000_one_live_row_per_category` removes existing duplicates before it adds the indexes. A row is filled when it holds a budget, a note or a typed actual. In each group the filled row stays and the empty ones are soft-deleted; with none filled, the oldest stays. Duplicate categories fold into the one in use, and their transactions, budget rows and plan rows follow it. Last, each row left in another section than its category's moves there, with its amounts and note as they are. A row whose category has since switched between expense and income is left alone, because moving it would change that month's totals; saving that category in Settings moves it.

Where two rows in a group are filled, the migration stops and changes nothing. List everything it would do first, with a query that can only read:

```sh
read -rs DIRECT_URL && export DIRECT_URL   # paste the direct connection string
pnpm report:budget-duplicates
unset DIRECT_URL
```

Or paste `prisma/reports/budget-duplicates.sql` into the Supabase SQL editor. Each line is one row or category, and `action` says what happens to it:

| `action` | Meaning |
| --- | --- |
| `keep` / `remove` | One of a set of duplicates: it stays, or is soft-deleted |
| `move` | Goes from `section` to `new_section`. A `keep` line with a `new_section` moves too |
| `leave` | Its category switched between expense and income; nothing changes |
| `YOU DECIDE` | Two or more filled rows for one category in one month. The migration stops until one is left |

Settle each `YOU DECIDE` group in the app: delete the row you do not want from that month, or rename it. The command exits 0 when nothing is left to decide.

If the migration did stop in production, nothing changed, nothing was released and the old version is still running. Until the failed attempt is cleared, every later migration is refused too. To recover:

1. Settle the groups.
2. Clear the attempt, with the same `DIRECT_URL`: `pnpm exec prisma migrate resolve --rolled-back 20261215180000_one_live_row_per_category`.
3. Re-run the failed `migrate-prod` job on GitHub.
4. Press Redeploy on the production deployment in Vercel. A job re-run never releases code by itself (see [`ci-cd.md`](../engineering/ci-cd.md)).

## One anchored row per account per period

Two `TRANSFER`/`REPAYMENT` rows on one account would each render the account's whole net and double-count it. The Add drawer filters already-anchored accounts (`eligibleAnchorAccounts`), and `createItemForMonth` enforces the rule server-side.

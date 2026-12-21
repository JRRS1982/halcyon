# Balance Sheet

**What:** Per-month grid of every account grouped by section. The stored fact per account per month is `BalanceItem.value`.  
**Route:** `/balance`  
**Key points:**
- Net worth = asset totals − liability totals, computed in `BalanceSheet.tsx` from the displayed rows
- Account type (`CURRENT_ACCOUNT`, `SAVINGS`, `MORTGAGE`, …) drives kind and wrapper through `kindOf()`/`wrapperOf()`. Neither is stored.
- Value and notes edit in place; name, type, section and terms edit in the account card
- The page opens with a headline and notes computed from the month (`balanceBrief`, `src/lib/insights/balanceBrief.ts`)
- Add, archive and delete accounts from the sheet's Add drawer and delete panel

The registry model behind the sheet is documented in [`accounts.md`](accounts.md). This page covers the sheet itself.

## Sheet structure

The page lists the user's live accounts and left-joins the month's `BalanceItem` onto them (`page.tsx`). An account with no value this month still has a row with an empty cell. A blank cell is not £0: clearing a value (`clearBalanceValue`) soft-deletes the observation, and the footer counts accounts still without one. An archived account shows only on past months where it recorded a value.

Rows group by `Account.section`, then `sortOrder`. Columns are account name, value, `Since <previous month>` and notes. The change column comes from `accountChange` (`src/lib/insights/balanceBrief.ts`): how far the account moved since the previous recorded month, green when it helped, so a falling debt shows green. Movements under £1 and accounts without a value in both months show nothing. A "Past months" table under the sheet lists assets, liabilities and net worth for each recorded month.

## The brief

`balanceBrief` writes the headline (where net worth stands and how it moved since the last recorded month), the standfirst (`You own £X and owe £Y.`) and notes led `Biggest gain.`, `Debt paid down.`, `Biggest drop.` and `Still to record.`. Movement is measured only across accounts with a value in both months, so an account not yet filled in reads as still to record, never as a fall to zero.

## Account type drives everything

`Account.type` is the stored fact. Two properties are derived on demand, never stored:

- `kindOf(type)` returns `ASSET` or `LIABILITY`.
- `wrapperOf(type)` returns a `PlanAssetWrapper` (`PENSION`, `ISA`, `GIA`, `CASH`, `PROPERTY`, `DB_PENSION`, `OTHER`) or `null` for every liability.

Both live in `src/lib/accounts/accountDraft.ts`. The sheet uses `kindOf` to separate assets from liabilities in net worth, and the dashboard uses it for its balance series.

## Adding accounts

The Add drawer (`AddAccountDrawer.tsx`) asks for type, section, name and value, plus the import checkbox. `createAccount` writes the account and its first `BalanceItem` for the viewed month at the value entered. See [`accounts.md`](accounts.md#adding-an-account) for the property and mortgage branch.

## Editing

- **Value and notes** edit in place (`upsertBalanceValue` in `actions.ts`, debounced). Editing the value clears the row's `carriedOver` flag. A note alone cannot create a row: it needs a value first.
- **The value cell reads an amount the way Budget's does** (`parseEditable`, `src/lib/settings/currency.ts`): `1,250` is 1250 in the user's number format, and the cell regroups as it is typed, so what is on screen is what is saved.
- **A save still waiting when the month or page changes is sent**, to the month it was typed in. Closing the tab or reloading inside the half second loses it, as on Budget ([budget.md](budget.md#saving-edits)).
- **Name, type, section and terms** edit in the account card (`AccountCard.tsx`). Each field saves as you leave it; the card's footer says "Changes save as you go", because the plan only picks the change up on its next Sync.
- **Fill from another month** (`copyBalancePeriodFrom`) copies the source month's values into the target as provisional `carriedOver` rows. Archived accounts are not carried over.
- **After a statement import** the import flow asks for that account's balance in the month the statement ran to, and saves it through the same `upsertBalanceValue`, so it confirms a carried-over value exactly as editing the cell does. See [transactions.md](transactions.md#the-balance-step).

Changing `type` changes `kindOf`/`wrapperOf` everywhere at once. Changing between asset and liability is refused.

## AccountTerms

A 1:1 satellite on `Account` holding nine nullable projection parameters that Plan Sync mirrors. Which ones the card prompts for is declared per type in `ACCOUNT_TYPES[n].terms`, not in the database. The parameters, their shapes and the rules for stranded values are in [`accounts.md`](accounts.md#account-terms).

## Archiving and deleting

- **Archive** (`archiveAccount`) sets `Account.deletedAt` and soft-deletes that account's values from the viewed month onward. Earlier months keep their values. Settings → Accounts restores it.
- **Delete everywhere** (`deleteAccountEverywhere`) removes the account, its balance values, budget rows, transactions and import batches. It refuses while a live transaction on another account names it as a transfer counterparty.

Both are chosen in `DeleteAccountPanel.tsx`. Details are in [`accounts.md`](accounts.md#deleting-an-account).

# Ledger filters: a drawer, a badge, and the chips that undo it

**What:** Six filters (date range, account, category, amount, uncategorised, to approve) in a drawer beside the search box, plus a Possible transfers view that pairs rows cancelling out across accounts; every active filter shows, as a lit Show pill or a removable chip.  
**Key points:**
- All filter state lives in the URL — shareable, bookmarkable, back-button aware — and one module, `ledgerUrl.ts`, reads, writes and changes it
- Amount filter matches magnitude (absolute value), not sign — £50 matches both debit and credit
- The drawer badge counts the chips: active filters other than the search and the Show pills
- A **Show** strip under the search holds one-click pills (Uncategorised, To approve, Possible transfers), each the drawer's own param, counting the rows pressing it would show under every other filter; a lit pill is the only sign its filter is on. A last pill, **Details**, is a view switch rather than a filter: it opens every row's details card (see [transactions.md](transactions.md#details-and-notes))
- `ledgerWhere()` in `src/lib/transactions/` is the single pure predicate composing all filters
- Possible transfers are found on read across every row, shown pair by pair, and never change a total
- Each pair's transfer is suggested in pencil and approved in one click; a second click puts the rows back

A drawer on the toolbar narrows the ledger by month, account, category, size of
charge, missing category or a category still to approve, alongside the search
box:

| Filter | URL | Matches |
|---|---|---|
| Date range | `?from=YYYY-MM-DD&to=YYYY-MM-DD` | inclusive at both ends |
| Account | `?acct=<uuid>` | the account the row belongs to |
| Category | `?cat=<uuid>` or `?cat=transfers` | a category, or any transfer |
| Amount | `?min=&max=` | **magnitude**, either sign |
| Uncategorised only | `?uncat=1` | no category and no transfer |
| To approve only | `?check=1` | no category and no transfer, **or** a category still in pencil (`isCategoryConfirmed = false`) |
| Counted in budget | `?counted=<accountId>:<YYYY-MM>` | exactly the transactions a budget Transfer or Debt payment row's Actual counted that month; no drawer control |
| Possible transfers | `?pairs=1` | rows in a possible-transfer pair, shown pair by pair; see [below](#possible-transfers) |
| Show hidden pairs | `?pairs=1&hidden=1` | instead, the pairs the user marked *Not a transfer* |

The search box (`?q=`) matches the description, the note and the category's
label, case-insensitively. A transfer has no category, so it is matched by what
its category cell shows instead: the account it moved to or from ("ISA"), the
word "transfer" or the start of it ("trans", three letters or more), or the
whole phrase ("transfer to ISA", where "to" is money out and "from" is money
in). The rules are `transferSearch` in `src/lib/transactions/filters.ts`.

It also reads the import columns a user kept (the row's Details panel, stored in
`Transaction.extra`, such as a bank's own "Pot transfer" type), matching their
**values** only: column names vary by bank, and "type" must not match every row
that kept a Type column. Prisma cannot filter "any value of a JSON object
contains", so `getTransactionsPage` first runs `detailMatchIds`, one
parameterised SQL lookup fenced on the user, and passes the ids it finds into
`ledgerWhere`, which stays a pure function and still wraps them in the user's
own filter. It is the one filter that stays outside the drawer — it is
a single gesture, it is debounced, and the controls card gives it a permanent
home. Everything else lives in the drawer and reports itself on the card.
*Uncategorised only*, *To approve only* and *Possible transfers* do so as a lit
pill in the Show strip, every other filter as a chip — see
[Quick filters](#quick-filters).

## The URL

Everything the ledger shows is in its address: the search, every filter, the
sort and the page. `src/lib/transactions/ledgerUrl.ts` is the one place that
reads that address, writes it and changes it, and it is pure, so the page and
the browser use the same code:

- **`parseLedgerUrl`** reads the address into a `LedgerUrlQuery`. The page
  renders from it; a malformed value falls back to its default (see
  [below](#two-contradictions-the-url-can-express-and-the-ui-cannot)).
- **`serialiseLedgerUrl`** writes a query back, in one fixed order, leaving
  out every value at its default. The unfiltered ledger is a bare
  `/transactions`; newest first writes no `sort` or `dir`, largest first by
  amount writes only `sort=amount`. Two routes to the same ledger give the
  same link.
- **`patchLedgerQuery`** makes a change. Any change but turning the page goes
  back to page one. The result is written and read back, so it is always the
  query the URL will hold: a search trimmed and cut to 200 characters, the
  hidden-pairs view gone with the pairs view, a param the ledger ignores gone
  from the address.
- **`LedgerView`** is how the rows look rather than which rows: today only the
  [Details pill](#the-details-pill) (`details=1`). `parseLedgerView` reads it,
  and `ledgerHref(query, view)` writes it after the query, so every navigation
  keeps it. It is never part of `LedgerUrlQuery`.

Every control speaks query fields, never params: a chip's `clear`, a Show
pill's `on` and `off`, the drawer's Apply (`changeFrom` in `filterDraft.ts`),
a column head (`sortChange`), the pager, the search box, and the budget's
Open-in-ledger link (`ledgerHref`). `useLedgerUrl` patches and navigates, and
nothing else. Unit tests round-trip every field and a spread of combinations:
`parse(serialise(q))` is `q`, and `serialise(parse(url))` is canonical.

## Counted in budget

The budget's Actual popover links to the ledger. For a category row that link
is the drawer's own filters (category plus the month's dates), so the usual
chips appear. A Transfer or Debt payment row's Actual cannot be expressed that
way: it counts one side per counterparty pair, sometimes a leg recorded on
another account ([budget-transfers.md](budget-transfers.md#one-source-per-counterparty-pair)).
So it links to `?counted=<accountId>:<YYYY-MM>`, chip "Counted in budget:
Savings · Mar 2026".

`getTransactionsPage` resolves it to ids with `getTransferBreakdown`, the same
lookup the popover lists, and passes them into `ledgerWhere` beside
`detailMatchIds`. With the filter on and no ids, it matches nothing rather than
everything. It has no drawer control, but it is a chip and counts in the
badge, so both its chip and the drawer's `Clear all` clear it. A malformed
value (a non-uuid, a month outside 1–12) falls back to no filter, like every
other bad param.

A budget month can link to an account archived since, so the page looks up
names for the account and category ids the query names — archived and deleted
ones included, fenced on the user (`getFilterNames`) — and the chip still says
which account it is rather than `Unknown account`.

## Amounts match magnitude, not sign

`Transaction.amount` is signed — an expense is negative. A literal `min`/`max`
would therefore mean typing `-50` to `-10` to find £10–£50 of spending, and
would silently exclude the income of the same size.

`ledgerWhere`
([`src/lib/transactions/filters.ts`](../../src/lib/transactions/filters.ts))
matches on absolute value instead, and the two bounds decompose differently:

```
|a| <= max   is   -max <= a <= max        one range, no OR
|a| >= min   is   a >= min OR a <= -min   everything outside (-min, min)
```

So an upper bound writes `amount` and a lower bound writes `OR`. They are
separate clauses on purpose: supplying both composes instead of colliding. No
raw SQL is involved.

The consequence worth knowing: "everything over £500" returns big income *and*
big spending. That is the intent — you are hunting a charge, not a sign.

## One predicate, one source of truth for what is on

Two extractions carry the feature, and both exist so the same fact cannot be
stated twice and drift:

- **`ledgerWhere`** is the whole predicate, pure and unit-tested without a
  database. `getTransactionsPage` uses it for the page *and* the total, so the
  count can never describe a different set of rows than the page shows.
- **`activeFilters`**
  ([`src/lib/transactions/activeFilters.ts`](../../src/lib/transactions/activeFilters.ts))
  describes a query as the list of filters narrowing it, each with the URL
  patch that clears it. The badge count is its `.length` and the chip row is
  its contents, so the badge can never claim more filters than the chips show.

Every drawer filter is in that list except `uncat`, `check` and `pairs`:
invisible state that hides rows is exactly what the chips exist to prevent, and
those three are not invisible, since each lights its own pill in the Show strip.
The search box is excluded too, since its own input already shows it. The
hidden-pairs view (`hidden`) keeps its chip, and its pill (Possible transfers)
stays lit.

A filter pointing at a since-deleted account or category keeps its chip,
labelled `Unknown account`. An invisible filter that silently hides rows is
worse than an unhelpfully labelled one, and the chip is the only way to clear
it without hand-editing the URL.

## The drawer holds a draft

Unlike everything else in the ledger, the drawer does **not** write the URL as
you type. Six controls each navigating on change would round-trip the server
six times to reach one state. It holds a draft and writes once, on **Apply** —
and re-seeds from the URL on every open, so an abandoned edit is discarded
rather than waiting to surprise the next person who opens it.

`Clear all` clears every drawer filter — `uncat`, `check`, and `pairs` with
its `hidden` view included — and the budget's `counted` filter, and
deliberately leaves `q` alone: it clears every
filter the badge counts, and every lit pill.

## Two contradictions the URL can express and the UI cannot

Both are reachable by hand-editing or sharing a link, so both have a decided
outcome rather than an incidental one:

- **`uncat=1` with `cat=<id>`** — both write `categoryId`. The toggle wins.
- **A malformed id** — `accountId` and `categoryId` are `@db.Uuid`, so
  `?acct=banana` is a Prisma error and a 500 on a page anyone can reach from
  the address bar. `parseLedgerUrl` shape-checks ids and drops a
  non-uuid, falling back to "no filter" like every other malformed param. A
  *well-formed* id for something that isn't there is a real filter that
  matches nothing.

An out-of-order range (`from` after `to`) is **not** silently swapped. The chip
shows what was asked for, and an empty ledger is the honest answer.

## Possible transfers

A transfer the user has not tagged counts as spending in one account and as
income in the other. **Possible transfers** finds both sides so they can be
dealt with in one go. Off when transfers are off in Settings: the drawer hides
the toggle, like the category picker's Transfers option, and the page ignores
`?pairs=1` in a saved or shared link.

**What counts as a pair:** two live rows of the user's, in **different
accounts**, neither archived (nothing can be a transfer to an archived
account), the same amount with opposite signs, dated within
`PAIR_WINDOW_DAYS` (3) of each other, the window the import review's
`pairOpposites` uses. When a row could match more than one other row, the
pairing is the same every time: rows in date order (ties by id), each taking
the nearest-dated unpaired match after it. The pair is then flagged *"1 other
row could also match"*, counting the distinct other rows that match either side.
A pair is also flagged *"Tagged to a different account"* when a row is already
a transfer to some account other than its match's.

**How it is found:** on read, over every row the user has, never one page.
Nothing is stored at import. `possibleTransferCandidates` (`currentPairs.ts`) is one
parameterised self-join, fenced on the user, that returns every row with a
possible opposite. `pairPossibleTransfers`
([`possibleTransfers.ts`](../../src/lib/transactions/possibleTransfers.ts)) is
the pure pairing. The pairs' ids then go into `ledgerWhere`, like
`detailMatchIds`, so the other filters apply. The join compares integer pence,
not `amount`: Postgres hashes a numeric without its sign, so `amount = -amount`
put every −£10 row in one hash bucket with every +£10 row. On 51,500 rows per
user it took 1.3–3.0 s, and an index on `(userId, amount, date)` went unused.
Joining on pence takes about 40 ms with no index, so none was added.

**Other filters choose which pairs show; both rows always show.** A pair shows
when either of its rows matches the rest of the query. So *Account: Current*
still shows the Savings side, and with *Uncategorised only* a pair stays while
at least one row still needs dealing with. With no other filter, pairs already
tagged as transfers still show. The filter never changes a total: the footer
nets the rows on screen, which for whole pairs is £0.

**Layout:** each pair is a summary line, *"Current → Savings · £200.00 · 1 day
apart"*, with both rows bracketed beneath it as ordinary ledger rows. Their
category cells work as usual, except for the
[suggestion](#the-suggested-transfer). In this view a row offers **Details** only when
its import kept columns, and shows no note. Pairs are listed newest first, by
the pair's earlier date, so the column headings do not sort here. The list
pages by pair (`PAIRS_PER_PAGE`, 25, which is 50 rows), so a pair is never split
across two pages.

**Acting on pairs.** One tick on the summary selects both rows, and the usual
bulk actions (categorise, delete) apply to both. Two more appear in the
controls card, and each pair's line carries its own
[Approve transfer](#approving-a-pair):

| Action | Server action | Does |
|---|---|---|
| Mark as transfer, Approve transfer, Approve all N | `markPairsAsTransfer` | Each row becomes a transfer to the **other** row's account, in one transaction. `bulkSetTransactionTransfer` cannot do this: it points every row at one account and skips rows already in it. A pair that no longer matches (edited since the page was drawn) or has a side in an archived account is left alone, and the ledger says how many. Returns what each row held before, for the withdrawal below. |
| ✓ Approved, ✓ All approved | `unmarkPairsAsTransfer` | Withdraws an approval: both rows go back to what they held before, in one transaction. A pair is left alone, and the ledger says so, unless its rows are still marked at each other and each goes back to nothing, a category of the user's, or a transfer to another live account of the user's. A row can go back unconfirmed only if it goes back to a category. |

Both actions lock the pairs' rows (`SELECT … FOR UPDATE`, in id order) before
they read them, so the check and the write are one step: a save from another
tab waits its turn instead of landing in between, and a pair is written whole
or not at all. Each write still names what was read, and what the action
reports is counted from the writes.
| Not a transfer | `dismissPairs` | Stores a `DismissedTransferPair` (both ids plus a snapshot of each row's amount, date and account), then offers **Undo**. A pair that no longer matches is not stored and stays listed, and the ledger says so. At the cap nothing is stored and the reason is shown. |
| Unhide (hidden view) | `unhidePairs` | Removes the record, so the pair is offered again. Undo uses it too. |

A dismissal hides only that exact pair, and only while both rows still match
its snapshot. Editing either row brings the pair back. Hiding A–B does not stop
A pairing with another row, C. `dismissPairs` stores only a real possible pair
of the user's own rows. A repeat dismissal refreshes the snapshot rather than
adding a record. Deleting a row, singly or by undoing its import, removes the
dismissals that name it. A dismissal that stopped applying for any other
reason (a row edited, or moved by deleting its account) is removed at the
user's next dismissal. Records are written only by `dismissWithinCap` and
capped per user at `MAX_DISMISSED_PAIRS_PER_USER` (10,000), counted over every
record; refreshing a pair already hidden does not count as a new one.

Show hidden pairs lists a row once. A row hidden in two pairs (A–B hidden, A
then paired with C, A–C hidden too) appears in the first; unhiding that one
reveals the next.

The notice after a pair action (with Undo, after a dismissal) is the same one a
category change shows (see [transactions.md](transactions.md#undo)). It closes itself
after eight seconds, but not while the pointer or keyboard focus is on it.
Show hidden pairs is there after it goes. The status region it appears in is
always in the page, and each notice is a new element in it, so a sentence
repeated word for word (approving one pair after another) is announced again.

### The suggested transfer

A row with no category and no transfer shows the transfer its pair suggests in
its category cell, in pencil (dashed and italic, as a suggested category is):
*Transfer to Savings* on the money-out row, *Transfer from Current* on the
money-in row. `transferSuggestion` works it out from the two rows on screen.
Nothing is stored until the pair is approved, so a guess never changes a total.

A row that already has a category or a transfer keeps showing it. Picking
anything in a row's category box replaces that row's suggestion. Hidden pairs
get none: the user said they are not transfers.

### Approving a pair

**Approve transfer**, on the pair's line, marks both rows. It then reads
**✓ Approved**, and pressing it again withdraws the approval. *Approved* is
read off the rows (each is a transfer to the other row's account), so a pair
marked before this visit reads ✓ Approved too.

**Approve all N**, beside the search box, takes every pair on screen that has
no warning, and the notice says how many warned pairs it left for the user.
With none left it reads **✓ All approved**, and pressing it withdraws the pairs
this view approved. It never withdraws a pair marked before this visit: one
click must not untag a page of long-standing transfers. Nor a pair the user
approved by hand while it carried a warning: approving clears the *Tagged to a
different account* warning, so the ledger remembers how the pair stood when it
was approved (`approvalState`). The button shows only when it has something to
do, and keeps one accessible name whichever way it reads. In this view it
takes the slot of the categories' `Approve all N suggested`, which beside it
would read as the same button twice.

**What a withdrawal puts back.** `markPairsAsTransfer` returns what each row
held before it tagged it: category, transfer and whether that was approved.
The ledger keeps it for as long as the pair is on screen and hands it to
`unmarkPairsAsTransfer`. So a row that had a pencilled category gets it back,
still in pencil. A pair marked before this visit has nothing remembered and
goes back to uncategorised, and the notice says *uncategorised again* rather
than *as they were*. The remembered state passes through the browser, so the
server checks it like any other input (see the table above).

**An approved pair stays on screen.** A pair approved or withdrawn here stays
listed, in its place by date, until the query changes (a filter, the search,
another page), even when a filter such as *Uncategorised only* no longer
matches it. Otherwise approving a pair would remove the button that undoes it.

**And the page holds still.** Under such a filter the approved pairs leave the
list, so the refreshed page lists the pairs that came after them, moved up.
While any pair is held, those wait: the page keeps the pairs it had when the
first was held. Were they to join, *Approve all 25* would read *Approve all
25* again for pairs nobody had looked at, and its second click would approve
them instead of withdrawing. The footer says how many there are (*This page ·
25 of 60 pairs*), and the pager's next button shows them. It lets the held
pairs go and stays on this page number, because that is where the next pairs
now are; the page after would pass over them.

**Nothing here is optimistic.** The rows change when the server answers, so
the ledger never shows a transfer that was not stored. Meanwhile the approval
buttons wait, and the one pressed reads *Approving…* or *Withdrawing…*. They
are marked `aria-disabled` and ignore clicks rather than being disabled: a
disabled button drops keyboard focus, on every engine, and the undo is then a
tab-hunt away. One click sends at most `MAX_PAIRS_PER_ACTION` (250) pairs.

## Where it lives

| File | Job |
|---|---|
| [`src/lib/transactions/ledgerUrl.ts`](../../src/lib/transactions/ledgerUrl.ts) | the URL ↔ `LedgerUrlQuery` and `LedgerView`: read, write, change |
| [`src/lib/transactions/pagination.ts`](../../src/lib/transactions/pagination.ts) | page sizes and the pager's page numbers |
| [`src/lib/transactions/filters.ts`](../../src/lib/transactions/filters.ts) | query → Prisma predicate |
| [`src/lib/transactions/possibleTransfers.ts`](../../src/lib/transactions/possibleTransfers.ts) | candidate rows → pairs, dismissals, warnings, suggestions, approval rules |
| [`src/lib/transactions/dismissWithinCap.ts`](../../src/lib/transactions/dismissWithinCap.ts) | the one writer of dismissals: prune, cap, store |
| [`src/app/(app)/transactions/PairSummary.tsx`](../../src/app/(app)/transactions/PairSummary.tsx) | a pair's summary line, its bracket and its Approve transfer button |
| [`src/lib/transactions/activeFilters.ts`](../../src/lib/transactions/activeFilters.ts) | query → chips + badge count (not the Show pills) |
| [`src/lib/transactions/quickFilters.ts`](../../src/lib/transactions/quickFilters.ts) | query + counts → the Show strip's pills, and the change each one makes |
| [`src/lib/transactions/filterDraft.ts`](../../src/lib/transactions/filterDraft.ts) | the drawer's draft ↔ the query |
| [`src/lib/transactions/dateRanges.ts`](../../src/lib/transactions/dateRanges.ts) | the one-tap presets, on an injected `today` |
| [`src/app/(app)/transactions/FilterDrawer.tsx`](../../src/app/(app)/transactions/FilterDrawer.tsx) | the drawer, on the shared `Drawer` chrome |
| [`src/app/(app)/transactions/Ledger.tsx`](../../src/app/(app)/transactions/Ledger.tsx) | the button, badge and chip row |
| [`src/app/(app)/transactions/useLedgerUrl.ts`](../../src/app/(app)/transactions/useLedgerUrl.ts) | a thin hook: patches the query and navigates to it, keeping the Details pill (`LedgerView`) |
| [`src/app/(app)/transactions/usePairReview.ts`](../../src/app/(app)/transactions/usePairReview.ts) | the pair actions, and the held pairs that stay on screen |

The drawer's account picker reads the **full** active-account list, not the
importable subset (`canImportTransactions`) used by the import picker and
quick-add — so it can never fail to name an account that owns rows but has
imports switched off.

## The controls card

Everything that acts on the ledger sits in one bounded card, so the table below
reads as a separate object rather than the bottom of a loose pile of controls.
It opens the page's **Review transactions** section, under the page header and
its add actions. The card is contextual:

| | Card contents |
|---|---|
| Nothing selected | `Filters ⌄` (with count badge) · search box · `Approve all N suggested` (when any are pencilled), then the Show strip, then active-filter chips |
| Nothing selected (Possible transfers) | as above, with `Approve all N` / `✓ All approved` for the pairs in place of `Approve all N suggested` |
| Rows selected | `N selected` · **categorize box** · `Delete…` · `Clear` |
| Pairs selected (Possible transfers) | as above, plus `Mark as transfer` · `Not a transfer` (or `Unhide` among hidden pairs) before `Delete…` |

The search input and the categorize combobox share one fixed-width slot, so the
card does not resize as one replaces the other. The search input is **hidden,
not unmounted** — a half-typed query has to survive a stray row click and come
back when the selection clears.

The swap is the point: once rows are selected you have already found them, so
the box's job changes from finding rows to labelling them.

`Delete…` and `Clear` do not exist until rows are selected. The card itself is
always mounted, so the table does not jump.

### Quick filters

Under the search box sits a strip labelled **Show**, with one pill per
shortcut:

| Pill | Param | Pressed, it adds |
|---|---|---|
| Uncategorised | `?uncat=1` | no category and no transfer |
| To approve | `?check=1` | the drawer's own To approve predicate |
| Possible transfers | `?pairs=1` | the pairs view, less the hidden pairs |

One click narrows the ledger; a second puts it back. Pills combine, as the
drawer's settings do.

A pill is not a second filter. It is the drawer's own param:

- **Lit** is read off the URL, so it is lit whenever its param is set, whether
  the pill or the drawer set it. Unticking the drawer's setting, or the
  drawer's `Clear all`, un-lights it.
- **The lit pill is the only sign.** It has no chip and is not in the Filters
  badge: a chip would say the same thing twice, and the badge would count
  something the chip row does not show. Other filters keep their chips.
- **Unpressing** clears its own param and nothing else (Possible transfers
  also leaves the hidden-pairs view). Both directions go back to page one.

A unit test round-trips each pill through the drawer's own
`draftFrom`/`changeFrom` (`filterDraft.ts`), so the two cannot drift.

**Each count is what pressing that pill now would show**, keeping every
other filter: the drawer's, the other lit pills and the search box. So a lit
pill's count is the total on screen, and with no filter on the counts are the
whole ledger's (Uncategorised then matches the page's standfirst and the
dashboard checklist). With To approve lit and an account chosen, Uncategorised
counts that account's rows with no category, all of which are also to
approve. A pill at zero stays, showing 0 and still pressable, so the strip
never jumps.

The counts cannot disagree with the ledger because they are totalled by the
ledger's own code. Each pill's entry in `QUICK_FILTERS` has an `on` (the
change pressing it makes), and `countQuickFilters` passes each pressed query to
`ledgerTotal`, the function behind the page's own `total`: one `ledgerWhere`
count for rows, or the pairs-view filtering for pairs. Under `?pairs=1` the
view's unit is pairs, so every pill then counts pairs: Uncategorised counts
the pairs with a row still to file. Possible transfers follows its own rule
from the view: other filters choose which pairs show, a pair shows when either
row matches, and it counts a pair the user already approved, since the view
still lists it. Pressing it opens the pairs to review, so even in the
hidden-pairs view its count leaves the hidden ones out. With transfers off
its pill is gone, as the drawer's toggle is, and nothing is counted for it.

Cost: the counts run in the page's `Promise.all`, beside the page query, so
the strip renders with the page. A lit pill costs nothing: pressing it changes
nothing (`isPressedAlready`), so its count is the page's own `total`, handed
in as a promise. The exception is Possible transfers in the hidden-pairs
view, whose count is the pairs to review. The pairs a set of filters lets
through (`visiblePairs`) are kept per request, keyed on the user, hidden-or-not
and the row filters, so the page, its total and the strip work them out once;
with no row filter on (`narrowsRows`) every pair shows and nothing is asked of
the rows at all. An unfiltered load therefore pays for the pairing (two
queries) and two counts on top of the page. The lookups a filter needs before
Prisma can express it (a search's Details matches, a Counted in budget row
set) and the pairing itself, a self-join over the whole ledger, are each
wrapped in React `cache()`: done once per request however many counts need
them, never shared between requests.

`QuickFilterCounts` requires a count for every pill (`null` leaves one out), so
a new pill cannot show 0 by omission. The count is formatted once
(`1,234`), and the pill's text and its accessible name both use it.

**Look:** rounded, outlined in `fieldBorder` (3:1 against the ground), filling
on hover. Pressed, it fills with the accent and shows a tick. The accessible
name is constant (`To approve, 15`) and `aria-pressed` carries the state.
Counts use tabular figures, so a changing number barely moves the pill.

**It never moves the table.** The strip is always mounted. While rows are
selected and no pill is lit it is hidden (`inert`, `visibility: hidden`) but
keeps its height, as `Filters` steps aside. With a pill lit it stays: that pill
is the only sign its filter is on. At phone width it stays one line and
scrolls sideways inside itself; the page never gets wider than the screen.
Because a lit pill could then sit out of sight, the strip scrolls itself to
show its lit pills (all of them when they fit, else the first) whenever which
ones are lit changes.

Adding a pill is one entry in `QUICK_FILTERS` (its `on` and `off` changes and
how it reads the query) plus its count from the server.

#### The Details pill

The strip ends with a **Details** pill that is not a filter: it narrows
nothing, so it carries no count and is not in `QUICK_FILTERS`. Pressed, it
opens every row's [details card](transactions.md#details-and-notes) at once.
It is kept in the URL as `?details=1`, so a reload or a shared link keeps the
view, and every other control carries it along: `useLedgerUrl` reads it as a
`LedgerView` and hands it to `ledgerHref` on every navigation. It is **not**
part of `LedgerUrlQuery`: it changes how the rows
look, not which rows the server sends, so pressing it rewrites the address
with `history.replaceState` (which Next folds into `useSearchParams`) rather
than navigating, and the server is not asked for the page again. Keeping it
out of the query also keeps the pairs view's held rows, which reset whenever
the query changes. Lit, it keeps the strip on screen through a selection, as
a lit filter does.

## The table's own chrome

The header follows the design system's `sheet-row-head`: semibold labels in the
body colour, closed by a 2px ink rule.

The footer follows `sheet-row-grand`, the bottom line on the soft ground
between two 2px ink rules, with one deliberate deviation: the spec sets its
amount in `amount-xl`, but the ledger's amount column is 96px and a
five-figure total would overflow it, so the footer uses `amount-strong`. The
rules still carry the emphasis, which is the point the spec is making.

### The total is the page, and says so

`ledgerFooter`
([`src/lib/transactions/totals.ts`](../../src/lib/transactions/totals.ts)) nets
the rows **on screen**, not every matching row. A filtered group usually fits
on one page, where the two are the same number — and when it does not, the
label is what keeps it honest:

| Situation | Label |
|---|---|
| Everything matching fits this page | `Total · 42 transactions` |
| It does not | `This page · 50 of 312` |

Calling a partial sum "Total" would be a lie by omission. The page size is the
constant `PAGE_SIZE` (50) in `pagination.ts`.

The sum runs in integer pence. `0.1 + 0.2` in floating point is
`0.30000000000000004`, and a money total nobody typed is a bug people notice.

The figure renders through `formatAmount` (`src/lib/settings/currency.ts`), as
the amount cells it sums do, so both follow the user's currency and number
format setting.

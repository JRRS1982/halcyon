# Income tax: bands the user never types

**What:** Real UK income-tax bands applied to plan projections, with the personal allowance used once per year.  
**Key points:**
- Bands live in `src/lib/tax/` for the `RUK` (rest of UK) and `SCOTLAND` regimes. The user picks a regime and whether thresholds inflate.
- A year's income and its withdrawals are taxed as one income, so the personal allowance applies once.
- Pension and GIA withdrawals stack on top of the year's other income instead of being taxed independently.
- Pay that arrives already taxed, such as a budgeted salary, is spent as it is. Other income in the same year is taxed on top of it.
- The Prisma enum `TaxRegime` stores `RUK` and `SCOTLAND`. Renaming `RUK` needs a migration.

The projection applies real UK income tax from shipped band data, not a
user-typed blended rate. The design reasoning is in
[the design doc](../superpowers/specs/2026-08-27-uk-income-tax-design.md); this
doc covers what was built and what a reader would otherwise have to
reverse-engineer.

The design closes one defect in particular. Taxing a year's income and a
pension withdrawal as two independent calculations applied the personal
allowance twice. Under-taxing errs in the dangerous direction: it makes a plan
look feasible when it isn't.

## Bands are shipped data, not a setting

UK tax bands are a public fact, identical for every user, and silently wrong
if mistyped. They ship in [`src/lib/tax/bands.ts`](../../src/lib/tax/bands.ts),
keyed by tax year and regime — only two things are stored about the *user*,
because only two are about them: `Plan.taxRegime` (`RUK` | `SCOTLAND`) and
`Plan.thresholdsInflationLinked`. Wales sets no separate income tax rates
today, so it isn't a regime; Northern Ireland follows rest-of-UK.

`src/lib/tax/` sits outside `src/lib/plan/` on purpose: tax is a fact about
the UK, not a feature of the projection. It imports no database and no plan
module.

- `types.ts` — `Regime`, `Band` (`{ upTo: number | null; ratePct: number }`,
  `null` = unbounded), `TaxYear`, `TaxContext`.
- `bands.ts` — the `YEARS` table (one entry, `2025/26`) and the year/context
  lookups.
- `compute.ts` — `taxOn` and `grossFor`, the walk in both directions.
- `published.ts` — `publishedRates` turns the stored table back into what HMRC
  publishes (total-income thresholds, the taper described in words) for the
  plan page's `TaxBandsCard`. It derives from the same table the engine walks,
  so the card cannot drift from the arithmetic.

Bands sit on **taxable income after the personal allowance**, not on total
income — the taper (below) shrinks the allowance rather than moving
thresholds, so computing the allowance first and walking the bands second
keeps the two concerns apart. Rest-of-UK has four bands (including the
taper); Scotland has seven. The same walk in `taxOn`/`grossFor` handles both
without knowing which it's holding.

## The taper is a band, not a special case

Above £100,000 the personal allowance falls by £1 for every £2 of income —
an effective 60% marginal rate between £100,000 and £125,140 (67.5% in
Scotland, on top of the 45% advanced rate). Modelling that as a shrinking
allowance creates a circularity: the allowance depends on total income,
total income depends on the withdrawal, and the withdrawal depends on the
allowance.

It dissolves because the taper is linear: each extra £1 over £100,000 costs
50p of allowance that was being taxed at 40%, so the marginal rate is
40% + 20% = 60%. Keeping the allowance constant and inserting a 60% band
over that stretch is arithmetically identical to the tapered calculation —
verified in `bands.ts`'s comments and in `tests/unit/lib/tax/compute.test.ts` at £30k, £60k,
£100k, £110k, £125,140, £130k and £200k, equal at every point including both
boundaries. In taxable terms (income minus the full £12,570 allowance): the
taper starts at 100,000 − 12,570 = 87,430 and ends at 125,140 − 12,570 =
112,570 — the boundaries the `RUK` band table actually uses.

Scotland's advanced-rate taper band is `45 + (45 × 0.5) = 67.5`, by the same
reasoning.

So the taper is a row in the band table. No circularity, no iteration, no
special case in the walk.

## Two functions, one walk, both directions

`taxOn({ income, year, regime, thresholdScale })` is the forward direction:
subtract the (possibly scaled) personal allowance, walk the bands, accumulate
tax on each width.

`grossFor({ net, alreadyTaxed, year, regime, thresholdScale })` is the
inverse the projection actually needs — "the plan requires £X in hand; how
much must it withdraw?" It walks the same bands with the arithmetic inverted:
each band's *net capacity* is `width × (1 − rate)`, consumed until the
requirement is met, with `alreadyTaxed` shifting where the walk starts.

**`alreadyTaxed` is why the personal allowance is granted once per year, not
once per calculation.** A withdrawal's walk starts where the year's other
income left off, so it's taxed as a continuation of one income rather than as
a second income starting fresh at £0. This is what closes the
double-allowance defect the feature exists to fix — see "One tax context per
projection year," below.

`grossFor`'s band walk is not exact: it rounds an accumulated *gross*, while
`taxOn` rounds an accumulated *tax*, and the two can land on different whole
pounds at a band boundary. So the walk gets gross to within a pound, and
`taxOn` stays the one source of truth for tax. A nudge loop at the bottom of
`grossFor` adjusts gross to the smallest whole-pound figure whose net still
covers the requirement, so the pair never under-funds it. A pound short
compounds across a projection; the loop never allows one.

Both functions are indifferent to how many bands there are: four for
rest-of-UK (including the taper), seven for Scotland, whatever a future year
brings.

## One tax context per projection year

A year's income and any pension/GIA withdrawal are two halves of one
calculation, not two independent ones. `project.ts` builds a single
`taxContextFor(...)` per projection year and threads it through both:

```ts
const taxCtx = taxContextFor({
  projectionYear: input.startYear + yearsElapsed,
  regime: input.taxRegime,
  inflationPct: input.inflationPct,
  inflationLinked: input.thresholdsInflationLinked,
});
const payBeforeTax = grossFor({
  net: income.alreadyTaxedTotal, alreadyTaxed: 0, ...taxCtx,
}).gross;
const taxedBeforeWithdrawals = payBeforeTax + income.taxableTotal;
const incTax =
  taxOn({ income: taxedBeforeWithdrawals, ...taxCtx }).tax -
  taxOn({ income: payBeforeTax, ...taxCtx }).tax;
// … expenses, liabilities, contributions unchanged …
const fund = fundDeficit(
  runAssets, assetBal, -cashflow,
  { alreadyTaxed: taxedBeforeWithdrawals, ...taxCtx },
  age,
);
```

`payBeforeTax` is £0 in a year with no already-taxed pay, which leaves
`incTax` as the tax on the year's taxable income alone. See "Pay that arrives
already taxed," below.

`fundDeficit` (`src/lib/plan/assets.ts`) passes that `alreadyTaxed` through
to `grossFor`/`taxOn` for every taxable pot it drains, and **accumulates
`taxedSoFar` as it goes** — so if two taxable pots are drawn in the same
year, the second is taxed as a continuation of the first, not as its own
withdrawal starting at £0. Two pensions drawn in one year get one allowance
between them, not two.

This is the fix in full: it has two levels. `alreadyTaxed` grants the
allowance once between a year's income and its first withdrawal; `taxedSoFar`
inside `fundDeficit` grants it once again across multiple withdrawals in the
same year. Losing either one reintroduces the double-allowance defect for a
different pair of numbers.

## Pay that arrives already taxed

The Budget records what lands in the bank. A salary there is take-home pay,
and a pension there has had its tax taken by whoever pays it. Taxing either
again understates what the user has to spend: £4,000 a month of take-home
salary lost £7,086 a year (rest-of-UK, 2025/26) before this was built.

An income row has one of three treatments. `taxTreatmentOf`
([`src/lib/plan/tax.ts`](../../src/lib/plan/tax.ts)) reads it from two things
the row already stores, `kind` and `taxable`:

| Treatment | Stored as | What the plan does |
|---|---|---|
| Before tax | `taxable: true` | Takes income tax off it |
| Already taxed | `taxable: false`, any kind but `OTHER` | Uses it as it is, and taxes the year's other income on top of it |
| Tax-free | `taxable: false`, kind `OTHER` | Uses it as it is. It uses no allowance and no band |

A salary, a pension, self-employment profit and rent all count towards the
allowance and the bands, so an untaxed row of one of those kinds can only mean
the tax has been paid. Income that counts towards neither, such as a gift or
child benefit, has no better kind than `OTHER`.

The income drawer's Tax section shows the treatment and offers the two that
fit the row's kind: "Before tax" and "Already taxed", or "Before tax" and
"Tax-free" for an `OTHER` row.

### Other income is taxed on top of it

Already-taxed pay is not tax-free: it has used the personal allowance and the
lower bands. Treating it as tax-free would hand both to the year's taxable
income a second time, which is the defect this feature exists to close.

So `project.ts` works the year's already-taxed pay back to the before-tax
figure it came from with `grossFor`, then taxes the year's taxable income, and
any withdrawal, on top of that figure. Only the tax on the top slice is
charged. The tax inside the pay was taken before the money arrived, and it is
in none of the plan's figures.

Two examples, rest-of-UK 2025/26:

| Year | Pay treated as tax-free | Taxed on top of the pay |
|---|---|---|
| £48,000 take-home salary (£59,053 before tax) and £10,000 of side income | £0 tax on the side income | £4,000 |
| £18,000 pension after tax (£19,357 before tax) and a SIPP withdrawal to put £12,000 in hand | £12,000 withdrawn, £0 tax | £15,000 withdrawn, £3,000 tax |

A year's already-taxed pay is worked back as one sum. That suits a state
pension paid in full with its tax collected through a private pension's tax
code: the two rows together are the after-tax total.

### Which budget sections arrive already taxed

Sync sets `taxable` from the category's section when it **adds** a row
(`incomeTaxableFor`,
[`src/lib/plan/realityDefaults.ts`](../../src/lib/plan/realityDefaults.ts)).
It is an addition-time default, so Sync never rewrites it and the user's own
choice in the drawer stands — see
[`plan-sync.md`](plan-sync.md#addition-time-defaults-are-not-updates).

| Budget section | Added as | Why |
|---|---|---|
| Salary | Already taxed | PAYE takes the tax before pay day |
| Pensions | Already taxed | The payer takes the tax under PAYE too |
| Side income | Before tax | Paid in full; the tax is settled later through self-assessment |
| Investments | Before tax | Interest, dividends and rent are paid in full |
| Other | Before tax | Unknown. Over-taxing makes a plan look tighter than it is, which is the safer error |

So a second job paid through PAYE belongs under Salary, and the Side income
help says so. One budgeted under Side income anyway is added as before tax;
switching its plan row to "Already taxed" corrects it.

### Limits

- **The work-back knows income tax only.** National Insurance and workplace
  pension contributions also come off pay before it lands, so the real
  before-tax salary is higher than the one the plan infers. That changes the
  result only when a band edge sits between the two figures, and it can only
  under-tax the income on top. Example: £40,000 of take-home pay is inferred
  as £46,857 before tax, under the £50,270 higher-rate threshold. With
  National Insurance the real salary is about £50,670, over it. The plan taxes
  £5,000 of side income beside it £1,318; all of it at 40% would be £2,000.
- **Two salaries are worked back as one.** `project.ts` adds every
  already-taxed row in a year together and passes the sum to `grossFor` once,
  so the two share one personal allowance and one walk up the bands. That is
  right when PAYE took the tax due on the combined pay, which is the usual
  case: the main job gets the allowance and the second job's tax code gives it
  none. A £30,000 job and a £10,000 job taken home as £34,514 between them
  work back to exactly £40,000. It goes wrong when the tax codes do not match
  the year's bill, for example both jobs given the allowance. Then take-home
  is £36,514, the plan infers £42,500 before tax, and income on top is taxed
  from £2,500 too high in the bands: £10,000 of side income is charged £2,446
  where the true figure is £2,000. The year as a whole is still under-taxed.
  The £2,000 the two codes missed, which HMRC collects later through a tax
  code, is in no figure until the budget's take-home falls.
- **Already-taxed pay follows its growth setting, not the thresholds.** With
  thresholds frozen, a real pay packet loses a larger share to tax each year.
  The plan does not shrink an already-taxed amount for that.

## Which wrappers are taxed on withdrawal

`isTaxableOnWithdrawal` (`src/lib/plan/tax.ts`) is unrelated to the band
arithmetic — it just says which wrappers are taxed as income when money comes
*out*: `PENSION` and `GIA`. Everything else (`ISA`, `CASH`, …) is drawn
untaxed. `fundDeficit` drains assets in ascending `drawdownPriority`; for a
taxable pot it either drains the whole balance (settled directly via
`taxDelta`, when the balance's net proceeds don't exceed the remaining need —
there's nothing left to solve for, so the inverse walk isn't needed) or
grosses up through `grossFor` when the balance's net proceeds do exceed the
need, to work out exactly how much of it to withdraw.

A gross at or above the balance drains too. The nudge in `grossFor` never
under-funds, so when the need sits within a pound of what a full drain nets, it
can answer with more than the pot holds. Draining instead closes the pot at
exactly zero, not a fraction of a pound negative that `grow()` would compound
for every remaining year.

## GIA: the most misleading number this feature can produce

`isTaxableOnWithdrawal` treats a GIA withdrawal as taxable **income**. Under
the old flat blended rate that read as a rough stand-in for the real tax on a
GIA (capital gains, not income tax). Under real bands it no longer does: a
£60k/year spend funded from a £1m GIA now books tens of thousands of pounds
of *income* tax against £0 from an equivalent ISA, and a GIA-heavy plan can
be pushed straight into the 60% taper band — a marginal rate that has nothing
to do with the real liability, which is capital gains tax, often nil after
allowances and the CGT annual exempt amount.

Capital gains tax is out of scope (below), so this approximation was never
correct, but bands changed its character: it went from "roughly the right
order of magnitude" to "a number that can be actively misleading," because
it now interacts with the same progressive bands as salary and pension
income. **Nobody should read a GIA drawdown's tax figure in this projection
as a modelled CGT estimate.** Treat GIA tax output as a placeholder, not an
answer, until CGT modelling exists.

## Which tax year applies, and the maintenance hazard

`taxYearFor(year)` looks a year up in the `YEARS` table and **falls back to
the most recent entry if it isn't found**:

```ts
export function taxYearFor(year: string): TaxYear {
  return YEARS.find((y) => y.year === year) ?? LATEST_YEAR;
}
```

Today `taxContextFor` always asks for `LATEST_YEAR.year`, so the fallback
never fires in practice — but it is not what makes future years safe. The
table holds exactly one entry (`2025/26`). When the next UK tax year lands
and nobody adds it, **nothing fails.** The app keeps computing tax against
2025/26's bands and personal allowance forever, silently. There is no error,
no warning, no test that goes red on its own — a stale table looks
indistinguishable from a correct one until someone checks the numbers by
hand against gov.uk.

In tax code, a silent wrong-year fallback is not a convenience — it's a wrong
number with no signal. **This is recorded as a deferred item.** Whoever adds
the second tax year to `YEARS` must also make the fallback loud: fail, warn,
or otherwise surface that `taxYearFor` couldn't find the year it was asked
for, rather than quietly substituting the newest one. Adding a year's data is
in scope for a routine update; changing what a *missing* year does is not
optional cleanup, it's the other half of the same job.

## The inflation anchor

`Plan.thresholdsInflationLinked` (default `true`) controls whether the
personal allowance and every finite band ceiling scale up in later
projection years, or stay frozen at the 2025/26 figures forever.

The anchor for "how many years of inflation have passed" is the calendar
year the **latest known tax year ends in** — `endsInCalendarYear: 2026` for
`2025/26`, not the year the tax year is named after (2025). A projection
year in `project.ts` is a plain calendar year, while a UK tax year straddles
two (2025/26 runs 6 April 2025 → 5 April 2026). Since most of calendar 2026
falls inside 2025/26, calendar 2026 is still served by the 2025/26 table
unscaled — `thresholdScale` is 1 — and calendar 2027 is the first year that
gets one full year of inflation applied. Everything on or before the anchor
year gets scale 1 regardless of the toggle, because there's nothing to
inflate yet:

```ts
const exponent = Math.max(0, projectionYear - LATEST_YEAR.endsInCalendarYear);
const thresholdScale = inflationLinked ? (1 + inflationPct / 100) ** exponent : 1;
```

Whoever adds `2026/27` to the table needs this rule too: the anchor moves to
whatever calendar year the new latest entry ends in, and the exponent counts
from there.

**Why the toggle defaults to inflation-linked**, when frozen thresholds are
the superficially conservative (more-tax) choice: frozen is not conservative
over a fifty-year projection, it's implausible. At 2.5% inflation, prices
roughly 2.7× over forty years, so a £50,000 salary becomes ~£134,000 nominal
against a higher-rate threshold still stuck at £50,270 — nearly two thirds of
income taxed at 40%, swamping every other assumption in the model. Measured
on this engine: a SIPP-funded retirement with £40k of inflation-linked spend
sees its effective withdrawal tax rate rise from 14.6% at age 60, to 23.4% at
75, to 35.6% at 95 — purely from fiscal drag against frozen thresholds. The
plan already has a real pessimism lever, `returnSpreadPct`; tax doesn't need
to carry that job too. A user who wants the pessimistic read can still switch
the toggle off.

## Out of scope

Named so nobody builds these by accident:

- **National Insurance, dividend and capital-gains rates.** Income tax only
  — see the GIA caveat above for where that specifically bites.
- **Wales and Northern Ireland as separate regimes.** Neither sets different
  income tax rates today.
- **The real 2027/28 threshold freeze.** UK policy currently freezes
  thresholds through 2027/28 before (presumably) uprating; this feature ships
  one toggle — inflated from the anchor year, or frozen forever — rather than
  modelling the freeze-then-uprate shape. A later refinement if it earns its
  place.
- **A per-band breakdown of the user's own tax.** `TaxBandsCard` shows the
  published rates, not how much of the user's income fell in each band.
- **Marriage allowance, blind person's allowance, salary sacrifice**, and
  every other adjustment to taxable income. The model taxes what the plan
  already calls taxable income.
- **Multiple tax years in the table.** One entry (`2025/26`) ships today.
  Adding a second year is expected, routine work — but per "the maintenance
  hazard" above, it must also make `taxYearFor`'s fallback loud, not just
  append a row.

## Code map

| Concern | File |
|---|---|
| `Regime`, `Band`, `TaxYear`, `TaxContext` | [`src/lib/tax/types.ts`](../../src/lib/tax/types.ts) |
| Band data (`2025/26`, `RUK`/`SCOTLAND`), `taxYearFor`, `bandsFor`, `taxContextFor` | [`src/lib/tax/bands.ts`](../../src/lib/tax/bands.ts) |
| `taxOn` (forward), `grossFor` (inverse) | [`src/lib/tax/compute.ts`](../../src/lib/tax/compute.ts) |
| Which wrappers are taxed on withdrawal (`PENSION`, `GIA`); an income row's treatment (`taxTreatmentOf`) | [`src/lib/plan/tax.ts`](../../src/lib/plan/tax.ts) |
| A year's income split into taxable, already taxed and neither | [`src/lib/plan/streams.ts`](../../src/lib/plan/streams.ts) |
| One tax context per year; the work-back from already-taxed pay; `incTax`, threaded into `fundDeficit` | [`src/lib/plan/project.ts`](../../src/lib/plan/project.ts) |
| Which budget sections Sync adds as already taxed (`incomeTaxableFor`) | [`src/lib/plan/realityDefaults.ts`](../../src/lib/plan/realityDefaults.ts) |
| `fundDeficit`: drains taxable pots, accumulates `taxedSoFar` across pots | [`src/lib/plan/assets.ts`](../../src/lib/plan/assets.ts) |
| Published-rates view derived from the band table | [`src/lib/tax/published.ts`](../../src/lib/tax/published.ts) |
| `Plan.taxRegime`, `Plan.thresholdsInflationLinked`, `TaxRegime` enum | [`prisma/schema.prisma`](../../prisma/schema.prisma) |
| Regime picker + inflation-linked checkbox | [`src/app/(app)/plan/AssumptionsPanel.tsx`](<../../src/app/(app)/plan/AssumptionsPanel.tsx>) |
| Published bands card on the plan page | [`src/app/(app)/plan/TaxBandsCard.tsx`](<../../src/app/(app)/plan/TaxBandsCard.tsx>) |
| The income drawer's Tax section | [`src/app/(app)/plan/IncomesTable.tsx`](<../../src/app/(app)/plan/IncomesTable.tsx>) |

### Testing

- **Unit**
  - [`tests/unit/lib/tax/compute.test.ts`](../../tests/unit/lib/tax/compute.test.ts):
    the walk both directions (allowance boundary, band ceilings, the taper's
    60% equivalence, Scottish boundaries, the `grossFor`/`taxOn` inverse).
  - [`tests/unit/lib/tax/bands.test.ts`](../../tests/unit/lib/tax/bands.test.ts):
    the inflation anchor (scale 1 through the anchor year, compounding after,
    toggle off pins scale at 1).
  - [`tests/unit/lib/tax/published.test.ts`](../../tests/unit/lib/tax/published.test.ts):
    the stored figures really are the published ones.
  - [`tests/unit/lib/plan/tax.test.ts`](../../tests/unit/lib/plan/tax.test.ts):
    `isTaxableOnWithdrawal` and `taxTreatmentOf`.
  - [`tests/unit/lib/plan/project.alreadyTaxed.test.ts`](../../tests/unit/lib/plan/project.alreadyTaxed.test.ts):
    take-home pay spent in full, side income and a withdrawal taxed on top of
    it, tax-free income left out of the bands, and the work-back under the
    plan's own regime and the year's inflated thresholds.
  - [`tests/unit/app/(app)/plan/IncomesTable.test.tsx`](<../../tests/unit/app/(app)/plan/IncomesTable.test.tsx>):
    the drawer's wording for each treatment, and what choosing one saves.
  - [`tests/unit/lib/plan/project.test.ts`](../../tests/unit/lib/plan/project.test.ts)
    and [`tests/unit/lib/plan/assets.test.ts`](../../tests/unit/lib/plan/assets.test.ts):
    the double-allowance case (a second taxable pot stacks on the first; a draw
    inside the unused allowance costs nothing), the inflation toggle, and the
    regime case (SCOTLAND and RUK tax the same income differently).
- **Integration**
  - [`tests/integration/schema.taxRegime.integration.test.ts`](../../tests/integration/schema.taxRegime.integration.test.ts):
    a plan round-trips `taxRegime` and `thresholdsInflationLinked`, and
    `taxRegime` defaults to `RUK`. It does not run the projection.
  - [`tests/integration/app/(app)/plan/syncActions.takeHomePay.integration.test.ts`](<../../tests/integration/app/(app)/plan/syncActions.takeHomePay.integration.test.ts>):
    a budgeted salary through `createPlan` and `syncPlan` into the projection,
    each income section's default, and a Sync leaving the user's choice alone.
- **No e2e.** It is arithmetic behind the existing Assumptions panel and
  projection screens.

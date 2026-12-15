import { TEST_USER_ID } from "@test/support/helpers";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";
import { possibleTransferCandidates } from "@/lib/transactions/currentPairs";
import {
  countQuickFilters,
  getTransactionsPage,
} from "@/lib/transactions/ledger";
import { parseLedgerUrl } from "@/lib/transactions/ledgerUrl";
import { PAIRS_PER_PAGE } from "@/lib/transactions/pagination";
import {
  isMatch,
  type PairCandidate,
  snapshotOf,
} from "@/lib/transactions/possibleTransfers";

const OTHER_USER = "00000000-0000-0000-0000-0000000000bb";

const account = (name: string, userId = TEST_USER_ID) =>
  prisma.account.create({
    data: { userId, name, ...buildAccountData({ type: "CURRENT_ACCOUNT" }) },
  });

const tx = (
  accountId: string,
  date: string,
  amount: number,
  extra: { userId?: string; categoryId?: string; deletedAt?: Date } = {},
) =>
  prisma.transaction.create({
    data: {
      userId: extra.userId ?? TEST_USER_ID,
      accountId,
      date: new Date(date),
      amount,
      description: `${amount} on ${date}`,
      categoryId: extra.categoryId,
      deletedAt: extra.deletedAt,
    },
  });

const pairsPage = (query: Parameters<typeof getTransactionsPage>[1] = {}) =>
  getTransactionsPage(TEST_USER_ID, { possibleTransfers: true, ...query });

describe("possible transfers (integration)", () => {
  test("finds a move out of one account and into another, both rows in order", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    const out = await tx(current.id, "2026-11-03", -200);
    const into = await tx(savings.id, "2026-11-04", 200);

    const page = await pairsPage();

    expect(page.total).toBe(1);
    expect(page.items.map((row) => row.id)).toEqual([out.id, into.id]);
    expect(page.pairs).toEqual([
      expect.objectContaining({
        outId: out.id,
        inId: into.id,
        amount: 200,
        daysApart: 1,
        outAccountName: "Current",
        inAccountName: "Savings",
        isHidden: false,
      }),
    ]);
  });

  test("ignores the same account, deleted rows, the wrong window and other users", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    await tx(current.id, "2026-11-01", -10);
    await tx(current.id, "2026-11-01", 10); // same account
    await tx(current.id, "2026-11-01", -20);
    await tx(savings.id, "2026-11-01", 20, { deletedAt: new Date() });
    await tx(current.id, "2026-11-01", -30);
    await tx(savings.id, "2026-11-05", 30); // four days apart
    await prisma.user.create({ data: { id: OTHER_USER } });
    const theirs = await account("Theirs", OTHER_USER);
    await tx(current.id, "2026-11-01", -40);
    await tx(theirs.id, "2026-11-01", 40, { userId: OTHER_USER });

    const page = await pairsPage();

    expect(page.total).toBe(0);
    expect(page.items).toEqual([]);
  });

  test("an account filter still shows the other account's side", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    await tx(current.id, "2026-11-03", -200);
    const into = await tx(savings.id, "2026-11-03", 200);

    const page = await pairsPage({ accountId: current.id });

    expect(page.items.map((row) => row.id)).toContain(into.id);
  });

  test("uncategorised only keeps a pair while one row still needs dealing with", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    const food = await prisma.category.create({
      data: {
        userId: TEST_USER_ID,
        type: "EXPENSE",
        section: "VARIABLE",
        label: "Food",
      },
    });
    await tx(current.id, "2026-11-01", -50, { categoryId: food.id });
    await tx(savings.id, "2026-11-01", 50, { categoryId: food.id });
    await tx(current.id, "2026-11-02", -60, { categoryId: food.id });
    const open = await tx(savings.id, "2026-11-02", 60);

    const page = await pairsPage({ onlyUncategorized: true });

    expect(page.total).toBe(1);
    expect(page.pairs?.[0]?.inId).toBe(open.id);
  });

  test("pages by pair, newest first, never splitting one", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    for (let i = 0; i <= PAIRS_PER_PAGE; i++) {
      const day = `2026-01-${String(1 + i).padStart(2, "0")}`;
      await tx(current.id, day, -(100 + i));
      await tx(savings.id, day, 100 + i);
    }

    const first = await pairsPage();
    const second = await pairsPage({ offset: PAIRS_PER_PAGE });

    expect(first.total).toBe(PAIRS_PER_PAGE + 1);
    expect(first.items).toHaveLength(PAIRS_PER_PAGE * 2);
    expect(first.pairs?.[0]?.amount).toBe(100 + PAIRS_PER_PAGE);
    expect(second.items).toHaveLength(2);
    expect(second.pairs?.[0]?.amount).toBe(100);
  });

  test("a dismissed pair leaves the list and shows only among hidden pairs", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    const out = await tx(current.id, "2026-11-03", -75);
    const into = await tx(savings.id, "2026-11-03", 75);
    const candidate = (row: typeof out) => ({
      id: row.id,
      date: "2026-11-03",
      amount: Number(row.amount),
      accountId: row.accountId,
      transferAccountId: null,
    });
    await prisma.dismissedTransferPair.create({
      data: {
        userId: TEST_USER_ID,
        ...snapshotOf(candidate(out), candidate(into)),
        firstDate: new Date("2026-11-03"),
        secondDate: new Date("2026-11-03"),
      },
    });

    expect((await pairsPage()).total).toBe(0);
    const hidden = await pairsPage({ showHiddenPairs: true });
    expect(hidden.pairs).toEqual([
      expect.objectContaining({ outId: out.id, isHidden: true }),
    ]);
  });

  test("the ordinary ledger carries no pairs", async () => {
    const page = await getTransactionsPage(TEST_USER_ID, {});
    expect(page.pairs).toBeNull();
  });
});

describe("possibleTransferCandidates (integration)", () => {
  test("the SQL finds exactly the rows the pure rule would pair", async () => {
    // The rule lives twice: in the join, which narrows, and in isMatch, which
    // decides. If the join drops a row isMatch would pair, that pair is never
    // offered, so the two are checked against each other here.
    const a = await account("A");
    const b = await account("B");
    const base = "2026-06-10";
    const day = (offset: number) => {
      const d = new Date(`${base}T00:00:00.000Z`);
      d.setUTCDate(d.getUTCDate() + offset);
      return d.toISOString().slice(0, 10);
    };
    await tx(a.id, base, -100);
    for (const offset of [-4, -3, -1, 0, 2, 3, 4]) {
      await tx(b.id, day(offset), 100);
    }
    await tx(a.id, base, 100); // same account
    await tx(b.id, base, -100); // same sign
    await tx(b.id, base, 100.01); // a penny off
    await tx(a.id, day(10), 0);
    await tx(b.id, day(10), 0);
    await tx(a.id, day(20), -0.3);
    await tx(b.id, day(20), 0.3);

    const live = await prisma.transaction.findMany({
      where: { userId: TEST_USER_ID, deletedAt: null },
    });
    const asCandidate = (row: (typeof live)[number]): PairCandidate => ({
      id: row.id,
      date: row.date.toISOString().slice(0, 10),
      amount: Number(row.amount),
      accountId: row.accountId,
      transferAccountId: row.transferAccountId,
    });
    const rows = live.map(asCandidate);
    const expected = rows
      .filter((row) => rows.some((other) => isMatch(row, other)))
      .map((row) => row.id)
      .sort();

    const found = (await possibleTransferCandidates(TEST_USER_ID))
      .map((row) => row.id)
      .sort();

    expect(found).toEqual(expected);
    expect(found.length).toBeGreaterThan(0);
  });
});

// As the page calls it: the page's own total passed in for a lit pill, and
// the page awaited too, as page.tsx awaits it. Left running, the read outlives
// the test, and the next test's reset can empty Account between its two
// queries: a ledger row with no account, failing whichever test is running.
const stripCounts = async (
  userId: string,
  params: Record<string, string>,
  transfersEnabled: boolean,
) => {
  const query = parseLedgerUrl(params);
  const page = getTransactionsPage(userId, query);
  const [counts] = await Promise.all([
    countQuickFilters(
      userId,
      query,
      transfersEnabled,
      page.then(({ total }) => total),
    ),
    page,
  ]);
  return counts;
};

const pillCount = async (
  params: Record<string, string> = {},
  userId = TEST_USER_ID,
) => (await stripCounts(userId, params, true)).possibleTransfers;

// The Show strip's Possible transfers pill counts the pairs the view would
// list under the other filters: every pair of the user's with no filter on,
// less the ones they hid.
describe("countQuickFilters: Possible transfers (integration)", () => {
  test("counts the user's undismissed pairs, not another user's", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    await tx(current.id, "2026-11-01", -10);
    await tx(savings.id, "2026-11-01", 10);
    const out = await tx(current.id, "2026-11-03", -75);
    const into = await tx(savings.id, "2026-11-03", 75);
    await prisma.dismissedTransferPair.create({
      data: {
        userId: TEST_USER_ID,
        ...snapshotOf(
          {
            id: out.id,
            date: "2026-11-03",
            amount: -75,
            accountId: current.id,
            transferAccountId: null,
          },
          {
            id: into.id,
            date: "2026-11-03",
            amount: 75,
            accountId: savings.id,
            transferAccountId: null,
          },
        ),
        firstDate: new Date("2026-11-03"),
        secondDate: new Date("2026-11-03"),
      },
    });
    await prisma.user.create({ data: { id: OTHER_USER } });
    const theirs = await account("Theirs", OTHER_USER);
    const theirSavings = await account("Their savings", OTHER_USER);
    await tx(theirs.id, "2026-11-01", -40, { userId: OTHER_USER });
    await tx(theirSavings.id, "2026-11-01", 40, { userId: OTHER_USER });

    expect(await pillCount()).toBe(1);
    expect(await pillCount({}, OTHER_USER)).toBe(1);
    expect(await pillCount({ acct: current.id })).toBe(1);
  });

  // Pressing the pill opens the pairs to review, so in the hidden-pairs view
  // the lit pill counts those, not the hidden pairs on screen.
  test("in the hidden-pairs view, counts the pairs to review", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    await tx(current.id, "2026-11-01", -10);
    await tx(savings.id, "2026-11-01", 10);
    await tx(current.id, "2026-11-02", -20);
    await tx(savings.id, "2026-11-02", 20);
    const out = await tx(current.id, "2026-11-03", -75);
    const into = await tx(savings.id, "2026-11-03", 75);
    await prisma.dismissedTransferPair.create({
      data: {
        userId: TEST_USER_ID,
        ...snapshotOf(
          {
            id: out.id,
            date: "2026-11-03",
            amount: -75,
            accountId: current.id,
            transferAccountId: null,
          },
          {
            id: into.id,
            date: "2026-11-03",
            amount: 75,
            accountId: savings.id,
            transferAccountId: null,
          },
        ),
        firstDate: new Date("2026-11-03"),
        secondDate: new Date("2026-11-03"),
      },
    });

    expect((await pairsPage({ showHiddenPairs: true })).total).toBe(1);
    expect(await pillCount({ pairs: "1", hidden: "1" })).toBe(2);
  });

  // Other filters choose which pairs show, and a pair shows when either row
  // matches: so an account filter counts pairs with a side in that account.
  test("counts the pairs the view would show under the other filters", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    const isa = await account("ISA");
    await tx(current.id, "2026-11-01", -10);
    await tx(savings.id, "2026-11-01", 10);
    await tx(isa.id, "2026-11-05", -20);
    await tx(savings.id, "2026-11-05", 20);

    const params = { acct: current.id };
    expect(await pillCount(params)).toBe(1);
    expect(await pillCount({ acct: savings.id })).toBe(2);
    const pressed = await pairsPage(parseLedgerUrl({ ...params, pairs: "1" }));
    expect(pressed.total).toBe(1);
  });

  // Lit, every pill speaks the view's unit: pairs. Uncategorised then counts
  // the pairs left with a row still to file.
  test("with the pill lit, the other pills count pairs too", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    const food = await prisma.category.create({
      data: {
        userId: TEST_USER_ID,
        type: "EXPENSE",
        section: "VARIABLE",
        label: "Food",
      },
    });
    await tx(current.id, "2026-11-01", -50, { categoryId: food.id });
    await tx(savings.id, "2026-11-01", 50, { categoryId: food.id });
    await tx(current.id, "2026-11-02", -60, { categoryId: food.id });
    await tx(savings.id, "2026-11-02", 60);

    const result = await stripCounts(TEST_USER_ID, { pairs: "1" }, true);

    expect(result).toEqual({
      uncategorized: 1,
      toCheck: 1,
      possibleTransfers: 2,
    });
  });

  test("is not counted with transfers off", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    await tx(current.id, "2026-11-01", -10);
    await tx(savings.id, "2026-11-01", 10);

    const result = await stripCounts(TEST_USER_ID, {}, false);
    expect(result.possibleTransfers).toBeNull();
  });
});

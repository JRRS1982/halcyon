import { TEST_USER_ID } from "@test/support/helpers";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";
import { getOrProvisionCategories } from "@/lib/transactions/categories";
import {
  countQuickFilters,
  countUncategorized,
  getTransactionsPage,
} from "@/lib/transactions/ledger";
import { parseLedgerUrl } from "@/lib/transactions/ledgerUrl";

const makePeriod = () =>
  prisma.financialPeriod.create({
    data: {
      userId: TEST_USER_ID,
      granularity: "MONTH",
      startDate: new Date("2026-03-01"),
      endDate: new Date("2026-03-31"),
      label: "Mar 2026",
    },
  });

const expenseItem = (periodId: string, label: string) =>
  prisma.budgetItem.create({
    data: { periodId, type: "EXPENSE", section: "VARIABLE", label, budget: 0 },
  });

describe("getOrProvisionCategories (integration)", () => {
  // Linking both of a month's "Groceries" rows to one category would show its
  // whole actual on each, and count it twice.
  test("backfills categories from budget labels, deduped, linking one row a month", async () => {
    const period = await makePeriod();
    await expenseItem(period.id, "Groceries");
    await expenseItem(period.id, "groceries "); // case/space variant → same
    await expenseItem(period.id, "Rent");

    const cats = await getOrProvisionCategories(TEST_USER_ID);

    expect(cats.map((c) => c.label).sort()).toEqual(["Groceries", "Rent"]);
    const items = await prisma.budgetItem.findMany({
      where: { period: { userId: TEST_USER_ID } },
      select: { categoryId: true },
    });
    const linked = items.flatMap((i) => i.categoryId ?? []);
    expect(linked.sort()).toEqual(cats.map((c) => c.id).sort());
  });

  test("two first visits at once make one set of categories", async () => {
    const period = await makePeriod();
    await expenseItem(period.id, "Groceries");
    await expenseItem(period.id, "Rent");

    await Promise.all([
      getOrProvisionCategories(TEST_USER_ID),
      getOrProvisionCategories(TEST_USER_ID),
    ]);

    expect(await prisma.category.count()).toBe(2);
  });

  test("is idempotent — a second call creates nothing new", async () => {
    const period = await makePeriod();
    await expenseItem(period.id, "Rent");
    const first = await getOrProvisionCategories(TEST_USER_ID);
    const second = await getOrProvisionCategories(TEST_USER_ID);
    expect(second).toHaveLength(first.length);
    expect(
      await prisma.category.count({ where: { userId: TEST_USER_ID } }),
    ).toBe(first.length);
  });
});

describe("ledger queries (integration)", () => {
  const seedTxns = async () => {
    const account = await prisma.account.create({
      data: {
        userId: TEST_USER_ID,
        name: "Cur",
        ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
      },
    });
    const cat = await prisma.category.create({
      data: {
        userId: TEST_USER_ID,
        type: "EXPENSE",
        section: "VARIABLE",
        label: "Food",
      },
    });
    await prisma.transaction.createMany({
      data: [
        {
          userId: TEST_USER_ID,
          accountId: account.id,
          categoryId: cat.id,
          date: new Date("2026-03-03"),
          amount: -5,
          description: "Tesco",
        },
        {
          userId: TEST_USER_ID,
          accountId: account.id,
          categoryId: null,
          date: new Date("2026-03-02"),
          amount: -9,
          description: "Shell garage",
        },
        {
          userId: TEST_USER_ID,
          accountId: account.id,
          categoryId: null,
          date: new Date("2026-03-01"),
          amount: -3,
          description: "Greggs",
          note: "Lunch with Sam",
        },
      ],
    });
  };

  test("returns newest-first and counts uncategorized", async () => {
    await seedTxns();
    const page = await getTransactionsPage(TEST_USER_ID);
    expect(page.items.map((t) => t.description)).toEqual([
      "Tesco",
      "Shell garage",
      "Greggs",
    ]);
    expect(page.total).toBe(3);
    expect(await countUncategorized(TEST_USER_ID)).toBe(2);
  });

  test("filters by search and by uncategorized", async () => {
    await seedTxns();
    const search = await getTransactionsPage(TEST_USER_ID, { search: "shell" });
    expect(search.items.map((t) => t.description)).toEqual(["Shell garage"]);

    const uncategorized = await getTransactionsPage(TEST_USER_ID, {
      onlyUncategorized: true,
    });
    expect(uncategorized.items).toHaveLength(2);
  });

  test("search also finds a row by its note or its category", async () => {
    await seedTxns();
    const byNote = await getTransactionsPage(TEST_USER_ID, { search: "sam" });
    expect(byNote.items.map((t) => t.description)).toEqual(["Greggs"]);

    const byCategory = await getTransactionsPage(TEST_USER_ID, {
      search: "food",
    });
    expect(byCategory.items.map((t) => t.description)).toEqual(["Tesco"]);
  });

  // A transfer has no category; its category cell reads "Transfer to ISA" or
  // "Transfer from ISA". If search ignores that, a user typing what they see
  // finds nothing.
  describe("search finds transfers by what their category cell says", () => {
    const seedTransfers = async () => {
      await seedTxns();
      const cur = await prisma.account.findFirstOrThrow({
        where: { userId: TEST_USER_ID, name: "Cur" },
      });
      const isa = await prisma.account.create({
        data: {
          userId: TEST_USER_ID,
          name: "Vanguard ISA",
          ...buildAccountData({ type: "STOCKS_ISA" }),
        },
      });
      await prisma.transaction.createMany({
        data: [
          {
            userId: TEST_USER_ID,
            accountId: cur.id,
            transferAccountId: isa.id,
            date: new Date("2026-03-04"),
            amount: -200,
            description: "STO 1234",
          },
          {
            userId: TEST_USER_ID,
            accountId: cur.id,
            transferAccountId: isa.id,
            date: new Date("2026-03-05"),
            amount: 50,
            description: "Withdrawal 99",
          },
        ],
      });
    };
    const found = async (search: string) =>
      (await getTransactionsPage(TEST_USER_ID, { search })).items
        .map((t) => t.description)
        .sort();

    test("by the account it moved to or from", async () => {
      await seedTransfers();
      expect(await found("vanguard")).toEqual(["STO 1234", "Withdrawal 99"]);
    });

    test("by the word transfer, or the start of it", async () => {
      await seedTransfers();
      expect(await found("transfer")).toEqual(["STO 1234", "Withdrawal 99"]);
      expect(await found("trans")).toEqual(["STO 1234", "Withdrawal 99"]);
    });

    test("by the phrase, with to and from following the money", async () => {
      await seedTransfers();
      expect(await found("transfer to vanguard")).toEqual(["STO 1234"]);
      expect(await found("Transfer from Vanguard ISA")).toEqual([
        "Withdrawal 99",
      ]);
    });

    test("and not for a word that only shares a few letters", async () => {
      await seedTransfers();
      expect(await found("tr")).toEqual([]);
    });
  });

  // The Details panel shows the import columns a user kept (a bank's own
  // "Pot transfer" type, say). If search skips them, the one word a user can
  // see on the row finds nothing.
  describe("search reads the kept import columns (Details)", () => {
    const seedDetails = async () => {
      await seedTxns();
      const cur = await prisma.account.findFirstOrThrow({
        where: { userId: TEST_USER_ID, name: "Cur" },
      });
      await prisma.transaction.create({
        data: {
          userId: TEST_USER_ID,
          accountId: cur.id,
          date: new Date("2026-03-06"),
          amount: 50,
          description: "Bills",
          extra: { Type: "Pot transfer", Name: "Bills Pot" },
        },
      });
    };
    const found = async (search: string) =>
      (await getTransactionsPage(TEST_USER_ID, { search })).items.map(
        (t) => t.description,
      );

    test("finds a row by a kept column's value", async () => {
      await seedDetails();
      expect(await found("pot transfer")).toEqual(["Bills"]);
      expect(await found("BILLS POT")).toEqual(["Bills"]);
    });

    test("reads the values, not the column names", async () => {
      await seedDetails();
      expect(await found("type")).toEqual([]);
    });

    // The Details lookup is raw SQL outside Prisma's usual where. The outcome
    // is fenced twice: the lookup filters on the user itself, and the ledger
    // query wraps the ids it returns in the user's own filter, so this passes
    // even if either fence alone were dropped (checked by removing the SQL's).
    test("never finds another user's row", async () => {
      await seedDetails();
      const other = await prisma.user.create({
        data: { id: "00000000-0000-0000-0000-0000000000bb" },
      });
      const theirAccount = await prisma.account.create({
        data: {
          userId: other.id,
          name: "Theirs",
          ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
        },
      });
      await prisma.transaction.create({
        data: {
          userId: other.id,
          accountId: theirAccount.id,
          date: new Date("2026-03-07"),
          amount: 75,
          description: "Their pot",
          extra: { Type: "Pot transfer" },
        },
      });
      expect(await found("pot transfer")).toEqual(["Bills"]);
    });
  });

  test("a % or _ in the search is matched literally", async () => {
    await seedTxns();
    const percent = await getTransactionsPage(TEST_USER_ID, { search: "%" });
    expect(percent.items).toHaveLength(0);
    const underscore = await getTransactionsPage(TEST_USER_ID, {
      search: "_",
    });
    expect(underscore.items).toHaveLength(0);
  });

  test("sorts by amount ascending", async () => {
    await seedTxns();
    const page = await getTransactionsPage(TEST_USER_ID, {
      sortColumn: "amount",
      sortDir: "asc",
    });
    expect(page.items.map((t) => t.amount)).toEqual([-9, -5, -3]);
  });
});

describe("ledger filters (integration)", () => {
  // Two accounts, two categories, a transfer, and both signs of amount — the
  // combinations the drawer's filters have to tell apart against real SQL.
  const seedMixed = async () => {
    const [current, savings] = await Promise.all([
      prisma.account.create({
        data: {
          userId: TEST_USER_ID,
          name: "Current",
          ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
        },
      }),
      prisma.account.create({
        data: {
          userId: TEST_USER_ID,
          name: "Savings",
          ...buildAccountData({ type: "SAVINGS" }),
        },
      }),
    ]);
    const [food, salary] = await Promise.all([
      prisma.category.create({
        data: {
          userId: TEST_USER_ID,
          type: "EXPENSE",
          section: "VARIABLE",
          label: "Food",
        },
      }),
      prisma.category.create({
        data: {
          userId: TEST_USER_ID,
          type: "INCOME",
          section: "SALARY",
          label: "Salary",
        },
      }),
    ]);

    await prisma.transaction.createMany({
      data: [
        {
          userId: TEST_USER_ID,
          accountId: current.id,
          categoryId: food.id,
          date: new Date("2026-01-01"),
          amount: -40,
          description: "Jan food",
        },
        {
          userId: TEST_USER_ID,
          accountId: current.id,
          categoryId: salary.id,
          date: new Date("2026-02-15"),
          amount: 40,
          description: "Feb pay",
        },
        {
          userId: TEST_USER_ID,
          accountId: current.id,
          categoryId: food.id,
          date: new Date("2026-03-31"),
          amount: -400,
          description: "Mar food",
        },
        {
          userId: TEST_USER_ID,
          accountId: savings.id,
          transferAccountId: current.id,
          date: new Date("2026-02-01"),
          amount: 200,
          description: "Feb sweep",
        },
      ],
    });
    return { current, savings, food };
  };

  test("a date range includes rows sitting exactly on both bounds", async () => {
    await seedMixed();
    const page = await getTransactionsPage(TEST_USER_ID, {
      from: "2026-01-01",
      to: "2026-03-31",
    });
    expect(page.total).toBe(4);

    const narrowed = await getTransactionsPage(TEST_USER_ID, {
      from: "2026-02-01",
      to: "2026-02-15",
    });
    expect(narrowed.items.map((t) => t.description).sort()).toEqual([
      "Feb pay",
      "Feb sweep",
    ]);
  });

  test("an account filter returns only that account's rows", async () => {
    const { savings } = await seedMixed();
    const page = await getTransactionsPage(TEST_USER_ID, {
      accountId: savings.id,
    });
    expect(page.items.map((t) => t.description)).toEqual(["Feb sweep"]);
  });

  test("a category filter returns only that category's rows", async () => {
    const { food } = await seedMixed();
    const page = await getTransactionsPage(TEST_USER_ID, {
      category: { kind: "category", categoryId: food.id },
    });
    expect(page.items.map((t) => t.description).sort()).toEqual([
      "Jan food",
      "Mar food",
    ]);
  });

  test("the transfers filter returns only rows with a counterparty", async () => {
    await seedMixed();
    const page = await getTransactionsPage(TEST_USER_ID, {
      category: { kind: "transfers" },
    });
    expect(page.items.map((t) => t.description)).toEqual(["Feb sweep"]);
  });

  test("an amount range matches magnitude, so it catches both signs", async () => {
    await seedMixed();
    // -40 and +40 are both "£40"; -400 and +200 are outside the range.
    const page = await getTransactionsPage(TEST_USER_ID, {
      amountMin: 30,
      amountMax: 50,
    });
    expect(page.items.map((t) => t.description).sort()).toEqual([
      "Feb pay",
      "Jan food",
    ]);
  });

  test("a lower bound alone keeps the large rows of either sign", async () => {
    await seedMixed();
    const page = await getTransactionsPage(TEST_USER_ID, { amountMin: 100 });
    expect(page.items.map((t) => t.description).sort()).toEqual([
      "Feb sweep",
      "Mar food",
    ]);
  });

  test("an upper bound alone keeps the small rows of either sign", async () => {
    await seedMixed();
    const page = await getTransactionsPage(TEST_USER_ID, { amountMax: 100 });
    expect(page.items.map((t) => t.description).sort()).toEqual([
      "Feb pay",
      "Jan food",
    ]);
  });

  test("the total counts filtered rows, not the whole ledger", async () => {
    const { current, food } = await seedMixed();
    const page = await getTransactionsPage(TEST_USER_ID, {
      accountId: current.id,
      category: { kind: "category", categoryId: food.id },
      from: "2026-03-01",
    });
    expect(page.total).toBe(1);
    expect(page.items.map((t) => t.description)).toEqual(["Mar food"]);
  });
});

// The Show strip's To approve pill: rows with nothing yet, or a category still
// in pencil. The same predicate as the drawer's To approve only, fenced on the
// user, so the pill's number is what pressing it lists.
// The Show strip: each pill counts what pressing it would show, with every
// other filter kept. If the count drifts from the ledger, a user taps "3" and
// sees two rows, or a pill reads 0 over rows that are there.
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

describe("countQuickFilters (integration)", () => {
  const OTHER_USER = "00000000-0000-0000-0000-0000000000bb";
  const counts = (params: Record<string, string> = {}) =>
    stripCounts(TEST_USER_ID, params, false);

  const seed = async () => {
    const account = (name: string, userId = TEST_USER_ID) =>
      prisma.account.create({
        data: {
          userId,
          name,
          ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
        },
      });
    const current = await account("Cur");
    const savings = await account("Sav");
    const food = await prisma.category.create({
      data: {
        userId: TEST_USER_ID,
        type: "EXPENSE",
        section: "VARIABLE",
        label: "Food",
      },
    });
    const row = (
      description: string,
      extra: object = {},
      accountId = current.id,
    ) => ({
      userId: TEST_USER_ID,
      accountId,
      date: new Date("2026-03-01"),
      amount: -1,
      description,
      ...extra,
    });
    await prisma.transaction.createMany({
      data: [
        row("Tesco unfiled"),
        row("Shell unfiled"),
        row("Tesco pencilled", {
          categoryId: food.id,
          isCategoryConfirmed: false,
        }),
        row("Tesco filed", { categoryId: food.id }),
        row("transfer", { transferAccountId: savings.id }),
        row("deleted unfiled", { deletedAt: new Date() }),
        row("Tesco unfiled", {}, savings.id),
      ],
    });
    await prisma.user.create({ data: { id: OTHER_USER } });
    const theirs = await account("Theirs", OTHER_USER);
    await prisma.transaction.create({
      data: {
        userId: OTHER_USER,
        accountId: theirs.id,
        date: new Date("2026-03-01"),
        amount: -1,
        description: "Tesco unfiled",
      },
    });
    return { current, savings };
  };

  test("with no filter on, each pill counts the user's whole ledger", async () => {
    await seed();
    expect(await counts()).toEqual({
      uncategorized: 3,
      toCheck: 4,
      possibleTransfers: null,
    });
    expect(await countUncategorized(TEST_USER_ID)).toBe(3);
  });

  test("Uncategorised lit, an account and a search: every pill keeps all three", async () => {
    const { current } = await seed();
    const params = { uncat: "1", acct: current.id, q: "tesco" };

    const result = await counts(params);

    // Lit: the rows on screen. To approve pressed beside it adds nothing the
    // uncategorised rows don't already have.
    expect(result).toEqual({
      uncategorized: 1,
      toCheck: 1,
      possibleTransfers: null,
    });
    const shown = await getTransactionsPage(TEST_USER_ID, {
      ...parseLedgerUrl(params),
    });
    expect(shown.total).toBe(result.uncategorized);
  });

  test("an unlit pill counts what pressing it would show under the other filters", async () => {
    const { current } = await seed();
    const params = { acct: current.id, q: "tesco" };

    const result = await counts(params);

    expect(result).toEqual({
      uncategorized: 1,
      toCheck: 2,
      possibleTransfers: null,
    });
    const pressed = await getTransactionsPage(TEST_USER_ID, {
      ...parseLedgerUrl({ ...params, check: "1" }),
    });
    expect(pressed.total).toBe(result.toCheck);
  });

  test("a pill with nothing to show counts 0, not null", async () => {
    await seed();
    expect(await counts({ q: "nothing matches this" })).toEqual({
      uncategorized: 0,
      toCheck: 0,
      possibleTransfers: null,
    });
  });
});

// PROTOTYPE — throwaway (prototype/expand-details). Seeds the e2e mock user
// with ~20 transactions in a scratch halcyon_test_* database: a mix of rows
// with kept statement columns, a note, both, or neither. Refuses any other DB.
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { buildAccountData } from "@/lib/accounts/creation";
import { sectionFor } from "@/lib/categories/sections";
import {
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
} from "@/lib/onboarding/defaults";

const MOCK_USER_ID = "00000000-0000-0000-0000-000000000001";
const url = process.env.DATABASE_URL ?? "";
if (!/localhost:\d+\/halcyon_test_/.test(url)) {
  throw new Error(`Refusing to seed: ${url || "(unset)"} is not a scratch DB`);
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});

type Row = {
  day: number;
  description: string;
  amount: number;
  category?: string;
  note?: string;
  extra?: Record<string, string>;
};

// December 2026 and late November, newest first as the ledger sorts them.
const ROWS: Row[] = [
  {
    day: 14,
    description: "TESCO STORES 3297",
    amount: -46.82,
    category: "Groceries",
    extra: { Type: "Card payment", "Bank category": "Groceries" },
  },
  {
    day: 13,
    description: "Pret A Manger",
    amount: -7.45,
    category: "Coffee & Snacks",
  },
  {
    day: 13,
    description: "Sam Okafor",
    amount: -60,
    note: "Half of the cabin deposit for March. Sam paid the other half.",
    extra: {
      Type: "Faster payment",
      Reference: "CABIN DEPOSIT",
      "Bank category": "Transfers",
    },
  },
  {
    day: 12,
    description: "TFL TRAVEL CH",
    amount: -12.8,
    category: "Public Transport",
    extra: { Type: "Contactless", "Bank category": "Transport" },
  },
  {
    day: 11,
    description: "Amazon Marketplace",
    amount: -23.99,
    note: "Birthday present for Mum, returnable until 10 Jan.",
  },
  {
    day: 10,
    description: "Spotify",
    amount: -11.99,
    category: "Subscriptions",
  },
  {
    day: 10,
    description: "Octopus Energy",
    amount: -94.0,
    category: "Utilities",
    extra: {
      Type: "Direct debit",
      Reference: "A-4F81C2D9",
      "Bank category": "Bills",
    },
  },
  {
    day: 9,
    description: "Boots 1104",
    amount: -18.5,
    category: "Health & Medical",
    note: "Prescription prepayment certificate.",
    extra: { Type: "Card payment", "Bank category": "Health" },
  },
  {
    day: 8,
    description: "Deliveroo",
    amount: -27.3,
    category: "Takeaways & Fast Food",
  },
  {
    day: 6,
    description: "Council Tax LBH",
    amount: -142.0,
    category: "Council Tax",
    extra: {
      Type: "Direct debit",
      Reference: "CTAX 50012339",
      "Bank category": "Bills",
    },
  },
  {
    day: 5,
    description: "Sainsbury's",
    amount: -31.17,
    category: "Groceries",
  },
  {
    day: 4,
    description: "Refund — John Lewis",
    amount: 45.0,
    note: "Returned the lamp. Refund took four working days.",
  },
  {
    day: 3,
    description: "ACME LTD SALARY",
    amount: 2650.0,
    category: "Salary",
    extra: {
      Type: "Bank credit",
      Reference: "ACME PAYROLL DEC",
      "Bank category": "Income",
    },
  },
  {
    day: 2,
    description: "Shell Petrol",
    amount: -58.4,
    category: "Fuel",
    extra: { Type: "Card payment" },
  },
  {
    day: 1,
    description: "Rent — Hartley Lettings",
    amount: -1150.0,
    category: "Rent / Mortgage",
    note: "December rent. Rent goes up to £1,195 from February.",
    extra: {
      Type: "Standing order",
      Reference: "FLAT 4 RENT",
      "Bank category": "Bills",
    },
  },
  {
    day: -1,
    description: "Netflix",
    amount: -10.99,
    category: "Subscriptions",
  },
  {
    day: -3,
    description: "Gym Group",
    amount: -24.99,
    category: "Fitness",
    extra: { Type: "Direct debit", Reference: "GG-778120" },
  },
  {
    day: -5,
    description: "Cash machine",
    amount: -40.0,
    note: "Cash for the window cleaner and the school fair.",
    extra: { Type: "Cash withdrawal", "Bank category": "Cash" },
  },
  {
    day: -7,
    description: "Uber",
    amount: -14.2,
  },
  {
    day: -9,
    description: "Waitrose",
    amount: -52.66,
    category: "Groceries",
    extra: { Type: "Card payment", "Bank category": "Groceries" },
  },
];

const dateFor = (day: number) =>
  day > 0
    ? new Date(Date.UTC(2026, 11, day))
    : new Date(Date.UTC(2026, 10, 30 + day));

async function main() {
  await prisma.user.deleteMany({ where: { id: MOCK_USER_ID } });
  await prisma.$transaction(async (tx) => {
    await tx.user.create({ data: { id: MOCK_USER_ID } });
    await tx.userSettings.create({
      data: { userId: MOCK_USER_ID, transactionsEnabled: true },
    });
    // The starter categories and accounts, as provisioning writes them (the
    // £0 budget sheet is left out: it is not what this prototype is about).
    await tx.category.createMany({
      data: DEFAULT_CATEGORIES.map((c, sortOrder) => ({
        userId: MOCK_USER_ID,
        label: c.label,
        type: c.type,
        sortOrder,
        section: sectionFor(c.type, c.section),
      })),
    });
    await tx.account.createMany({
      data: DEFAULT_ACCOUNTS.map((a) => ({
        userId: MOCK_USER_ID,
        name: a.name,
        ...buildAccountData({ type: a.type }),
      })),
    });
  });

  const account = await prisma.account.findFirstOrThrow({
    where: { userId: MOCK_USER_ID, canImportTransactions: true },
    orderBy: { createdAt: "asc" },
  });
  const categories = await prisma.category.findMany({
    where: { userId: MOCK_USER_ID },
  });
  const categoryId = (label?: string) =>
    label ? (categories.find((c) => c.label === label)?.id ?? null) : null;

  await prisma.transaction.createMany({
    data: ROWS.map((row) => ({
      userId: MOCK_USER_ID,
      accountId: account.id,
      categoryId: categoryId(row.category),
      isCategoryConfirmed: true,
      date: dateFor(row.day),
      amount: row.amount,
      description: row.description,
      note: row.note ?? null,
      extra: row.extra,
    })),
  });
  const missing = ROWS.filter((r) => r.category && !categoryId(r.category));
  console.log(
    `Seeded ${ROWS.length} transactions on ${account.name}.`,
    missing.length
      ? `Unknown categories left blank: ${missing.map((r) => r.category).join(", ")}`
      : "",
  );
}

main().finally(() => prisma.$disconnect());

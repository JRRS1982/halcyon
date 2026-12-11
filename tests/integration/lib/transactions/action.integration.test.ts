import { TEST_USER_ID } from "@test/support/helpers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";
import { transactionsAction } from "@/lib/transactions/action";

// The envelope every transactions server action runs in. The actions' own
// suites cover what each one writes; this covers what the envelope promises
// all of them: the feature gate, the ownership check, one database
// transaction when asked, and a refresh of the right pages only once the
// write has landed.

const OTHER_USER_ID = "00000000-0000-0000-0000-0000000000bb";
const MISSING_ID = "00000000-0000-4000-8000-000000000000";

const nameSchema = z.object({ name: z.string().min(1) });

const addAccount = (userId: string, name: string) =>
  prisma.account.create({
    data: { userId, name, ...buildAccountData({ type: "SAVINGS" }) },
  });

const accountNames = async () =>
  (
    await prisma.account.findMany({
      where: { userId: TEST_USER_ID },
      select: { name: true },
    })
  ).map((account) => account.name);

beforeEach(() => {
  jest.mocked(revalidatePath).mockClear();
});

describe("transactionsAction (integration)", () => {
  test("sends a user with transactions switched off to the dashboard, writing nothing", async () => {
    await prisma.userSettings.update({
      where: { userId: TEST_USER_ID },
      data: { transactionsEnabled: false },
    });

    await expect(
      transactionsAction(
        { name: "Pot" },
        {
          schema: nameSchema,
          affects: ["ledger"],
          run: async ({ userId, input }) => {
            await addAccount(userId, input.name);
          },
        },
      ),
    ).rejects.toThrow("redirect:/dashboard");

    expect(await accountNames()).toEqual([]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("refreshes every page its effects name once the write lands", async () => {
    await transactionsAction(
      { name: "Pot" },
      {
        schema: nameSchema,
        affects: ["ledger", "budgetActuals", "accountList"],
        run: async ({ userId, input }) => {
          await addAccount(userId, input.name);
        },
      },
    );

    expect(jest.mocked(revalidatePath).mock.calls.flat().sort()).toEqual([
      "/budget",
      "/dashboard",
      "/settings",
      "/transactions",
    ]);
  });

  test("refreshes nothing when the write fails", async () => {
    await expect(
      transactionsAction(
        { name: "Pot" },
        {
          schema: nameSchema,
          affects: ["ledger", "budgetActuals"],
          run: async () => {
            throw new Error("Transaction not found");
          },
        },
      ),
    ).rejects.toThrow("Transaction not found");

    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("reports someone else's account before a missing category, and runs nothing", async () => {
    await prisma.user.create({ data: { id: OTHER_USER_ID } });
    const theirs = await addAccount(OTHER_USER_ID, "Theirs");
    const run = jest.fn(async () => {});

    await expect(
      transactionsAction(
        { accountId: theirs.id, categoryId: MISSING_ID },
        {
          schema: z.object({ accountId: z.string(), categoryId: z.string() }),
          affects: ["ledger"],
          owns: ({ accountId, categoryId }) => ({
            account: accountId,
            category: categoryId,
          }),
          run,
        },
      ),
    ).rejects.toThrow("Account not found");

    expect(run).not.toHaveBeenCalled();
  });

  test("rolls back an atomic action's earlier writes when a later one fails", async () => {
    await expect(
      transactionsAction(
        { name: "Pot" },
        {
          schema: nameSchema,
          affects: ["ledger"],
          atomic: true,
          run: async ({ userId, input, tx }) => {
            await tx.account.create({
              data: {
                userId,
                name: input.name,
                ...buildAccountData({ type: "SAVINGS" }),
              },
            });
            throw new Error("Transaction not found");
          },
        },
      ),
    ).rejects.toThrow("Transaction not found");

    expect(await accountNames()).toEqual([]);
  });
});

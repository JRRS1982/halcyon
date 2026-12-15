import {
  canCreateCategory,
  type PickerGroup,
  type PickerInput,
  pickerGroups,
  suggestionReason,
} from "@/lib/transactions/picker";

const categories = [
  { id: "rent", label: "Rent", type: "EXPENSE" as const, section: "Fixed" },
  {
    id: "groc",
    label: "Groceries",
    type: "EXPENSE" as const,
    section: "Variable",
  },
  { id: "fuel", label: "Fuel", type: "EXPENSE" as const, section: "Variable" },
  {
    id: "eat",
    label: "Eating out",
    type: "EXPENSE" as const,
    section: "Discretionary",
  },
  { id: "sal", label: "Salary", type: "INCOME" as const, section: "Salary" },
  { id: "int", label: "Interest", type: "INCOME" as const, section: "Other" },
];

const accounts = [
  { id: "sav", name: "Savings", kind: "ASSET" as const },
  { id: "mort", name: "Mortgage", kind: "LIABILITY" as const },
];

const input = (over: Partial<PickerInput> = {}): PickerInput => ({
  categories,
  accounts,
  direction: "out",
  query: "",
  value: null,
  transferAccountId: null,
  isClearable: false,
  suggestion: null,
  recentIds: [],
  today: new Date("2026-12-02T12:00:00Z"),
  ...over,
});

const headings = (groups: PickerGroup[]) => groups.map((g) => g.heading);
const labels = (group: PickerGroup | undefined) =>
  (group?.options ?? []).map((o) => (o.kind === "clear" ? "clear" : o.label));
const group = (groups: PickerGroup[], heading: string) =>
  groups.find((g) => g.heading === heading);

describe("pickerGroups order", () => {
  test("a spending row lists suggested, recent, expenses by section, moves, then income", () => {
    const groups = pickerGroups(
      input({
        suggestion: { categoryId: "groc", lastFiled: "2026-10-28" },
        recentIds: ["eat", "fuel"],
      }),
    );
    expect(headings(groups)).toEqual([
      "Suggested",
      "Recent",
      "Expenses · Fixed",
      "Expenses · Variable",
      "Expenses · Discretionary",
      "Move to an account",
      "Debt payments",
      "Income",
    ]);
    expect(labels(group(groups, "Expenses · Variable"))).toEqual([
      "Fuel",
      "Groceries",
    ]);
  });

  test("a money-in row lists suggested, income, moves from an account, then expenses", () => {
    const groups = pickerGroups(
      input({
        direction: "in",
        suggestion: { categoryId: "sal", lastFiled: "2026-10-28" },
        recentIds: ["eat"],
      }),
    );
    expect(headings(groups)).toEqual([
      "Suggested",
      "Income",
      "Move from an account",
      "Debt payments",
      "Expenses · Fixed",
      "Expenses · Variable",
      "Expenses · Discretionary",
    ]);
  });

  test("the clear option leads when the row can be cleared", () => {
    const groups = pickerGroups(input({ value: "rent", isClearable: true }));
    expect(groups[0]).toEqual({
      heading: null,
      options: [{ kind: "clear", key: "clear" }],
    });
  });

  test("no account groups when there are no transfer targets", () => {
    const groups = pickerGroups(input({ accounts: [] }));
    expect(headings(groups)).not.toContain("Move to an account");
    expect(headings(groups)).not.toContain("Debt payments");
  });

  test("options carry no section or transfer meta when not searching", () => {
    const groups = pickerGroups(input());
    const metas = groups
      .flatMap((g) => g.options)
      .flatMap((o) => (o.kind === "clear" ? [] : [o.meta]));
    expect(metas.every((m) => m === undefined)).toBe(true);
  });
});

describe("Suggested", () => {
  test("names the category and when this merchant was last filed there", () => {
    const groups = pickerGroups(
      input({ suggestion: { categoryId: "groc", lastFiled: "2026-10-28" } }),
    );
    const [option] = group(groups, "Suggested")?.options ?? [];
    expect(option).toMatchObject({
      kind: "category",
      id: "groc",
      label: "Groceries",
      meta: "Filed here last time (28 Oct)",
    });
  });

  test("is absent with no suggestion, or one for a category that is gone", () => {
    expect(headings(pickerGroups(input()))).not.toContain("Suggested");
    expect(
      headings(
        pickerGroups(
          input({
            suggestion: { categoryId: "gone", lastFiled: "2026-10-28" },
          }),
        ),
      ),
    ).not.toContain("Suggested");
  });

  test("still lists a suggestion the row already has, ticked", () => {
    const groups = pickerGroups(
      input({
        value: "groc",
        suggestion: { categoryId: "groc", lastFiled: "2026-10-28" },
      }),
    );
    expect(group(groups, "Suggested")?.options[0]).toMatchObject({
      id: "groc",
      isCurrent: true,
    });
  });

  // An AI suggestion must say where it came from: the user approves it on
  // the AI's word, not on their own history.
  test("an AI suggestion says it is the AI's", () => {
    const groups = pickerGroups(
      input({
        value: "groc",
        suggestion: { categoryId: "groc", isSuggestedByAi: true },
      }),
    );
    expect(group(groups, "Suggested")?.options[0]).toMatchObject({
      id: "groc",
      meta: "Suggested by AI",
    });
  });

  test("reason gives the year only when the filing was in another year", () => {
    const today = new Date("2026-12-02T12:00:00Z");
    expect(suggestionReason("2026-10-28", today)).toBe(
      "Filed here last time (28 Oct)",
    );
    expect(suggestionReason("2025-10-28", today)).toBe(
      "Filed here last time (28 Oct 2025)",
    );
  });
});

describe("Recent", () => {
  test("keeps at most three live picks, without the suggested one", () => {
    const groups = pickerGroups(
      input({
        suggestion: { categoryId: "groc", lastFiled: "2026-10-28" },
        recentIds: ["groc", "gone", "eat", "fuel", "rent", "sal"],
      }),
    );
    expect(labels(group(groups, "Recent"))).toEqual([
      "Eating out",
      "Fuel",
      "Rent",
    ]);
  });

  test("is not offered on a money-in row", () => {
    const groups = pickerGroups(input({ direction: "in", recentIds: ["eat"] }));
    expect(headings(groups)).not.toContain("Recent");
  });
});

describe("searching", () => {
  test("lists plain matches in every group, with no suggested or recent", () => {
    const groups = pickerGroups(
      input({
        query: "  sa ",
        suggestion: { categoryId: "sal", lastFiled: "2026-10-28" },
        recentIds: ["sal"],
      }),
    );
    expect(headings(groups)).toEqual(["Move to an account", "Income"]);
    expect(labels(group(groups, "Income"))).toEqual(["Salary"]);
  });

  test("shows each option's section, and a transfer's direction", () => {
    const groups = pickerGroups(input({ query: "r" }));
    expect(group(groups, "Expenses")?.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Groceries", meta: "Variable" }),
        expect.objectContaining({ label: "Rent", meta: "Fixed" }),
      ]),
    );
    expect(group(groups, "Debt payments")?.options[0]).toMatchObject({
      label: "Mortgage",
      meta: "repay",
    });
  });

  test("nothing matching leaves no groups", () => {
    expect(pickerGroups(input({ query: "pets" }))).toEqual([]);
  });
});

describe("current value", () => {
  test("marks the row's category, and only it", () => {
    const current = pickerGroups(input({ value: "fuel" }))
      .flatMap((g) => g.options)
      .filter((o) => o.kind !== "clear" && o.isCurrent);
    expect(current).toHaveLength(1);
    expect(current[0]).toMatchObject({ id: "fuel" });
  });

  test("marks the row's transfer account", () => {
    const groups = pickerGroups(input({ transferAccountId: "sav" }));
    expect(group(groups, "Move to an account")?.options[0]).toMatchObject({
      id: "sav",
      isCurrent: true,
    });
  });
});

test("every option key is unique even when a category is listed twice", () => {
  const keys = pickerGroups(
    input({
      isClearable: true,
      suggestion: { categoryId: "groc", lastFiled: "2026-10-28" },
      recentIds: ["eat"],
    }),
  )
    .flatMap((g) => g.options)
    .map((o) => o.key);
  expect(new Set(keys).size).toBe(keys.length);
});

describe("canCreateCategory", () => {
  test("offers Create while no category has exactly the typed name", () => {
    const gas = [
      {
        id: "g",
        label: "Gas & electric",
        type: "EXPENSE" as const,
        section: "Fixed",
      },
    ];
    expect(canCreateCategory(gas, "Gas")).toBe(true);
    expect(canCreateCategory(gas, "  gas & ELECTRIC ")).toBe(false);
  });

  test("offers nothing for an empty search", () => {
    expect(canCreateCategory(categories, "   ")).toBe(false);
  });
});

// The harm: two options read the same, and spending lands in the wrong one.
describe("categories that share a name across sections", () => {
  const shared = [
    ...categories,
    {
      id: "ins-f",
      label: "Insurance",
      type: "EXPENSE" as const,
      section: "Fixed",
    },
    {
      id: "ins-v",
      label: "Insurance",
      type: "EXPENSE" as const,
      section: "Variable",
    },
  ];
  const metas = (options: PickerGroup["options"] = []) =>
    options.map((o) => (o.kind === "clear" ? null : o.meta));

  test("Recent and Suggested say which section, for those names only", () => {
    const groups = pickerGroups(
      input({
        categories: shared,
        suggestion: { categoryId: "ins-v", lastFiled: "2026-10-28" },
        recentIds: ["ins-f", "fuel"],
      }),
    );

    expect(metas(group(groups, "Recent")?.options)).toEqual([
      "Fixed",
      undefined,
    ]);
    expect(metas(group(groups, "Suggested")?.options)).toEqual([
      "Variable · Filed here last time (28 Oct)",
    ]);
  });
});

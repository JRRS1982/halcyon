import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { CategoryManager } from "@/app/(app)/settings/CategoryManager";
import { theme } from "@/lib/theme";

const createManagedCategory = jest.fn();
const updateCategory = jest.fn();
jest.mock("@/app/(app)/settings/categoryActions", () => ({
  createManagedCategory: (...a: unknown[]) => createManagedCategory(...a),
  updateCategory: (...a: unknown[]) => updateCategory(...a),
  deleteCategory: jest.fn(),
  mergeCategories: jest.fn(),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));

const insurance = (id: string, section: "FIXED" | "VARIABLE") => ({
  id,
  label: "Insurance",
  type: "EXPENSE" as const,
  section,
  sectionLabel: section === "FIXED" ? "Fixed" : "Variable",
  txnCount: 0,
});

const renderManager = () =>
  render(
    <ThemeProvider theme={theme}>
      <CategoryManager
        categories={[insurance("f", "FIXED"), insurance("v", "VARIABLE")]}
      />
    </ThemeProvider>,
  );

const pressOnSecond = (name: string) => {
  const [, second] = screen.getAllByRole("button", { name });
  if (!second) throw new Error(`No second ${name} button`);
  fireEvent.click(second);
};

const REFUSED = { ok: false, reason: "Insurance is already in Fixed" };

describe("CategoryManager", () => {
  // The harm: the user presses Add or Save, nothing changes, and no reason is
  // given.
  test("a refused add says why and keeps what was typed", async () => {
    createManagedCategory.mockResolvedValue(REFUSED);
    renderManager();
    const name = screen.getByPlaceholderText("New category…");
    fireEvent.change(name, { target: { value: "Insurance" } });

    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(REFUSED.reason);
    expect(name).toHaveValue("Insurance");
  });

  test("a refused edit says why, and Cancel clears it", async () => {
    updateCategory.mockResolvedValue(REFUSED);
    renderManager();
    pressOnSecond("Edit");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(REFUSED.reason);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("alert")).toBeNull();
  });

  // The harm: removing the wrong one of two categories called Insurance.
  test("the remove question says which of two same-named categories", () => {
    renderManager();

    pressOnSecond("Delete");

    expect(screen.getByText("Insurance · Variable")).toBeVisible();
  });
});

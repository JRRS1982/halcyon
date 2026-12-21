// The step an import ends on: it says the import worked, then asks for the
// account's balance in the month the statement ran to. If this is wrong, a
// user who imports a statement is not told it was saved, has a balance
// written they never confirmed, or loses what they typed when a save fails.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import {
  commitImport,
  type ImportResult,
  previewImport,
  saveBalanceAfterImport,
} from "@/app/(app)/transactions/actions";
import { ImportPanel } from "@/app/(app)/transactions/ImportPanel";
import { theme } from "@/lib/theme";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
}));
jest.mock("@/app/(app)/transactions/actions", () => ({
  commitImport: jest.fn(),
  previewImport: jest.fn(),
  saveBalanceAfterImport: jest.fn(),
}));

const commit = jest.mocked(commitImport);
const preview = jest.mocked(previewImport);
const save = jest.mocked(saveBalanceAfterImport);

const CSV = "Date,Description,Amount\n02/11/2026,GREGGS 1234,-3.20\n";

const imported: ImportResult = {
  imported: 1,
  skipped: 0,
  invalid: 0,
  autoCategorised: 0,
  uncategorised: 1,
  batchId: "batch-1",
  accountName: "Current",
  balancePrompt: {
    accountId: "acc",
    kind: "ASSET",
    year: 2026,
    month: 10,
    existing: null,
  },
};

const TITLE = "Update the November 2026 balance for Current";

const importStatement = async (result: ImportResult = imported) => {
  commit.mockResolvedValue(result);
  render(
    <ThemeProvider theme={theme}>
      <ImportPanel
        accounts={[{ id: "acc", name: "Current" }]}
        currency="GBP"
        numberFormat="COMMA_2"
      />
    </ThemeProvider>,
  );
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Import statement"), {
      // jsdom's File has no text(); the browser's does.
      target: {
        files: [
          Object.assign(new File([CSV], "statement.csv"), {
            text: async () => CSV,
          }),
        ],
      },
    });
  });
  await act(async () => {
    fireEvent.click(await screen.findByRole("button", { name: /^Import 1/ }));
  });
};

const field = () => screen.getByLabelText<HTMLInputElement>("Balance");

const typeAndSave = async (typed: string) => {
  fireEvent.change(field(), { target: { value: typed } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
  });
};

beforeEach(() => {
  jest.resetAllMocks();
  preview.mockResolvedValue({
    duplicates: [],
    validCount: 1,
    invalidCount: 0,
  });
  save.mockResolvedValue({ ok: true });
});

describe("ImportPanel balance step", () => {
  test("says the import worked and asks for that month's balance, with focus in the field", async () => {
    await importStatement();

    const step = await screen.findByRole("dialog", { name: TITLE });
    expect(step).toHaveAccessibleDescription("Imported 1 into Current.");
    expect(field()).toHaveFocus();
    expect(field()).toHaveValue("");
    expect(save).not.toHaveBeenCalled();
  });

  test("Save records the typed amount for that account and month, then confirms it", async () => {
    await importStatement();

    await typeAndSave("£1,250.00");

    expect(save).toHaveBeenCalledWith({
      accountId: "acc",
      year: 2026,
      month: 10,
      value: 1250,
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByText("November 2026 balance saved for Current."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Import statement")).toHaveFocus();
  });

  test("an unclear amount is refused, kept in the field, and nothing is saved", async () => {
    await importStatement();

    await typeAndSave("1,25");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "That is not a clear amount. Type it like 1,250.50.",
    );
    expect(field()).toHaveValue("1,25");
    expect(field()).toBeInvalid();
    expect(save).not.toHaveBeenCalled();
  });

  test("a refused save keeps the typed amount and shows the reason", async () => {
    save.mockResolvedValue({ ok: false, reason: "That account is archived." });
    await importStatement();

    await typeAndSave("1,250");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "That account is archived.",
    );
    expect(field()).toHaveValue("1,250");
    expect(screen.getByRole("dialog", { name: TITLE })).toBeInTheDocument();
  });

  test("a save that fails outright keeps the typed amount and says where else to do it", async () => {
    save.mockRejectedValue(new Error("network"));
    await importStatement();

    await typeAndSave("1,250");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The balance could not be saved. Try again, or update it on the Balance page.",
    );
    expect(field()).toHaveValue("1,250");
  });

  test.each([
    ["Not now", () => fireEvent.click(screen.getByText("Not now"))],
    ["Esc", () => fireEvent.keyDown(document, { key: "Escape" })],
  ])("%s closes the step and saves nothing", async (_name, dismiss) => {
    await importStatement();
    fireEvent.change(field(), { target: { value: "1,250" } });

    act(dismiss);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Import statement")).toHaveFocus();
  });

  test("a value the month already holds is in the field and said, and is only replaced by Save", async () => {
    await importStatement({
      ...imported,
      balancePrompt: {
        accountId: "acc",
        kind: "ASSET",
        year: 2026,
        month: 10,
        existing: { value: 900.5, isCarriedOver: true },
      },
    });

    expect(field()).toHaveValue("900.50");
    expect(field()).toHaveAccessibleDescription(
      expect.stringContaining(
        "£900.50 was copied from an earlier month and is not confirmed for November 2026.",
      ),
    );
    expect(save).not.toHaveBeenCalled();
  });

  test("a liability account is asked what is owed", async () => {
    await importStatement({
      ...imported,
      balancePrompt: {
        accountId: "acc",
        kind: "LIABILITY",
        year: 2026,
        month: 10,
        existing: null,
      },
    });

    expect(
      screen.getByRole("dialog", {
        name: "Update what you owe on Current for November 2026",
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Amount owed")).toHaveFocus();
  });

  test("an import that wrote no rows says so in the toast and asks nothing", async () => {
    await importStatement({
      ...imported,
      imported: 0,
      skipped: 1,
      uncategorised: 0,
      batchId: null,
      balancePrompt: null,
    });

    expect(
      screen.getByText("Imported 0 into Current, skipped 1."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

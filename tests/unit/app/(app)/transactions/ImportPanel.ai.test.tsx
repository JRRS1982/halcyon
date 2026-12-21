// After an import, AI suggestions start only when the ledger asks for them
// (the switch is on) and only over that import's rows. If this is wrong,
// merchants are sent for someone who never opted in, or a user who did sees
// nothing happen.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { commitImport, previewImport } from "@/app/(app)/transactions/actions";
import { ImportPanel } from "@/app/(app)/transactions/ImportPanel";
import { theme } from "@/lib/theme";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
}));
jest.mock("@/app/(app)/transactions/actions", () => ({
  commitImport: jest.fn(),
  previewImport: jest.fn(),
}));

const commit = commitImport as jest.MockedFunction<typeof commitImport>;
const preview = previewImport as jest.MockedFunction<typeof previewImport>;
const onImported = jest.fn<Promise<void>, [string]>();

const CSV = "Date,Description,Amount\n02/11/2026,GREGGS 1234,-3.20\n";

const importStatement = async (isAiOn: boolean) => {
  render(
    <ThemeProvider theme={theme}>
      <ImportPanel
        accounts={[{ id: "acc", name: "Current" }]}
        onImported={isAiOn ? onImported : undefined}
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

// An import that wrote a row ends on the balance step, which stays open until
// the user answers it.
const balancePrompt = {
  accountId: "acc",
  kind: "ASSET",
  year: 2026,
  month: 10,
  existing: null,
} as const;

beforeEach(() => {
  jest.resetAllMocks();
  preview.mockResolvedValue({ duplicates: [] } as never);
  commit.mockResolvedValue({
    imported: 1,
    skipped: 0,
    invalid: 0,
    autoCategorised: 0,
    uncategorised: 1,
    batchId: "batch-1",
    accountName: "Current",
    balancePrompt,
  });
  onImported.mockResolvedValue();
});

describe("ImportPanel AI suggestions", () => {
  test("with the switch off, the import finishes and nothing else starts", async () => {
    await importStatement(false);

    await screen.findByText(/Imported 1 into Current/);
  });

  test("with the switch on, starts suggestions once, for the new import", async () => {
    await importStatement(true);

    await screen.findByText(/Imported 1 into Current/);
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(onImported).toHaveBeenCalledWith("batch-1");
  });

  test("suggestions start at once, without waiting for the balance step to be answered", async () => {
    await importStatement(true);

    expect(
      await screen.findByRole("dialog", { name: /^Update the November 2026/ }),
    ).toBeInTheDocument();
    expect(onImported).toHaveBeenCalledWith("batch-1");
  });

  test("does not ask when the import left nothing uncategorised", async () => {
    commit.mockResolvedValue({
      imported: 1,
      skipped: 0,
      invalid: 0,
      autoCategorised: 1,
      uncategorised: 0,
      batchId: "batch-1",
      accountName: "Current",
      balancePrompt,
    });

    await importStatement(true);

    await screen.findByText(/Imported 1 into Current/);
    expect(onImported).not.toHaveBeenCalled();
  });
});

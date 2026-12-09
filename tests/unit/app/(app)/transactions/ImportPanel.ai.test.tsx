// After an import, AI suggestions run only for a user who switched them on,
// and only over that import's rows. If this is wrong, merchants are sent for
// someone who never opted in, or a user who did sees nothing happen.
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { commitImport, previewImport } from "@/app/(app)/transactions/actions";
import { suggestCategoriesWithAi } from "@/app/(app)/transactions/aiActions";
import { ImportPanel } from "@/app/(app)/transactions/ImportPanel";
import { theme } from "@/lib/theme";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
}));
jest.mock("@/app/(app)/transactions/actions", () => ({
  commitImport: jest.fn(),
  previewImport: jest.fn(),
}));
jest.mock("@/app/(app)/transactions/aiActions", () => ({
  suggestCategoriesWithAi: jest.fn(),
}));

const commit = commitImport as jest.MockedFunction<typeof commitImport>;
const preview = previewImport as jest.MockedFunction<typeof previewImport>;
const suggest = suggestCategoriesWithAi as jest.MockedFunction<
  typeof suggestCategoriesWithAi
>;

const CSV = "Date,Description,Amount\n02/11/2026,GREGGS 1234,-3.20\n";

const importStatement = async (isAiOn: boolean) => {
  render(
    <ThemeProvider theme={theme}>
      <ImportPanel
        accounts={[{ id: "acc", name: "Current" }]}
        isAiOn={isAiOn}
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
  });
  suggest.mockResolvedValue({
    status: "done",
    asked: [],
    suggested: 1,
    fromMemory: 0,
    noFit: 0,
    remaining: 0,
  });
});

describe("ImportPanel AI suggestions", () => {
  test("with the switch off, never asks the AI", async () => {
    await importStatement(false);

    await screen.findByText(/Imported 1 into Current/);
    expect(suggest).not.toHaveBeenCalled();
  });

  test("with the switch on, asks once about the new import and says what happened", async () => {
    await importStatement(true);

    await waitFor(() =>
      expect(screen.getByText("1 row suggested by AI.")).toBeInTheDocument(),
    );
    expect(suggest).toHaveBeenCalledTimes(1);
    expect(suggest).toHaveBeenCalledWith({ batchId: "batch-1" });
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
    });

    await importStatement(true);

    await screen.findByText(/Imported 1 into Current/);
    expect(suggest).not.toHaveBeenCalled();
  });

  test("says so when the AI call throws", async () => {
    suggest.mockRejectedValue(new Error("network"));

    await importStatement(true);

    await screen.findByText("Couldn't get AI suggestions just now.");
  });
});

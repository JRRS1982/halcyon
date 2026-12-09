// The ledger's Suggest categories button works through a backlog in rounds.
// If this is wrong, one click spends the user's whole daily allowance, or a
// limit reads as "no suggestions".
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { AiSuggestButton } from "@/app/(app)/transactions/AiSuggestButton";
import { suggestCategoriesWithAi } from "@/app/(app)/transactions/aiActions";
import { theme } from "@/lib/theme";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));
jest.mock("@/app/(app)/transactions/aiActions", () => ({
  suggestCategoriesWithAi: jest.fn(),
}));

const suggest = suggestCategoriesWithAi as jest.MockedFunction<
  typeof suggestCategoriesWithAi
>;

const click = async () => {
  render(
    <ThemeProvider theme={theme}>
      <AiSuggestButton />
    </ThemeProvider>,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Suggest categories" }));
  });
};

beforeEach(() => jest.resetAllMocks());

describe("AiSuggestButton", () => {
  test("asks for the whole backlog, at most five rounds a click", async () => {
    suggest.mockResolvedValue({
      status: "done",
      asked: [],
      suggested: 10,
      fromMemory: 0,
      noFit: 0,
      remaining: 400,
    });

    await click();

    expect(suggest).toHaveBeenCalledTimes(5);
    expect(suggest).toHaveBeenCalledWith({ skip: [] });
    expect(screen.getByRole("status")).toHaveTextContent(
      "50 rows suggested by AI.",
    );
  });

  test("says when the daily allowance is spent", async () => {
    suggest.mockResolvedValue({
      status: "limited",
      suggested: 0,
      fromMemory: 0,
    });

    await click();

    expect(screen.getByRole("status")).toHaveTextContent(
      "You've used today's AI suggestions. Try again tomorrow.",
    );
  });
});

// The ledger's Suggest categories button and the run it follows. If this is
// wrong, a click starts a second run on top of the first, the button never
// comes back, or a limit or failure reads as "no suggestions".
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { AiSuggestButton } from "@/app/(app)/transactions/AiSuggestButton";
import {
  readAiSuggestions,
  startAiSuggestions,
} from "@/app/(app)/transactions/aiActions";
import { useAiRun } from "@/app/(app)/transactions/useAiRun";
import { theme } from "@/lib/theme";

const refresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));
jest.mock("@/app/(app)/transactions/aiActions", () => ({
  startAiSuggestions: jest.fn(),
  readAiSuggestions: jest.fn(),
}));

const start = startAiSuggestions as jest.MockedFunction<
  typeof startAiSuggestions
>;
const read = readAiSuggestions as jest.MockedFunction<typeof readAiSuggestions>;

function Ledger({ runningId = null }: { runningId?: string | null }) {
  const run = useAiRun(runningId);
  return <AiSuggestButton run={run} hasUncategorised />;
}

const renderLedger = (runningId?: string) =>
  render(
    <ThemeProvider theme={theme}>
      <Ledger runningId={runningId} />
    </ThemeProvider>,
  );

const button = () => screen.getByRole("button");

const press = async () => {
  await act(async () => {
    fireEvent.click(button());
  });
};

const poll = async () => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1500);
  });
};

const running = {
  isFinished: false,
  suggested: 0,
  fromMemory: 0,
  noFit: 0,
  stopReason: null,
};

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

describe("AiSuggestButton", () => {
  test("starts a run over every uncategorised row and waits while it goes", async () => {
    start.mockResolvedValue({
      status: "started",
      runId: "run-1",
      fromMemory: 0,
    });
    read.mockResolvedValue(running);
    renderLedger();

    await press();

    expect(start).toHaveBeenCalledWith({ batchId: undefined });
    expect(button()).toHaveTextContent("Suggesting…");
    expect(button()).toHaveAttribute("aria-disabled", "true");
  });

  // Two runs at once would ask the AI the same merchants twice.
  test("a press while a run is going starts nothing", async () => {
    start.mockResolvedValue({
      status: "started",
      runId: "run-1",
      fromMemory: 0,
    });
    read.mockResolvedValue(running);
    renderLedger();

    await press();
    await press();

    expect(start).toHaveBeenCalledTimes(1);
  });

  test("refreshes the ledger as answers land, then says how it went", async () => {
    read
      .mockResolvedValueOnce({ ...running, suggested: 4 })
      .mockResolvedValueOnce({ ...running, suggested: 4, isFinished: true });
    renderLedger("run-1");

    await poll();
    expect(refresh).toHaveBeenCalledTimes(1);

    await poll();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Suggested categories for 4 rows.",
    );
    expect(button()).toHaveTextContent("Suggest categories");
  });

  test("says when today's allowance is spent, and starts nothing to follow", async () => {
    start.mockResolvedValue({
      status: "stopped",
      reason: "limited",
      fromMemory: 0,
    });
    renderLedger();

    await press();
    await poll();

    expect(screen.getByRole("status")).toHaveTextContent(
      "That's today's AI suggestions used.",
    );
    expect(read).not.toHaveBeenCalled();
  });

  test("says a run it can no longer read as a failure, not as nothing", async () => {
    read.mockRejectedValue(new Error("network"));
    renderLedger("run-1");

    await poll();

    expect(screen.getByRole("status")).toHaveTextContent(
      "We couldn't reach the AI just now.",
    );
    expect(button()).toHaveTextContent("Suggest categories");
  });
});

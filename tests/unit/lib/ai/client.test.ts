/**
 * @jest-environment node
 *
 * askClaude is the only door to Anthropic. If it is wrong, a user can see AI
 * suggestions built from a refused or half-written answer, or a failed call
 * reported as "no suggestions". The SDK is the network boundary, so it is the
 * one thing replaced here.
 */
import { z } from "zod";
import { log } from "@/lib/log";

const create = jest.fn();

jest.mock("server-only", () => ({}), { virtual: true });
jest.mock("@anthropic-ai/sdk", () => ({
  __esModule: true,
  ...jest.requireActual("@anthropic-ai/sdk"),
  default: jest.fn().mockImplementation(() => ({ messages: { create } })),
}));
jest.mock("@/lib/env", () => ({ aiEnv: { ANTHROPIC_API_KEY: "sk-ant-test" } }));
jest.mock("@/lib/log", () => ({ log: { error: jest.fn() } }));

import { APIError } from "@anthropic-ai/sdk";
import { askClaude } from "@/lib/ai/client";

const schema = z.object({ answer: z.string() });
const ask = () => askClaude({ system: "s", user: "u", schema, maxTokens: 100 });

const reply = (stop_reason: string, text?: string) => ({
  stop_reason,
  content: text === undefined ? [] : [{ type: "text", text }],
});

afterEach(() => jest.clearAllMocks());

describe("askClaude", () => {
  it("returns the parsed answer", async () => {
    create.mockResolvedValueOnce(reply("end_turn", '{"answer":"yes"}'));

    await expect(ask()).resolves.toEqual({
      ok: true,
      value: { answer: "yes" },
    });
  });

  it("asks Claude Haiku 5.5 with thinking off, at low effort, with the schema as the output format", async () => {
    create.mockResolvedValueOnce(reply("end_turn", '{"answer":"yes"}'));
    await ask();

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "claude-haiku-5-5",
        thinking: { type: "disabled" },
        output_config: expect.objectContaining({
          effort: "low",
          format: expect.objectContaining({ type: "json_schema" }),
        }),
      }),
    );
  });

  it("reports a refusal as refused, before reading any text", async () => {
    create.mockResolvedValueOnce(reply("refusal", '{"answ'));

    await expect(ask()).resolves.toEqual({ ok: false, reason: "refused" });
  });

  it("fails an answer cut short by max_tokens rather than using half of it", async () => {
    create.mockResolvedValueOnce(reply("max_tokens", '{"answer":"y'));

    await expect(ask()).resolves.toEqual({ ok: false, reason: "failed" });
    expect(log.error).toHaveBeenCalled();
  });

  it("fails an answer that does not match the schema", async () => {
    create.mockResolvedValueOnce(reply("end_turn", '{"other":1}'));

    await expect(ask()).resolves.toEqual({ ok: false, reason: "failed" });
    expect(log.error).toHaveBeenCalled();
  });

  it("fails, and logs, when the request throws", async () => {
    create.mockRejectedValueOnce(new Error("timeout"));

    await expect(ask()).resolves.toEqual({ ok: false, reason: "failed" });
    expect(log.error).toHaveBeenCalledWith(
      "AI request failed",
      expect.anything(),
    );
  });

  // An empty balance or a bad key is the owner's to fix, so it must be told
  // apart from a passing failure; otherwise no alert is ever sent.
  const apiError = (status: number, message: string) =>
    APIError.generate(
      status,
      { type: "error", error: { message } },
      message,
      new Headers(),
    );

  it.each([
    [
      "an empty credit balance (400)",
      400,
      "Your credit balance is too low to access the Anthropic API.",
    ],
    ["a billing error (402)", 402, "billing"],
    ["a bad key (401)", 401, "invalid x-api-key"],
    ["a key without permission (403)", 403, "forbidden"],
  ])("reports %s as unavailable", async (_name, status, message) => {
    create.mockRejectedValueOnce(apiError(status, message));

    await expect(ask()).resolves.toEqual({ ok: false, reason: "unavailable" });
  });

  it("reports an ordinary bad request as failed, not unavailable", async () => {
    create.mockRejectedValueOnce(apiError(400, "messages: field required"));

    await expect(ask()).resolves.toEqual({ ok: false, reason: "failed" });
  });
});

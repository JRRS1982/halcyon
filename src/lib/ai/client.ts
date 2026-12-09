import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { aiEnv } from "@/lib/env";
import { log } from "@/lib/log";

// The one place the app talks to Anthropic (ADR-005). Deep module: callers ask
// one question with a schema and get a typed answer or a reason it failed; the
// SDK, the model, the timeout and the refusal handling all live here.

export const AI_MODEL = "claude-haiku-5-5";

// Short, because a person is waiting on the result, and retried once by the
// SDK, so the worst case is about forty seconds before the user is told.
const TIMEOUT_MS = 20_000;
const MAX_RETRIES = 1;

export type AskResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "refused" | "failed" };

/** Whether a key is set. With none, the feature does not exist for users. */
export function isAiConfigured(): boolean {
  return Boolean(aiEnv.ANTHROPIC_API_KEY);
}

let client: Anthropic | null = null;

// The SDK reads ANTHROPIC_BASE_URL itself, which is how the e2e suite points
// it at the mock server instead of the real API.
const getClient = (apiKey: string): Anthropic => {
  client ??= new Anthropic({
    apiKey,
    timeout: TIMEOUT_MS,
    maxRetries: MAX_RETRIES,
  });
  return client;
};

/**
 * One structured-output request. The stop reason is checked before the text
 * is read, so a refusal is reported as one rather than as unparseable output.
 * Output that is truncated or fails the schema is a failure, never a partial
 * answer: callers must not act on half a reply.
 */
export async function askClaude<T>(input: {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  maxTokens: number;
}): Promise<AskResult<T>> {
  const apiKey = aiEnv.ANTHROPIC_API_KEY;
  if (!apiKey) return { ok: false, reason: "failed" };

  try {
    const response = await getClient(apiKey).messages.create({
      model: AI_MODEL,
      max_tokens: input.maxTokens,
      system: input.system,
      messages: [{ role: "user", content: input.user }],
      output_config: { format: zodOutputFormat(input.schema), effort: "low" },
    });

    if (response.stop_reason === "refusal")
      return { ok: false, reason: "refused" };
    if (response.stop_reason !== "end_turn") {
      log.error("AI answer cut short", { stopReason: response.stop_reason });
      return { ok: false, reason: "failed" };
    }

    const text = response.content.find((block) => block.type === "text");
    const parsed = input.schema.safeParse(JSON.parse(text?.text ?? ""));
    if (!parsed.success) {
      log.error("AI answer did not match the schema", { err: parsed.error });
      return { ok: false, reason: "failed" };
    }
    return { ok: true, value: parsed.data };
  } catch (err) {
    log.error("AI request failed", { err });
    return { ok: false, reason: "failed" };
  }
}

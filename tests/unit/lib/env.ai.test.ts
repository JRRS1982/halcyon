/**
 * @jest-environment node
 *
 * The Anthropic key is optional everywhere, production included: until the
 * owner adds it, AI category suggestions simply do not exist for users
 * (ADR-005). A blank value has to read as absent for the same Docker Compose
 * reason as the mail vars.
 */
const AI_BASE = {
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abc",
  SUPABASE_SECRET_KEY: "sb_secret_abc",
  DATABASE_URL: "postgresql://postgres:postgres@db:5432/halcyon",
};

const aiOriginalEnv = { ...process.env };

const loadAiEnv = (overrides: Record<string, string> = {}) => {
  jest.resetModules();
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.VERCEL_ENV;
  for (const [key, value] of Object.entries({ ...AI_BASE, ...overrides })) {
    process.env[key] = value;
  }
  return import("@/lib/env");
};

afterEach(() => {
  process.env = { ...aiOriginalEnv };
});

describe("optional Anthropic env", () => {
  test("absent is fine", async () => {
    const { aiEnv } = await loadAiEnv();

    expect(aiEnv.ANTHROPIC_API_KEY).toBeUndefined();
  });

  test("a blank key reads as absent, not invalid", async () => {
    const { aiEnv } = await loadAiEnv({ ANTHROPIC_API_KEY: "" });

    expect(aiEnv.ANTHROPIC_API_KEY).toBeUndefined();
  });

  test("still optional on a production Vercel deploy", async () => {
    const { aiEnv } = await loadAiEnv({
      VERCEL_ENV: "production",
      SITE_URL: "https://balanced.money",
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "token",
    });

    expect(aiEnv.ANTHROPIC_API_KEY).toBeUndefined();
  });

  test("a real key comes through", async () => {
    const { aiEnv } = await loadAiEnv({ ANTHROPIC_API_KEY: "sk-ant-x" });

    expect(aiEnv.ANTHROPIC_API_KEY).toBe("sk-ant-x");
  });
});

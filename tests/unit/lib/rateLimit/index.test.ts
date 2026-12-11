import { log } from "@/lib/log";
import { checkRateLimit } from "@/lib/rateLimit";
import { incrementWindow as store } from "@/lib/rateLimit/redis";

// Factory mock (not automock): the real redis.ts imports env.ts, which parses
// server env on load and throws in the test environment. A factory replaces the
// module without ever loading it.
jest.mock("@/lib/rateLimit/redis", () => ({ incrementWindow: jest.fn() }));
jest.mock("@/lib/log", () => ({ log: { warn: jest.fn(), error: jest.fn() } }));

const incrementWindow = store as jest.MockedFunction<typeof store>;

const keyOf = (call: number): string =>
  (incrementWindow.mock.calls[call] as [string, number])[0];

const windowOf = (call: number): number =>
  (incrementWindow.mock.calls[call] as [string, number])[1];

describe("checkRateLimit", () => {
  afterEach(() => jest.resetAllMocks());

  it("allows requests up to the limit", async () => {
    incrementWindow.mockResolvedValueOnce(10);
    await expect(checkRateLimit("sign-in", "1.2.3.4")).resolves.toBe("allowed");
  });

  it("limits once the count exceeds the limit", async () => {
    incrementWindow.mockResolvedValueOnce(11);
    await expect(checkRateLimit("sign-in", "1.2.3.4")).resolves.toBe("limited");
  });

  it("keys per action and per subject (hashed, never the raw value)", async () => {
    incrementWindow.mockResolvedValue(1);
    await checkRateLimit("sign-up", "9.9.9.9");
    expect(keyOf(0)).toMatch(/^rl:sign-up:[0-9a-f]{64}$/);
    expect(keyOf(0)).not.toContain("9.9.9.9");
  });

  it("buckets an email regardless of case and whitespace", async () => {
    incrementWindow.mockResolvedValue(1);
    await checkRateLimit("sign-in-account", "Someone@Example.com");
    await checkRateLimit("sign-in-account", "  someone@example.com ");
    expect(keyOf(0)).toBe(keyOf(1));
    expect(keyOf(0)).not.toContain("example");
  });

  it("gives the per-address windows an hour, the per-IP windows a minute", async () => {
    incrementWindow.mockResolvedValue(1);
    await checkRateLimit("sign-in", "1.2.3.4");
    await checkRateLimit("sign-in-account", "a@b.com");
    await checkRateLimit("sign-up-address", "a@b.com");
    expect(windowOf(0)).toBe(60);
    expect(windowOf(1)).toBe(3600);
    expect(windowOf(2)).toBe(3600);
  });

  it("allows only three confirmation emails per address per hour", async () => {
    incrementWindow.mockResolvedValueOnce(3).mockResolvedValueOnce(4);
    await expect(checkRateLimit("sign-up-address", "a@b.com")).resolves.toBe(
      "allowed",
    );
    await expect(checkRateLimit("sign-up-address", "a@b.com")).resolves.toBe(
      "limited",
    );
  });

  it("no-ops (allows) when no store is configured", async () => {
    incrementWindow.mockResolvedValueOnce(null);
    await expect(checkRateLimit("sign-up", "1.2.3.4")).resolves.toBe("allowed");
    expect(log.error).not.toHaveBeenCalled();
  });

  it("fails open for sign-in when the store throws, and logs an error", async () => {
    incrementWindow.mockRejectedValueOnce(new Error("redis down"));
    await expect(checkRateLimit("sign-in", "1.2.3.4")).resolves.toBe("allowed");
    expect(log.error).toHaveBeenCalledWith(
      "Rate limiter store unavailable",
      expect.objectContaining({ action: "sign-in", outcome: "allow" }),
    );
  });

  it("fails closed for sign-up when the store throws, and logs an error", async () => {
    incrementWindow.mockRejectedValue(new Error("redis down"));
    await expect(checkRateLimit("sign-up", "1.2.3.4")).resolves.toBe(
      "unavailable",
    );
    await expect(checkRateLimit("sign-up-address", "a@b.com")).resolves.toBe(
      "unavailable",
    );
    expect(log.error).toHaveBeenCalledTimes(2);
  });

  it("allows when there is no subject to key on", async () => {
    await expect(checkRateLimit("sign-in", null)).resolves.toBe("allowed");
    expect(incrementWindow).not.toHaveBeenCalled();
  });

  // Enough for "Send another code" when the first lands in spam; each one is
  // still an email, so the window is an hour.
  it("allows five re-auth codes per address per hour", async () => {
    incrementWindow.mockResolvedValueOnce(5).mockResolvedValueOnce(6);
    await expect(checkRateLimit("reauth-code", "a@b.com")).resolves.toBe(
      "allowed",
    );
    await expect(checkRateLimit("reauth-code", "a@b.com")).resolves.toBe(
      "limited",
    );
    expect(windowOf(0)).toBe(3600);
  });

  // Fails open, unlike sign-up: someone part-way through deleting their
  // account must not be stranded by a cache outage.
  it("fails open for re-auth codes when the store throws", async () => {
    incrementWindow.mockRejectedValueOnce(new Error("redis down"));
    await expect(checkRateLimit("reauth-code", "a@b.com")).resolves.toBe(
      "allowed",
    );
  });

  // Verifying a code is the opposite posture to sending one. A 6-digit code is
  // 10^6 and GoTrue does not count failed email-OTP verifies itself, so this
  // bucket is the whole guess budget — losing it must stop verification.
  it("fails closed for code verification when the store throws", async () => {
    incrementWindow.mockRejectedValueOnce(new Error("redis down"));
    await expect(checkRateLimit("verify-code", "a@b.com")).resolves.toBe(
      "unavailable",
    );
  });

  // AI category suggestions (ADR-005). Both buckets fail closed: each call is
  // money spent with Anthropic, and the global bucket is the app's spend cap.
  it("allows 1,500 AI-suggested merchants per user per day", async () => {
    incrementWindow.mockResolvedValueOnce(1500).mockResolvedValueOnce(1501);
    await expect(checkRateLimit("ai-suggest", "user-1", 3)).resolves.toBe(
      "allowed",
    );
    await expect(checkRateLimit("ai-suggest", "user-1")).resolves.toBe(
      "limited",
    );
    expect(windowOf(0)).toBe(24 * 3600);
  });

  // A run is charged its merchant count, so one call can spend many units.
  it("charges a bucket the cost it is given", async () => {
    incrementWindow.mockResolvedValueOnce(40);
    await checkRateLimit("ai-suggest", "user-1", 40);
    expect(incrementWindow.mock.calls[0]?.[2]).toBe(40);
  });

  // 150,000 merchants at ~100 a call (~$0.004 a call on Haiku 5.5) is ~$6 a
  // month at the very most; batches are usually far smaller.
  it("caps AI-suggested merchants app-wide at 150,000 per 30 days", async () => {
    incrementWindow
      .mockResolvedValueOnce(150_000)
      .mockResolvedValueOnce(150_001);
    await expect(checkRateLimit("ai-suggest-global", "all")).resolves.toBe(
      "allowed",
    );
    await expect(checkRateLimit("ai-suggest-global", "all")).resolves.toBe(
      "limited",
    );
    expect(windowOf(0)).toBe(30 * 24 * 3600);
  });

  describe("with no store configured", () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    afterEach(() => {
      env.NODE_ENV = originalNodeEnv;
    });

    // A deploy given an Anthropic key but no Upstash (a preview, say) would
    // otherwise have no per-user limit and no spend cap at all.
    it("refuses both AI buckets in production", async () => {
      env.NODE_ENV = "production";
      incrementWindow.mockResolvedValue(null);
      await expect(checkRateLimit("ai-suggest", "user-1")).resolves.toBe(
        "unavailable",
      );
      await expect(checkRateLimit("ai-suggest-global", "all")).resolves.toBe(
        "unavailable",
      );
    });

    it("still allows every other action in production", async () => {
      env.NODE_ENV = "production";
      incrementWindow.mockResolvedValue(null);
      await expect(checkRateLimit("sign-up", "1.2.3.4")).resolves.toBe(
        "allowed",
      );
    });

    it("allows the AI buckets outside production, where the e2e suite runs", async () => {
      env.NODE_ENV = "development";
      incrementWindow.mockResolvedValue(null);
      await expect(checkRateLimit("ai-suggest", "user-1")).resolves.toBe(
        "allowed",
      );
    });
  });

  it("fails closed for both AI buckets when the store throws", async () => {
    incrementWindow.mockRejectedValue(new Error("redis down"));
    await expect(checkRateLimit("ai-suggest", "user-1")).resolves.toBe(
      "unavailable",
    );
    await expect(checkRateLimit("ai-suggest-global", "all")).resolves.toBe(
      "unavailable",
    );
  });
});

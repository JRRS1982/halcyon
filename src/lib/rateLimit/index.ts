import { createHash } from "node:crypto";
import { log } from "@/lib/log";
import { incrementWindow } from "@/lib/rateLimit/redis";

// App-side rate limiter for the unauthenticated auth endpoints and sensitive
// authenticated actions.
//
// Supabase throttles auth by IP, but every call reaches it from Vercel's egress
// IPs (see src/lib/supabase/server.ts), so this layer keys on the real client
// IP to bound brute-force (sign-in) and confirmation-email spam (sign-up), and
// on the submitted email so that a pool of IPs cannot multiply the per-IP
// allowance against one account or one inbox.
//
// Deep module: callers only ask "may this request proceed?" — the store, the
// hashing, the windows and the outage behaviour all live behind one function.

export type RateLimitedAction =
  | "sign-in" // per client IP
  | "sign-in-account" // per submitted email: distributed guessing at one account
  | "sign-up" // per client IP
  | "sign-up-address" // per submitted email: confirmation-mail bombing of one inbox
  | "password-reset" // per client IP: each request sends a reset email
  | "password-reset-address" // per submitted email: reset-mail bombing of one inbox
  | "reset-password" // per client IP: unauthenticated, makes an outbound verify call
  | "verify-password" // per client IP: re-auth before destructive actions
  | "verify-password-account" // per account email: cross-IP guessing at one account
  | "reauth-code" // per account email: each send spends from the mail budget
  | "verify-code" // per account email: a 6-digit code has no entropy to spare
  | "unsubscribe" // per client IP: unauthenticated RFC 8058 endpoint
  | "data-export" // per userId: heavy 10-table fan-out
  | "oauth-initiate" // per client IP: OAuth flow initiation
  | "auth-callback" // per client IP: unauthenticated, makes an outbound token call
  | "csp-report" // per client IP: unauthenticated, each report writes to Redis
  | "ai-suggest" // per userId, charged per merchant sent to Anthropic
  | "ai-suggest-global" // one subject for the whole app: the AI spend cap
  | "ai-owner-alert" // one subject: at most one "AI is down" email a day
  | "health";

export type RateLimitVerdict = "allowed" | "limited" | "unavailable";

type Policy = {
  windowSeconds: number;
  maxAttempts: number;
  // What to do when the store is configured but unreachable. Sign-in fails open
  // so a cache outage is never a sign-in outage — Supabase's own throttle still
  // stands behind it. Sign-up fails closed: every call sends an email, so an
  // unbounded window there costs sender reputation and the project's mail
  // quota, and a brief pause on new sign-ups is the cheaper failure.
  whenStoreFails: "allow" | "block";
  // Refuse in production when no store is configured at all, rather than
  // switching the limit off. Only for limits that cap money spent: with no
  // store there would be no cap.
  isRefusedWithoutStoreInProduction?: boolean;
};

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const POLICIES: Record<RateLimitedAction, Policy> = {
  "sign-in": {
    windowSeconds: MINUTE,
    maxAttempts: 10,
    whenStoreFails: "allow",
  },
  "sign-in-account": {
    windowSeconds: HOUR,
    maxAttempts: 20,
    whenStoreFails: "allow",
  },
  "sign-up": {
    windowSeconds: MINUTE,
    maxAttempts: 10,
    whenStoreFails: "block",
  },
  "sign-up-address": {
    windowSeconds: HOUR,
    maxAttempts: 3,
    whenStoreFails: "block",
  },
  // Asking for a reset link. The same shape as sign-up and for the same reason:
  // every call sends an email whether or not the address has an account, so
  // both buckets fail closed rather than open the mail tap during an outage.
  "password-reset": {
    windowSeconds: MINUTE,
    maxAttempts: 10,
    whenStoreFails: "block",
  },
  "password-reset-address": {
    windowSeconds: HOUR,
    maxAttempts: 3,
    whenStoreFails: "block",
  },
  // Submitting a new password with a reset link. The token is a long random
  // hash, so this is not a guessing budget — it bounds the outbound verify
  // calls an unauthenticated loop could spend, as auth-callback does, and
  // fails open for the same reason: someone locked out of their account has
  // no other way back in.
  "reset-password": {
    windowSeconds: MINUTE,
    maxAttempts: 10,
    whenStoreFails: "allow",
  },
  // Tighter than sign-in: gating irreversible operations, so a brief Redis
  // outage is still acceptable (fail open), but the window is shorter.
  "verify-password": {
    windowSeconds: MINUTE,
    maxAttempts: 5,
    whenStoreFails: "allow",
  },
  "verify-password-account": {
    windowSeconds: HOUR,
    maxAttempts: 10,
    whenStoreFails: "allow",
  },
  // Proving who you are before a destructive action, for an account with no
  // password. Each send is an email, so the window is hourly and keyed on the
  // address. Fails open: someone part-way through deleting their account must
  // not be stranded by a cache outage.
  "reauth-code": {
    windowSeconds: HOUR,
    // Five: room for "Send another code" when the first lands in spam, and
    // still well inside what the project's custom SMTP (Resend) will carry.
    // It was two while Supabase's built-in sender capped the whole project at
    // 2/hour; that cap went away with custom SMTP in Oct 2026.
    maxAttempts: 5,
    whenStoreFails: "allow",
  },
  // Verifying a code, as opposed to sending one. Separate from the password
  // buckets and fail-CLOSED, because the two secrets are not comparable: a
  // password has real entropy behind it and survives an unbounded guessing
  // window, whereas a 6-digit code valid for an hour is 10^6 and GoTrue does
  // not count failed email-OTP verifies itself. This bucket is the entire
  // guess budget, so losing it must stop verification, not open it.
  "verify-code": {
    windowSeconds: HOUR,
    maxAttempts: 10,
    whenStoreFails: "block",
  },
  // Unauthenticated — fail open so a Redis outage never blocks RFC 8058
  // one-click unsubscribes from mail clients, which must not be broken.
  unsubscribe: {
    windowSeconds: MINUTE,
    maxAttempts: 20,
    whenStoreFails: "allow",
  },
  // Authenticated export: heavy 10-table fan-out; keyed on userId via subject.
  //
  // Fails closed, like sign-up and for the same kind of reason. This bucket is
  // the only brake on the heaviest query in the app — every transaction the
  // user owns, read and serialised into one in-memory string — so with the
  // store unreachable "allow" removes the single thing standing between a
  // loop and an OOM-killed function. Pausing exports during a cache outage is
  // a worse minute for one user; allowing them is a worse hour for everyone.
  "data-export": {
    windowSeconds: MINUTE,
    maxAttempts: 2,
    whenStoreFails: "block",
  },
  // OAuth initiation: Supabase's own throttle sees Vercel egress IPs, not the
  // real client, so we add an app-side per-IP gate here.
  "oauth-initiate": {
    windowSeconds: MINUTE,
    maxAttempts: 10,
    whenStoreFails: "allow",
  },
  // Browsers send these on their own, so a busy page can send a burst; the
  // limit is generous for a real visitor and still bounds a flood. Fails open:
  // a lost report during an outage costs one count in a trial.
  "csp-report": {
    windowSeconds: MINUTE,
    maxAttempts: 60,
    whenStoreFails: "allow",
  },
  // The OAuth/confirmation landing route: unauthenticated, and every request
  // carrying a `code` spends one call on Supabase's token endpoint. Because
  // clientIp is forwarded as X-Forwarded-For, a rotating source walks past
  // Supabase's own per-IP throttle and burns the project-wide auth budget
  // instead — which locks real users out of sign-in while it runs.
  //
  // Fails open, and unlike sign-in there is no second line behind it: the note
  // above says a rotating source walks past Supabase's own per-IP throttle,
  // which is the whole reason this bucket exists. So during a store outage
  // this hole is genuinely open.
  //
  // Kept open anyway, as a judgement about which cost is certain. An OAuth-only
  // account has no other way in, and email confirmation is how every new
  // account starts, so failing closed turns every cache blip into a sign-up
  // and sign-in outage for the people who cannot route around it. The attack
  // needs the outage and an attacker already looping. If that trade stops
  // looking right, this is the line to change.
  "auth-callback": {
    windowSeconds: MINUTE,
    maxAttempts: 20,
    whenStoreFails: "allow",
  },
  // AI category suggestions (ADR-005), charged one per merchant sent, since
  // spend follows merchants, not calls. 1,500 a day covers a first import of
  // years of statements. Fails closed: an outage must not open the tap on
  // spend.
  "ai-suggest": {
    windowSeconds: DAY,
    maxAttempts: 1500,
    whenStoreFails: "block",
    isRefusedWithoutStoreInProduction: true,
  },
  // The app-wide spend cap, keyed on one fixed subject and charged per
  // merchant. A merchant costs about $0.00003 on Haiku 5.5 ($0.10/$0.50 per
  // million tokens): ~12 tokens of it in, ~3 out, plus its share of the
  // category list each batch repeats (~1,500 tokens over up to 100 merchants).
  // 150,000 merchants is therefore about $5 a month. Fails closed for the same
  // reason as the per-user bucket.
  "ai-suggest-global": {
    windowSeconds: 30 * DAY,
    maxAttempts: 150_000,
    whenStoreFails: "block",
    isRefusedWithoutStoreInProduction: true,
  },
  // The owner's "AI suggestions have stopped" email: once a day at most, so a
  // dead key or an empty balance is reported without flooding the inbox.
  // Fails closed: a lost alert beats an email per failed import.
  "ai-owner-alert": {
    windowSeconds: DAY,
    maxAttempts: 1,
    whenStoreFails: "block",
  },
  health: { windowSeconds: MINUTE, maxAttempts: 10, whenStoreFails: "allow" },
};

// The subject (an IP or an email) is personal data, so it is never stored: the
// key holds only its SHA-256 digest, which is enough to count requests from the
// same client. Case-folded first so that A@x.com and a@x.com share a bucket.
const hashSubject = (subject: string): string =>
  createHash("sha256").update(subject.trim().toLowerCase()).digest("hex");

// "allowed" when the request may proceed; "limited" when this subject has used
// its window; "unavailable" when the store failed and the action's policy says
// to block rather than allow.
//
// No store configured at all (local, CI, preview — see src/lib/env.ts) means
// the limiter is switched off by deployment choice and every request is
// allowed — except, in production, a limit that caps spend. A store that is configured but throws is an outage, logged at error
// level so it is noticed rather than silently degrading, and the policy
// decides. A request with no subject cannot be keyed, so it is allowed.
export const checkRateLimit = async (
  action: RateLimitedAction,
  subject: string | null,
  cost = 1,
): Promise<RateLimitVerdict> => {
  if (!subject) return "allowed";
  const policy = POLICIES[action];

  try {
    const count = await incrementWindow(
      `rl:${action}:${hashSubject(subject)}`,
      policy.windowSeconds,
      cost,
    );
    if (count === null) {
      const isRefused =
        policy.isRefusedWithoutStoreInProduction &&
        process.env.NODE_ENV === "production";
      return isRefused ? "unavailable" : "allowed";
    }
    return count <= policy.maxAttempts ? "allowed" : "limited";
  } catch (err) {
    log.error("Rate limiter store unavailable", {
      action,
      outcome: policy.whenStoreFails,
      err,
    });
    return policy.whenStoreFails === "allow" ? "allowed" : "unavailable";
  }
};

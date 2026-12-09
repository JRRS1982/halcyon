# Rate Limiting

**What:** Per-action sliding-window limits via Upstash Ratelimit; most fail open on Redis unavailability, the email-sending and guess-budget ones fail closed.  
**Key points:**
- Two buckets per sensitive action: per-IP (brute-force) + per-account/email (credential stuffing)
- `checkRateLimit(action, key)` in `src/lib/rateLimit/index.ts` — returns `"allowed"` or throws/returns 429
- `whenStoreFails: "block"` on sign-up, the reset-link request, `verify-code`, `data-export` and both AI buckets; everything else fails open so a Redis outage does not block real users
- IPs stored as SHA-256 hashes in Upstash — not plaintext; compliant with GDPR's data minimisation principle

Application-level rate limiting via Upstash Ratelimit. Implemented in `src/lib/rateLimit/index.ts`.

## Policy registry

| Action | Key | Window | Max attempts | On Redis failure |
|--------|-----|--------|-------------|-----------------|
| `sign-in` | Client IP | 1 min | 10 | allow |
| `sign-in-account` | Submitted email | 1 hour | 20 | allow |
| `sign-up` | Client IP | 1 min | 10 | **block** |
| `sign-up-address` | Submitted email | 1 hour | 3 | **block** |
| `password-reset` | Client IP | 1 min | 10 | **block** |
| `password-reset-address` | Submitted email | 1 hour | 3 | **block** |
| `reset-password` | Client IP | 1 min | 10 | allow |
| `verify-password` | Client IP | 1 min | 5 | allow |
| `verify-password-account` | Account email | 1 hour | 10 | allow |
| `reauth-code` | Account email | 1 hour | 5 | allow |
| `verify-code` | Account email | 1 hour | 10 | **block** |
| `unsubscribe` | Client IP | 1 min | 20 | allow |
| `data-export` | userId | 1 min | 2 | **block** |
| `oauth-initiate` | Client IP | 1 min | 10 | allow |
| `csp-report` | Client IP | 1 min | 60 | allow |
| `health` | Client IP | 1 min | 10 | allow |
| `ai-suggest` | userId | 1 day | 20 | **block** |
| `ai-suggest-global` | Fixed subject `"all"` | 30 days | 1,200 | **block** |

Sign-up and the reset-link request fail **closed** (block on Redis outage) because each call sends an email — an unbounded window burns sender reputation and the project's mail quota. `verify-code` and `data-export` also fail closed; see the comments on their policies. The two AI buckets fail closed because each call is a paid Anthropic request: `ai-suggest-global` is the app's spend cap (at most about $4.80 a month: 1,200 calls at a ceiling of about $0.004 each), so an outage must not lift it. For the same reason, both AI buckets refuse in production when no store is configured at all (`isRefusedWithoutStoreInProduction`), instead of being switched off like every other bucket. See [ADR-005](../adrs/adr-005-ai-category-suggestions.md).

## Fail-open

`whenStoreFails: "allow"` means a Redis outage degrades to no rate limiting, not to a 429. The failure is logged at error level so it is noticed. A missing store configuration (local dev, CI, preview) switches the limiter off entirely — every request is allowed without a log entry.

## Key hashing

The subject (IP address or email) is never stored. The Redis key holds only its SHA-256 digest after case-folding and trimming: `rl:<action>:<sha256(subject)>`. This means `A@x.com` and `a@x.com` share a bucket, and raw PII is never in the cache.

A null subject (no IP resolvable) is always allowed — never blocked on a missing key.

## Two-bucket pattern

Credential endpoints (`sign-in`, `verify-password`) run **two** `checkRateLimit` calls in parallel:

- **Per-IP**: bounds a single attacker hitting many accounts from one location
- **Per-account** (email): bounds a pool of IPs targeting the same account

Either bucket returning `"limited"` is enough to reject the request. This prevents both attack shapes without requiring a single bucket to cover both.

## `clientIp()`

`src/lib/http/clientIp.ts` — reads `x-forwarded-for` (first hop, set by Vercel's edge, not spoofable) then falls back to `x-real-ip`. Returns `null` when neither header is present. Works in both Server Actions and Route Handlers via Next.js `headers()`.

## Where each limit is enforced

| Action | File |
|--------|------|
| `sign-in` / `sign-in-account` | `src/app/sign-in/actions.ts` |
| `sign-up` / `sign-up-address` | `src/app/(app)/sign-up/actions.ts` |
| `password-reset` / `password-reset-address` | `src/app/(app)/forgot-password/actions.ts` |
| `reset-password` | `src/app/(app)/reset-password/actions.ts` |
| `verify-password` / `verify-password-account` | `src/app/(app)/settings/dataActions.ts` |
| `reauth-code` / `verify-code` | `src/app/(app)/settings/dataActions.ts` |
| `oauth-initiate` | `src/app/auth/oauth-actions.ts` |
| `data-export` | `src/app/(app)/settings/dataActions.ts` |
| `ai-suggest` / `ai-suggest-global` | `src/app/(app)/transactions/aiActions.ts` |
| `unsubscribe` | `src/app/api/unsubscribe/route.ts` |
| `csp-report` | `src/app/api/csp-report/route.ts` |
| `health` | `src/app/api/health/route.ts` |

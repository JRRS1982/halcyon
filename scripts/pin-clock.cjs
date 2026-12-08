// Starts the process clock at PIN_TODAY (e.g. 2026-11-15) and lets it tick
// from there, so a seed and a dev server run for the marketing capture agree on
// "today" in any year: the demo's months, the plan's current age and the tax
// year it projects from. A no-op when PIN_TODAY is unset.
//
//   NODE_OPTIONS=--require=./scripts/pin-clock.cjs PIN_TODAY=2026-11-15 pnpm dev
//
// Shifted, not frozen: a frozen clock stops timers and session expiry checks.
const pinned = process.env.PIN_TODAY;

if (pinned) {
  const target = Date.parse(pinned);
  if (Number.isNaN(target)) {
    throw new Error(`PIN_TODAY is not a date: ${pinned}`);
  }
  const RealDate = Date;
  const offset = target - RealDate.now();

  class PinnedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(RealDate.now() + offset);
      else super(...args);
    }

    static now() {
      return RealDate.now() + offset;
    }

    // Own properties, not inherited: Next's proxy sandbox copies Date across
    // without its prototype chain, and @supabase/auth-js calls Date.parse.
    static parse = RealDate.parse;
    static UTC = RealDate.UTC;
  }

  globalThis.Date = PinnedDate;
}

import "server-only";
import { isEmailConfigured, sendEmail } from "@/lib/email/send";
import { emailEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { checkRateLimit } from "@/lib/rateLimit";

const SUBJECT = "AI suggestions have stopped working";

const TEXT = [
  "Anthropic turned down a request because of the account, not the request:",
  "most likely the credit balance has run out, or the API key is wrong or revoked.",
  "",
  'Until it is fixed, users see "We couldn\'t reach the AI just now" and their',
  "rows stay uncategorised. Nothing else in the app is affected.",
  "",
  "Check Plans & Billing and API keys in the Anthropic Console, and the",
  "ANTHROPIC_API_KEY variable in Vercel. The app's log has the exact error.",
  "",
  "You get this email at most once a day.",
].join("\n");

/**
 * Tells the owner, at most once a day, that AI suggestions are failing for a
 * reason only the owner can fix. Never throws: an alert that cannot be sent is
 * logged, and the user's import is unaffected either way.
 */
export async function alertOwnerAiUnavailable(): Promise<void> {
  const to = emailEnv.OWNER_ALERT_EMAIL;
  if (!to || !isEmailConfigured()) return;
  if ((await checkRateLimit("ai-owner-alert", "owner")) !== "allowed") return;

  const result = await sendEmail({
    to,
    subject: SUBJECT,
    text: TEXT,
    html: `<p>${TEXT.replaceAll("\n\n", "</p><p>").replaceAll("\n", " ")}</p>`,
  });
  if (!result.ok) {
    log.error("Owner alert email failed", { error: result.error });
  }
}

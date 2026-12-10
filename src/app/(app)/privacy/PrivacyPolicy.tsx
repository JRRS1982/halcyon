"use client";

import {
  LegalAnchor,
  LegalBody,
  LegalHeading,
  LegalLink,
  LegalList,
  LegalPage,
  LegalSection,
  LegalTable,
  LegalTableWrap,
} from "@/components/legal/LegalPage";

// Plain-language, maximally explicit privacy notice. The drafting principle:
// name every category of data, every processor, every lawful basis, and every
// right — and say plainly what we do NOT do. Keep the claims in sync with the
// code (dataActions.ts, sessionTimeout.ts, the reminder in src/lib/email/,
// and for AI suggestions src/lib/transactions/aiSuggest.ts and ADR-005).
export function PrivacyPolicy() {
  return (
    <LegalPage title="Privacy Policy" effectiveDate="9 December 2026">
      <LegalBody>
        Balanced Money exists to help you understand your own money — not to
        monetise your data. This notice explains, as plainly and completely as
        we can, what personal data we collect, why we collect it, who touches
        it, and the rights you have over it. It should be read alongside the{" "}
        <LegalLink href="/terms">Terms of Service</LegalLink> and the{" "}
        <LegalLink href="/cookies">Cookie Policy</LegalLink>.
      </LegalBody>

      <LegalSection>
        <LegalHeading>The short version</LegalHeading>
        <LegalList>
          <li>
            We collect your email address and the financial figures you choose
            to enter. Nothing else identifies you.
          </li>
          <li>
            We use no advertising, and we never sell or share your data for
            marketing.
          </li>
          <li>
            Six service providers process data on our behalf — Supabase, Vercel,
            Resend, Upstash, ImprovMX and, only if you turn on AI category
            suggestions, Anthropic — and only to run the service.
          </li>
          <li>
            You can export, clear, or permanently delete everything yourself, at
            any time, from Settings &rarr; Your data.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection>
        <LegalHeading>Who we are</LegalHeading>
        <LegalBody>
          Balanced Money (&ldquo;we&rdquo;, &ldquo;us&rdquo;) is a personal
          finance service operated from the United Kingdom and available at
          balanced.money. We are the data controller for the personal data
          described in this notice: we decide what is collected and why, and we
          are responsible to you for it. You can contact us about anything in
          this notice at{" "}
          <LegalAnchor href="mailto:hello@balanced.money">
            hello@balanced.money
          </LegalAnchor>
          .
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>The data we collect</LegalHeading>
        <LegalBody>
          We do collect user data. Specifically, and exhaustively, it is this:
        </LegalBody>
        <LegalBody>
          <strong>Account data.</strong> Your email address and sign-in
          credentials. Authentication is handled by Supabase Auth: passwords are
          stored only as secure hashes and are never visible to us. If you sign
          in with Google, we receive your email address and basic profile
          details from Google; we never see your Google password.
        </LegalBody>
        <LegalBody>
          <strong>Financial data you enter.</strong> The budgets, balance
          sheets, transactions, categories, and accounts you add, including rows
          imported from bank-statement CSV files. If you use the Plan feature,
          this also includes the details you give it — your date of birth,
          planned retirement age, and the incomes, expenses, assets, and
          liabilities you model. All of it is private to your account and is
          stored to show it back to you. If you turn on AI category suggestions,
          the names of merchants on your imported transactions are also used to
          suggest categories, as described below.
        </LegalBody>
        <LegalBody>
          <strong>Imported files.</strong> When you import a CSV, the file is
          read once, in memory, and the rows you confirm become transactions in
          your account. We do not keep the file itself — there is no file
          storage, public or private, anywhere in the service. We keep only the
          transaction rows, the columns you chose to keep, and the file&rsquo;s
          name (so you can recognise and reverse an import later).
        </LegalBody>
        <LegalBody>
          <strong>Technical data.</strong> Our hosting providers keep standard,
          short-lived server logs (such as IP address, browser type, and request
          times) for security and operations. To limit repeated sign-in and
          sign-up attempts and prevent abuse, we also process your IP address,
          and the email address you sign in, sign up or reset a password with,
          transiently — stored only as a one-way hash for at most an hour and
          then discarded, never as the address itself. We do not use any of this
          to identify or profile you.
        </LegalBody>
        <LegalBody>
          <strong>What we do not collect:</strong> no advertising identifiers,
          no device fingerprinting, no location data, no contacts, no data
          bought from or enriched by third parties, and no connection to your
          real bank accounts — the service only ever knows the figures you type
          or import yourself.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>How we use your data, and our lawful basis</LegalHeading>
        <LegalBody>
          UK data protection law requires a lawful basis for each use. Here is
          each use, and its basis:
        </LegalBody>
        <LegalList>
          <li>
            <strong>Providing the service you signed up for</strong> — storing
            your figures and showing them back to you as sheets, charts, and
            plans. Basis: performance of a contract.
          </li>
          <li>
            <strong>Keeping the service secure and working</strong> — server
            logs, session management, and abuse prevention. Basis: our
            legitimate interest in running a safe, reliable service.
          </li>
          <li>
            <strong>The monthly reminder email</strong> — if, and only if, you
            switch it on in Settings, we send one email a month reminding you
            that your statement should be ready. Basis: your consent, which you
            can withdraw at any time from the link in every email or from
            Settings &rarr; Reminders. The reminder contains no financial
            information — no balances, no totals, no category or account names.
          </li>
          <li>
            <strong>AI category suggestions</strong> — if, and only if, you
            switch them on in Settings &rarr; Transactions, we send Anthropic
            the merchant names of transactions your own history cannot
            categorise, so it can suggest a category. Basis: your consent, which
            you give by turning the switch on and can withdraw at any time by
            turning it off. Turning it off stops anything further being sent;
            suggestions already made stay on your transactions for you to keep
            or change. It is off unless you turn it on.
          </li>
        </LegalList>
        <LegalBody>
          That is the complete list. We do not use your data for marketing or
          advertising, we do not sell it or rent it, we do not share it with
          anyone except the processors named below, and we send no emails other
          than account emails (such as sign-up confirmation, and the one-time
          code we send to confirm it&rsquo;s you before you erase or delete
          anything, if your account signs in with Google) and the opt-in
          reminder above.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>Automated decision-making</LegalHeading>
        <LegalBody>
          We make no automated decisions about you that have legal or similarly
          significant effects. Every chart and forecast you see is plain
          arithmetic over the figures you entered, computed only to display to
          you.
        </LegalBody>
        <LegalBody>
          When you import a statement or write a line, the service may suggest a
          category by matching the description against how you filed the same
          one before. That suggestion comes only from your own account.
        </LegalBody>
        <LegalBody>
          If you turn on AI category suggestions, merchants your own history
          cannot place are sent to Anthropic, whose AI model suggests a category
          from your list. We send only the merchant name with every number
          removed, whether money went in or out, and the names of your
          categories and their budget sections. We never send amounts, dates,
          account names, your email address, or anything that identifies you. We
          skip any transaction that looks like a payment to or from a person —
          Faster Payments, transfers, standing orders, or a description that
          reads as someone&rsquo;s name — so those are only ever suggested from
          your own history. That is a pattern check, not a guarantee: a name it
          does not recognise, or a sole trader trading under their own name, can
          still be sent.
        </LegalBody>
        <LegalBody>
          Either way, a suggestion is shown in pencil, its Approve button says
          whether it came from your history or from AI, and nothing is final
          until you approve or change it. The sentences that open your budget,
          balance sheet and dashboard are written with fixed rules applied to
          your own figures, not by AI.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>Who processes your data</LegalHeading>
        <LegalBody>
          We run the service on a small set of specialist providers. Each acts
          as our data processor: they may only process your data on our
          instructions, under a data processing agreement, and never for their
          own purposes.
        </LegalBody>
        <LegalTableWrap>
          <LegalTable>
            <thead>
              <tr>
                <th>Provider</th>
                <th>What it does</th>
                <th>What it handles</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Supabase</td>
                <td>Database and authentication</td>
                <td>
                  Everything above: your account data and the financial data you
                  enter
                </td>
              </tr>
              <tr>
                <td>Vercel</td>
                <td>Hosting and serving the application</td>
                <td>
                  Request data and server logs; your data passes through it
                </td>
              </tr>
              <tr>
                <td>Resend</td>
                <td>Email delivery</td>
                <td>
                  Your email address, to send account emails (confirming
                  sign-up, password resets, sign-in codes) and, if you turn it
                  on, the monthly reminder — never your financial data
                </td>
              </tr>
              <tr>
                <td>Upstash</td>
                <td>
                  Rate limiting, to stop repeated sign-in and sign-up attempts
                </td>
                <td>
                  One-way hashes of your IP address and the email address you
                  sign in with, kept for at most an hour — never the address
                  itself, and never your financial data
                </td>
              </tr>
              <tr>
                <td>Anthropic</td>
                <td>
                  Suggests categories for transactions, only if you turn AI
                  category suggestions on
                </td>
                <td>
                  Merchant names with numbers removed, whether money went in or
                  out, and your category names — never amounts, dates, account
                  names or your email. Transactions that look like payments to
                  or from people are skipped. Anthropic does not use it to train
                  its models.
                </td>
              </tr>
              <tr>
                <td>ImprovMX</td>
                <td>Forwards email sent to our contact address</td>
                <td>
                  Only what you choose to email us — the sender address and
                  message content — never anything from your account
                </td>
              </tr>
            </tbody>
          </LegalTable>
        </LegalTableWrap>
        <LegalBody>
          If you choose to sign in with Google, Google acts as your identity
          provider under its own privacy policy; we receive only your email
          address and basic profile details from it.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>Where your data goes</LegalHeading>
        <LegalBody>
          These providers may process data outside the UK, including in the
          United States. Where they do, the transfers are protected by
          UK-approved safeguards — such as the UK International Data Transfer
          Agreement or Addendum, or adequacy regulations — under each
          provider&rsquo;s data processing agreement.
        </LegalBody>
        <LegalBody>
          If you turn on AI category suggestions, Anthropic processes them in
          the United States. That transfer is covered by the UK International
          Data Transfer Addendum to the EU Standard Contractual Clauses, in
          Anthropic&rsquo;s data processing addendum. Under its current terms
          for API customers, Anthropic deletes what we send, and its answer,
          within 30 days, unless it has to keep them longer to enforce its usage
          policy (up to two years, if a request is flagged) or by law.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>How your data is protected</LegalHeading>
        <LegalBody>
          All traffic to and from the service is encrypted in transit (TLS), and
          our database provider encrypts data at rest. Access to your figures
          requires your login; sessions expire automatically after 6 hours of
          inactivity and after 24 hours at most. No security is absolute, but
          the service is deliberately built to hold as little about you as
          possible — the less we hold, the less can go wrong.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>How long we keep it</LegalHeading>
        <LegalBody>
          Your data is kept only while your account exists. When you clear your
          data or delete your account, the records are hard-deleted from the
          live database immediately — not flagged, not archived, not retained
          &ldquo;for analytics&rdquo;. This includes imported transactions and
          import history, and everything the Plan feature holds. What was sent
          for AI suggestions is held by Anthropic only as long as described
          above. Residual copies may persist in our providers&rsquo; encrypted
          backups for a short period before being purged on their standard
          cycle.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>Your rights and your controls</LegalHeading>
        <LegalBody>
          The fastest way to exercise your rights is self-service — no email, no
          waiting, no one to convince. From Settings &rarr; Your data you can:
        </LegalBody>
        <LegalList>
          <li>
            <strong>Export</strong> — download everything we hold about you as a
            single JSON file (your right to access and portability);
          </li>
          <li>
            <strong>Clear</strong> — permanently delete all your financial
            records while keeping your login;
          </li>
          <li>
            <strong>Delete your account</strong> — permanently delete
            everything, including your login and email address (your right to
            erasure). Deleting takes no more effort than signing up did.
          </li>
        </LegalList>
        <LegalBody>
          Under UK data protection law you also have the rights of access,
          rectification, erasure, restriction, portability, objection, and — for
          the reminder email and AI category suggestions — withdrawal of
          consent. For anything the self-service tools don&rsquo;t cover, email{" "}
          <LegalAnchor href="mailto:hello@balanced.money">
            hello@balanced.money
          </LegalAnchor>{" "}
          and we will respond within one month. You also have the right to
          complain to the UK Information Commissioner&rsquo;s Office at{" "}
          <LegalAnchor href="https://ico.org.uk">ico.org.uk</LegalAnchor>.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>Children</LegalHeading>
        <LegalBody>
          The service is for adults managing their own finances. You must be at
          least 18 to create an account, and we do not knowingly collect data
          about anyone under 18. If you believe a child has created an account,
          contact us and we will delete it.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>Cookies</LegalHeading>
        <LegalBody>
          Balanced Money sets only strictly-necessary first-party cookies — the
          Supabase authentication session that keeps you signed in, and a small
          activity cookie that enforces the session time limits above. Because
          every cookie is strictly necessary, you see no cookie-consent banner:
          there is nothing to consent to. The full list, with names and
          lifetimes, is in the{" "}
          <LegalLink href="/cookies">Cookie Policy</LegalLink>.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>Changes to this notice</LegalHeading>
        <LegalBody>
          We may update this notice from time to time. Changes take effect when
          the updated notice is posted on this page with a new effective date;
          if a change meaningfully reduces your rights or expands what we
          collect, we will say so prominently rather than change it quietly.
        </LegalBody>
      </LegalSection>

      <LegalSection>
        <LegalHeading>Contact</LegalHeading>
        <LegalBody>
          Questions, concerns, or rights requests:{" "}
          <LegalAnchor href="mailto:hello@balanced.money">
            hello@balanced.money
          </LegalAnchor>
          .
        </LegalBody>
      </LegalSection>
    </LegalPage>
  );
}

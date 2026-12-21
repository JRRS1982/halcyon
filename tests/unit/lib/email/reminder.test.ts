// src/lib/email/reminder.test.ts
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  buildReminder,
  isReminderDue,
  previousMonthName,
  REMINDER_DAYS,
  REMINDER_RETRY_DAYS,
  type ReminderSubscription,
  reminderDaySchema,
} from "@/lib/email/reminder";

const at = (iso: string) => new Date(`${iso}T09:00:00.000Z`);

const subscription = (
  overrides: Partial<ReminderSubscription> = {},
): ReminderSubscription => ({
  userId: "u1",
  monthlyReminderEnabled: true,
  monthlyReminderDay: 8,
  monthlyReminderSentAt: null,
  unsubscribeToken: "tok",
  transactionsEnabled: true,
  ...overrides,
});

describe("isReminderDue", () => {
  test("sends on the chosen day when it has never been sent", () => {
    expect(isReminderDue(subscription(), at("2026-09-08"))).toBe(true);
  });

  test("does not send to someone who never opted in", () => {
    expect(
      isReminderDue(
        subscription({ monthlyReminderEnabled: false }),
        at("2026-09-08"),
      ),
    ).toBe(false);
  });

  test("does not send before the chosen day", () => {
    expect(isReminderDue(subscription(), at("2026-09-07"))).toBe(false);
  });

  // The whole point of the stamp: the cron runs daily, so without this a
  // subscriber inside the retry window would be mailed every day.
  test("does not send twice in the same calendar month", () => {
    const sent = subscription({ monthlyReminderSentAt: at("2026-09-08") });
    expect(isReminderDue(sent, at("2026-09-09"))).toBe(false);
    expect(isReminderDue(sent, at("2026-09-10"))).toBe(false);
  });

  test("sends again the following month", () => {
    const sent = subscription({ monthlyReminderSentAt: at("2026-09-08") });
    expect(isReminderDue(sent, at("2026-10-08"))).toBe(true);
  });

  // A December stamp against a January run: same month number, different year.
  // Comparing only getUTCMonth() would silently skip January every year.
  test("sends again across a year boundary", () => {
    const sent = subscription({
      monthlyReminderDay: 1,
      monthlyReminderSentAt: at("2026-12-01"),
    });
    expect(isReminderDue(sent, at("2027-01-01"))).toBe(true);
  });

  describe("retry window", () => {
    test("still sends within the window when the day was missed", () => {
      for (let offset = 0; offset <= REMINDER_RETRY_DAYS; offset++) {
        const day = 8 + offset;
        expect(isReminderDue(subscription(), at(`2026-09-0${day}`))).toBe(true);
      }
    });

    test("gives up once the window closes, rather than mailing late", () => {
      const day = 8 + REMINDER_RETRY_DAYS + 1;
      expect(isReminderDue(subscription(), at(`2026-09-${day}`))).toBe(false);
    });
  });
});

describe("reminderDaySchema", () => {
  test("accepts each offered day", () => {
    for (const day of REMINDER_DAYS) {
      expect(reminderDaySchema.parse(day)).toBe(day);
    }
  });

  // The select only offers four values, so anything else arrived by a hand-made
  // request. The database has the same constraint.
  test.each([0, 5, 29, 31, 32])("rejects %s", (day) => {
    expect(reminderDaySchema.safeParse(day).success).toBe(false);
  });
});

// The date the job runs on, and the month the email should then be about.
const RUNS = [
  ["2026-01-08", "December"],
  ["2026-02-08", "January"],
  ["2026-03-08", "February"],
  ["2026-04-08", "March"],
  ["2026-05-08", "April"],
  ["2026-06-08", "May"],
  ["2026-07-08", "June"],
  ["2026-08-08", "July"],
  ["2026-09-08", "August"],
  ["2026-10-08", "September"],
  ["2026-11-08", "October"],
  ["2026-12-08", "November"],
] as const;

describe("previousMonthName", () => {
  test.each(RUNS)("on %s it is %s", (date, month) => {
    expect(previousMonthName(at(date))).toBe(month);
  });

  // The two instants either side of New Year, in UTC like the rest of the job:
  // one millisecond apart, and the month it is about moves on by one.
  test("moves from November to December as the year turns", () => {
    expect(previousMonthName(new Date("2026-12-31T23:59:59.999Z"))).toBe(
      "November",
    );
    expect(previousMonthName(new Date("2027-01-01T00:00:00.000Z"))).toBe(
      "December",
    );
  });
});

describe("buildReminder", () => {
  const SITE = "https://balanced.money";
  const TOKEN = "tok-123";
  const UNSUBSCRIBE_URL = `${SITE}/unsubscribe?token=${TOKEN}`;
  const CONTACT = "hello@balanced.money";
  const PREVIEW = "About 15 minutes, and your month is up to date.";

  const build = (
    overrides: Partial<Parameters<typeof buildReminder>[0]> = {},
  ) =>
    buildReminder({
      // With the trailing slash the variable is sometimes written with.
      siteUrl: `${SITE}/`,
      unsubscribeToken: TOKEN,
      now: at("2026-12-08"),
      transactionsEnabled: true,
      ...overrides,
    });

  const parse = (html: string) =>
    new DOMParser().parseFromString(html, "text/html");

  // What a person can read: the body, and the hidden line their inbox shows as
  // the preview. Parsed rather than stripped of tags, so the style block and
  // the Outlook-only comments, both full of numbers, never count as words.
  const readable = (html: string) =>
    (parse(html).body.textContent ?? "")
      // The invisible padding after the preview line.
      .replace(/‌/g, "")
      .replace(/\s+/g, " ")
      .trim();

  const links = (html: string) =>
    [...parse(html).querySelectorAll("a")].map((anchor) => [
      anchor.textContent?.trim(),
      anchor.getAttribute("href"),
    ]);

  const footer = [
    "You asked for this monthly reminder in your Balanced Money settings.",
    "Stop these emails",
    "We never put your figures in an email. Questions?",
    CONTACT,
  ];

  const unsubscribeLink = ["Stop these emails", UNSUBSCRIBE_URL];
  const footerLinks = [unsubscribeLink, [CONTACT, `mailto:${CONTACT}`]];

  describe("for someone with transactions on", () => {
    const message = build();

    const jobLinks = [
      ["Open Transactions", `${SITE}/transactions`],
      ["Open Balance", `${SITE}/balance`],
      ["Open Budget", `${SITE}/budget`],
      ["Start with your statement", `${SITE}/transactions`],
    ];

    test("has the subject the owner approved", () => {
      expect(message.subject).toBe("Your November check-in: three short jobs");
    });

    test.each([
      "Balanced Money",
      PREVIEW,
      "Your November check-in",
      "The month is over, so your statements should be ready. These three jobs bring everything up to date.",
      "Import your statement",
      "Check the suggested categories as you go.",
      "Update your balances",
      "Use the figure on the last day of the month.",
      "Look over your budget",
      "See where November differed from your plan.",
      "Start with your statement",
      ...footer,
    ])("says %p in both bodies", (words) => {
      expect(message.text).toContain(words);
      expect(readable(message.html)).toContain(words);
    });

    // The whole list, in order, so a link added later (to the Plan page, to a
    // guide that has moved) has to be put here on purpose.
    test("links each job to its own page, and nowhere else", () => {
      expect(links(message.html)).toEqual([...jobLinks, ...footerLinks]);
    });

    test("spells each link out in the plain text", () => {
      for (const [label, url] of [...jobLinks, unsubscribeLink]) {
        expect(message.text).toContain(`${label}: ${url}`);
      }
    });
  });

  describe("for someone who types their spending into the budget", () => {
    const message = build({ transactionsEnabled: false });

    const jobLinks = [
      ["Open Budget", `${SITE}/budget`],
      ["Open Balance", `${SITE}/balance`],
      ["Start with your budget", `${SITE}/budget`],
    ];

    test("counts the jobs it actually lists", () => {
      expect(message.subject).toBe("Your November check-in: two short jobs");
    });

    test.each([
      "Balanced Money",
      PREVIEW,
      "Your November check-in",
      "The month is over, so your statements should be ready. These two jobs bring everything up to date.",
      "Enter what you spent",
      "See where November differed from your plan as you go.",
      "Update your balances",
      "Use the figure on the last day of the month.",
      "Start with your budget",
      ...footer,
    ])("says %p in both bodies", (words) => {
      expect(message.text).toContain(words);
      expect(readable(message.html)).toContain(words);
    });

    test("starts in Budget, and links nowhere else but Balance", () => {
      expect(links(message.html)).toEqual([...jobLinks, ...footerLinks]);
    });

    test("spells each link out in the plain text", () => {
      for (const [label, url] of [...jobLinks, unsubscribeLink]) {
        expect(message.text).toContain(`${label}: ${url}`);
      }
    });

    // Until October 2026 only the link varied by mode, so a manual user was
    // told to "import your transactions": an instruction for a feature they
    // have switched off.
    test("never mentions importing, categories or the Transactions page", () => {
      for (const words of [
        message.subject,
        message.text,
        readable(message.html),
      ]) {
        expect(words).not.toMatch(/import|categor|transactions/i);
      }
    });

    // Entering the month and looking it over happen on the same sheet, so a
    // third job would send them to the page they have just left.
    test("gives Budget one job, not two", () => {
      expect(message.text.match(/Open Budget/g)).toHaveLength(1);
      expect(message.text).not.toContain("3.");
    });
  });

  describe.each([
    ["transactions on", true],
    ["transactions off", false],
  ])("with %s", (_mode, transactionsEnabled) => {
    const message = build({ transactionsEnabled });

    // An inbox builds its preview from the first words of the body, so the
    // line has to come first, and stay out of sight once the mail is open.
    test("leads with the preview line, hidden from the opened email", () => {
      const first = parse(message.html).body.firstElementChild;

      expect(first?.textContent?.startsWith(PREVIEW)).toBe(true);
      expect(first?.getAttribute("style")).toContain("display:none");
    });

    test.each(RUNS)(
      "sent on %s, it is about %s and names no other month",
      (date, month) => {
        const sent = build({ now: at(date), transactionsEnabled });
        const everything = [sent.subject, sent.text, readable(sent.html)].join(
          " ",
        );

        expect(sent.subject).toContain(`Your ${month} check-in`);
        expect([
          ...new Set(
            everything.match(
              /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/g,
            ),
          ),
        ]).toEqual([month]);
      },
    );

    // The reason this email carries no figures is a privacy decision, not a
    // stylistic one — so it is asserted rather than left to a reviewer to
    // notice when someone later adds "a small summary". Every month is built,
    // because the month is the one thing in the copy that changes.
    test.each([
      ["subject", (sent: ReturnType<typeof build>) => sent.subject],
      [
        "plain text",
        // Without its links: the token is not prose, and the exact list of
        // links is pinned above.
        (sent: ReturnType<typeof build>) =>
          sent.text.replace(/https?:\/\/\S+/g, ""),
      ],
      [
        "rendered HTML and its preview line",
        (sent: ReturnType<typeof build>) => readable(sent.html),
      ],
    ])("carries no figures in the %s", (_part, read) => {
      for (const [date] of RUNS) {
        const words = read(build({ now: at(date), transactionsEnabled }));

        // An amount with a currency symbol.
        expect(words).not.toMatch(/[£$€]\s?\d/);
        // A thousands separator or a decimal — 1,234 or 12.34.
        expect(words).not.toMatch(/\d[.,]\d/);
        // And no bare number either, bar the two the copy has a use for:
        // "15 minutes" and the numbers down the side of the jobs.
        for (const number of words.match(/\d+/g) ?? []) {
          expect(["15", "1", "2", "3"]).toContain(number);
        }
      }
    });

    // The strongest form of the rule. The function is handed nothing about
    // the person — no name, no account, no category — so two subscribers get
    // the same words, and only their way out differs.
    test("says the same thing to every subscriber, bar their unsubscribe link", () => {
      const one = build({ transactionsEnabled, unsubscribeToken: "token-one" });
      const other = build({
        transactionsEnabled,
        unsubscribeToken: "token-two",
      });

      expect(other.subject).toBe(one.subject);
      expect(other.text).toBe(one.text.replaceAll("token-one", "token-two"));
      expect(other.html).toBe(one.html.replaceAll("token-one", "token-two"));
    });

    test("both bodies carry a working unsubscribe link", () => {
      expect(message.unsubscribeUrl).toBe(UNSUBSCRIBE_URL);
      expect(message.text).toContain(UNSUBSCRIBE_URL);
      expect(message.html).toContain(UNSUBSCRIBE_URL);
    });

    // The token is all it takes to switch someone's reminder off. On any other
    // link it would reach the address bar, the history and the app's logs.
    test("puts the unsubscribe token in the unsubscribe link and nowhere else", () => {
      expect(message.subject).not.toContain(TOKEN);
      expect(message.text.split(TOKEN)).toHaveLength(2);
      expect(message.html.split(TOKEN)).toHaveLength(2);
    });

    // A relative link in an inbox goes nowhere, and a doubled slash breaks the
    // token match on some clients that normalise URLs.
    test("builds absolute links without a doubled slash", () => {
      expect(message.text).not.toContain("balanced.money//");
      expect(message.html).not.toContain("balanced.money//");
    });

    // /about shipped in this email once, and 404ed.
    test("every page it links to is one the app serves", () => {
      const paths = links(message.html)
        .map(([, href]) => href ?? "")
        .filter((href) => href.startsWith(SITE))
        .map((href) => new URL(href).pathname);

      for (const path of new Set(paths)) {
        expect(
          existsSync(join(process.cwd(), "src/app/(app)", path, "page.tsx")),
        ).toBe(true);
      }
    });

    // Opening the mail must tell nobody that it was opened: the privacy policy
    // says the app does no tracking, and a remote image or font is a tracker
    // whether or not it was meant as one. It also means there is nothing to
    // lose when a client blocks images.
    test("fetches nothing when it is opened", () => {
      const fetched = parse(message.html).querySelectorAll(
        "img, picture, svg, video, audio, iframe, object, embed, link, script, base, form",
      );

      expect(fetched).toHaveLength(0);
      expect(message.html).not.toMatch(
        /url\(|@import|@font-face|\ssrc=|\sbackground=/i,
      );
    });

    test("holds no web address but the links a reader can see", () => {
      const visible = links(message.html).map(([, href]) => href);

      for (const url of message.html.match(/https?:\/\/[^\s"'<>)]+/g) ?? []) {
        expect(visible).toContain(url);
      }
    });

    test("gives replies somewhere to go: the contact address", () => {
      expect(message.replyTo).toBe(CONTACT);
    });
  });
});

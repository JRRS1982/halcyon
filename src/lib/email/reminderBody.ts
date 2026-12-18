import { darkPalette, lightPalette } from "@/lib/palette";

/**
 * The reminder's two bodies, plain text and HTML, rendered from one set of
 * words so that they cannot drift apart.
 *
 * The HTML is written for mail clients, which are not browsers. Outlook on
 * Windows lays mail out with Word, Gmail drops whatever CSS it does not
 * recognise, and several clients recolour a message for dark mode without
 * asking. So: one column of tables, every style inline, no image, font or
 * stylesheet to fetch, and colours that are always set as a pair — a text
 * colour never sits on a background left to the client.
 */

export type ReminderLink = { label: string; url: string };

export type ReminderJob = { title: string; detail: string; link: ReminderLink };

export type ReminderContent = {
  sender: string;
  subject: string;
  /** What an inbox shows after the subject, before the mail is opened. */
  preview: string;
  heading: string;
  intro: string;
  jobs: ReminderJob[];
  button: ReminderLink;
  footer: {
    reason: string;
    unsubscribe: ReminderLink;
    promise: string;
    contact: ReminderLink;
  };
};

export function renderReminderText(content: ReminderContent): string {
  const { footer } = content;

  // One line per paragraph, not wrapped at 72 columns: a phone wraps for
  // itself, and a hard-wrapped line wraps a second time there, mid-sentence.
  return [
    content.sender,
    "",
    content.heading,
    content.preview,
    "",
    content.intro,
    "",
    ...content.jobs.flatMap((job, index) => [
      `${index + 1}. ${job.title}`,
      job.detail,
      `${job.link.label}: ${job.link.url}`,
      "",
    ]),
    `${content.button.label}: ${content.button.url}`,
    "",
    "---",
    footer.reason,
    `${footer.unsubscribe.label}: ${footer.unsubscribe.url}`,
    `${footer.promise} ${footer.contact.label}`,
  ].join("\n");
}

// The app's own face is a web font, and a web font has to be fetched each
// time the mail is opened: a record, on some server, of who opened it and
// when. The system faces cost nothing and tell nobody.
const FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

// A row's rule is the panel's edge in light. In dark that token is too faint
// to rule one row off from the next, so the stronger hairline stands in.
const LIGHT = { ...lightPalette, rule: lightPalette.panelBorder };
const DARK = { ...darkPalette, rule: darkPalette.hairlineStrong };

const textStyle = (size: number, lineHeight: number) =>
  `font-family:${FONT};font-size:${size}px;line-height:${lineHeight}px;`;

// Two blocks, not one, as a precaution: Gmail is known to discard a whole
// <style> block over a rule it rejects, and it does not support
// prefers-color-scheme. Kept apart, the dark rules cannot cost a phone its
// narrower margins.
const PHONE_STYLES = `@media (max-width:480px){
.bm-gutter{padding:10px !important}
.bm-card{padding:24px 20px !important}
}`;

// For the clients that honour a dark scheme, Apple Mail among them. The ones
// that recolour mail themselves, such as Gmail's apps, work from the inline
// colours instead.
const DARK_STYLES = `:root{color-scheme:light dark}
@media (prefers-color-scheme:dark){
.bm-page{background-color:${DARK.page} !important}
.bm-card{background-color:${DARK.canvas} !important}
.bm-card,.bm-rule{border-color:${DARK.rule} !important}
.bm-ink{color:${DARK.ink} !important}
.bm-body{color:${DARK.body} !important}
.bm-dim{color:${DARK.dim} !important}
.bm-link{color:${DARK.primary} !important}
.bm-button{background-color:${DARK.primary} !important}
.bm-button a{color:${DARK.onPrimary} !important}
}`;

// Invisible padding after the preview line. Without it an inbox fills the rest
// of its preview with whatever comes next: the masthead, then the heading the
// subject has already said.
const PREVIEW_PADDING = "&nbsp;&zwnj;".repeat(120);

const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

// A link moves to the next line whole, so it is never half a phrase to tap.
const textLink = ({ label, url }: ReminderLink) =>
  `<a class="bm-link" href="${url}" style="color:${LIGHT.primary};font-weight:600;text-decoration:underline;white-space:nowrap;">${label}</a>`;

// On a narrow phone the heading wraps, and a hyphen is where a line likes to
// break: "check-" on one line and "in" on the next.
const keepHyphenatedWordsWhole = (text: string) =>
  text.replace(
    /\S+-\S+/g,
    (word) => `<span style="white-space:nowrap;">${word}</span>`,
  );

function jobRow(job: ReminderJob, index: number, isLast: boolean): string {
  const rules = `border-top:1px solid ${LIGHT.rule};${
    isLast ? `border-bottom:1px solid ${LIGHT.rule};` : ""
  }`;

  // A <br>, not display:block, under the title: Outlook's Word engine does not
  // honour display on an inline element, and would run the two lines together.
  return `<tr>
<td class="bm-rule bm-ink" width="34" valign="top" style="width:34px;padding:14px 0;${rules}${textStyle(18, 22)}font-weight:800;color:${LIGHT.ink};">${index + 1}</td>
<td class="bm-rule bm-body" valign="top" style="padding:14px 0;${rules}${textStyle(15, 22)}color:${LIGHT.body};"><strong class="bm-ink" style="font-size:16px;font-weight:700;color:${LIGHT.ink};">${job.title}</strong><br>${job.detail} ${textLink(job.link)}</td>
</tr>`;
}

export function renderReminderHtml(content: ReminderContent): string {
  const { footer, jobs } = content;

  return `<!doctype html>
<html lang="en" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${content.subject}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>${PHONE_STYLES}</style>
<style>${DARK_STYLES}</style>
</head>
<body class="bm-page" style="margin:0;padding:0;background-color:${LIGHT.page};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${content.preview}${PREVIEW_PADDING}</div>
<table ${TABLE} class="bm-page" width="100%" bgcolor="${LIGHT.page}" style="background-color:${LIGHT.page};">
<tr><td class="bm-gutter" align="center" style="padding:16px;">
<!--[if mso]><table ${TABLE} width="560" align="center"><tr><td><![endif]-->
<table ${TABLE} width="100%" align="center" style="max-width:560px;margin:0 auto;">
<tr><td class="bm-card" align="left" bgcolor="${LIGHT.canvas}" style="padding:30px 32px;background-color:${LIGHT.canvas};border:1px solid ${LIGHT.rule};">
<table ${TABLE} width="100%">
<tr><td style="padding:0 0 18px;">
<p class="bm-ink" style="margin:0 0 24px;${textStyle(19, 24)}font-weight:800;letter-spacing:-0.02em;color:${LIGHT.ink};">${content.sender}</p>
<h1 class="bm-ink" style="margin:0 0 12px;${textStyle(27, 31)}font-weight:800;letter-spacing:-0.02em;color:${LIGHT.ink};">${keepHyphenatedWordsWhole(content.heading)}</h1>
<p class="bm-body" style="margin:0;${textStyle(16, 25)}color:${LIGHT.body};">${content.intro}</p>
</td></tr>
<tr><td>
<table ${TABLE} width="100%">
${jobs.map((job, index) => jobRow(job, index, index === jobs.length - 1)).join("\n")}
</table>
</td></tr>
<tr><td style="padding:22px 0 28px;">
<table ${TABLE}>
<tr><td class="bm-button" bgcolor="${LIGHT.primary}" style="background-color:${LIGHT.primary};border-radius:2px;mso-padding-alt:13px 20px;"><a href="${content.button.url}" style="display:inline-block;padding:13px 20px;${textStyle(16, 20)}font-weight:600;color:${LIGHT.onPrimary};text-decoration:none;">${content.button.label}</a></td></tr>
</table>
</td></tr>
<tr><td class="bm-rule" style="padding:16px 0 0;border-top:1px solid ${LIGHT.rule};">
<p class="bm-dim" style="margin:0 0 8px;${textStyle(13, 20)}color:${LIGHT.dim};">${footer.reason} ${textLink(footer.unsubscribe)}</p>
<p class="bm-dim" style="margin:0;${textStyle(13, 20)}color:${LIGHT.dim};">${footer.promise} ${textLink(footer.contact)}</p>
</td></tr>
</table>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}

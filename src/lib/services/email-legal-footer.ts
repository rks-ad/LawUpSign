import { type Branding } from "../branding.ts";
import { getEnv, type EnvSource } from "../utils/env.ts";
import { escapeHtml } from "../utils/html.ts";

type EmailBodyContent = {
  htmlBody: string;
  textBody: string;
};

type FooterLink = {
  label: string;
  url: string;
};

// Links may be pages on this site ("/terms") or the organization's own
// absolute URLs. Either way the email gets an absolute URL.
export function buildFooterLinks(
  branding: Branding,
  env: EnvSource,
): FooterLink[] {
  const candidates: Array<[label: string, url: string | null]> = [
    ["Terms of Service", branding.termsUrl],
    // Without the organization's own policy, the notice built from the
    // install's settings.
    branding.privacyUrl || branding.hosted
      ? ["Privacy Policy", branding.privacyUrl]
      : ["Privacy notice", getEnv(env).appUrl ? "/signer-privacy" : null],
    ["Contact", branding.contactUrl],
  ];
  const appUrl = getEnv(env).appUrl;
  return candidates.flatMap(([label, url]) =>
    url && (appUrl || /^https?:\/\//i.test(url))
      ? [{ label, url: new URL(url, appUrl).toString() }]
      : [],
  );
}

const navy = "#111c36";
const linkColor = "#245487";

/** An inline button with Outlook-compatible padding. */
export function emailActionButton(url: string, label: string): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:22px"><tr><td align="center" bgcolor="${navy}" style="background:${navy};border-radius:6px;mso-padding-alt:15px 20px"><a href="${escapeHtml(url)}" style="display:block;padding:15px 20px;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;mso-padding-alt:0">${escapeHtml(label)}</a></td></tr></table>`;
}

type EnterpriseEmailContent = {
  action?: { url: string; label: string };
  headline: string;
  htmlBody?: string;
  textBody: string;
  supportHeading?: string;
  safetyNotes?: readonly string[];
};

export function renderEnterpriseEmail(
  {
    action,
    headline,
    htmlBody,
    textBody,
    supportHeading = "Need help?",
    safetyNotes = [],
  }: EnterpriseEmailContent,
  branding: Branding,
  env: EnvSource = process.env,
): EmailBodyContent {
  const isLawUp = /^LawUp(?: eSign)?$/i.test(branding.productName);
  const productName = isLawUp ? "LawUp eSign" : branding.productName;
  const support = branding.supportAddress ?? (isLawUp ? "help@lawup.in" : null);
  const appUrl = getEnv(env).appUrl;
  const logoPath = isLawUp ? "/lawup-esign-mark.png" : branding.logoUrl;
  const logo = logoPath && appUrl ? new URL(logoPath, appUrl).toString() : null;
  const links = buildFooterLinks(branding, env);
  const footerLinks = links
    .map(
      ({ label, url }) =>
        `<a style="color:${linkColor};text-decoration:underline" href="${escapeHtml(url)}">${escapeHtml(label)}</a>`,
    )
    .join(" &nbsp;|&nbsp; ");
  const logoCell = logo
    ? `<td style="padding:0 14px 0 0"><img src="${escapeHtml(logo)}" alt="${isLawUp ? "" : escapeHtml(productName)}" ${isLawUp ? 'width="42" ' : ""}height="42" style="display:block;border:0;height:42px;width:${isLawUp ? "42px" : "auto"};max-width:180px"></td>`
    : "";

  // In text-only templates, the fallback writes the action URL on its own
  // final line. The HTML version shows that same action as a button.
  const plainContent =
    action && textBody.endsWith(`\n${action.url}`)
      ? textBody.slice(0, -action.url.length).trimEnd()
      : textBody;
  const body =
    htmlBody ??
    plainContent
      .split(/\n{2,}/)
      .map(
        (paragraph) =>
          `<p>${escapeHtml(paragraph).replaceAll("\n", "<br>")}</p>`,
      )
      .join("");

  return {
    htmlBody: [
      `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f0f3f7;font-family:Arial,Helvetica,sans-serif;color:${navy}"><tr><td align="center" style="padding:24px 12px">`,
      '<!--[if mso]><table role="presentation" width="600" align="center" cellspacing="0" cellpadding="0"><tr><td><![endif]-->',
      '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #dde4ed">',
      `<tr><td style="background:${navy};border-bottom:2px solid #c79d58;padding:19px 24px"><table role="presentation" cellspacing="0" cellpadding="0"><tr>${logoCell}<td style="color:#ffffff;font-size:20px;line-height:1.3;font-weight:bold">${escapeHtml(productName)}</td></tr></table></td></tr>`,
      '<tr><td style="padding:30px 24px 28px;font-size:15px;line-height:1.5;overflow-wrap:anywhere">',
      `<h1 style="margin:0 0 10px;font-size:28px;line-height:1.2;color:${navy}">${escapeHtml(headline)}</h1>`,
      body,
      action ? emailActionButton(action.url, action.label) : "",
      "</td></tr>",
      support || safetyNotes.length || footerLinks
        ? [
            '<tr><td style="background:#f5f7fa;border-top:1px solid #dde4ed;padding:22px 24px;color:#4e5b6f;font-size:13px;line-height:1.6">',
            support
              ? `<p style="margin:0 0 ${safetyNotes.length ? "12px" : "0"}"><strong style="color:${navy}">${escapeHtml(supportHeading)}</strong><br>Contact <a href="mailto:${escapeHtml(support)}" style="color:${linkColor}">${escapeHtml(support)}</a></p>`
              : "",
            safetyNotes.length
              ? `<p style="margin:0">${safetyNotes.map(escapeHtml).join("<br>")}</p>`
              : "",
            footerLinks
              ? `<p style="margin:0;${support || safetyNotes.length ? "margin-top:15px;padding-top:12px;border-top:1px solid #dfe5ee" : ""}">${footerLinks}</p>`
              : "",
            "</td></tr>",
          ].join("")
        : "",
      "</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table>",
    ].join(""),
    textBody: [
      textBody,
      ...(support ? ["", `${supportHeading} Contact ${support}.`] : []),
      ...(safetyNotes.length ? ["", ...safetyNotes] : []),
      ...links.flatMap(({ label, url }) => ["", `${label}:`, url]),
    ].join("\n"),
  };
}

import { type Branding } from "../branding.ts";
import { formatDeadline } from "../envelope-deadline.ts";
import { escapeHtml } from "../utils/html.ts";
import { getEnv } from "../utils/env.ts";
import { buildFooterLinks } from "./email-legal-footer.ts";
import { type TransactionalEmailMessage } from "./email.ts";

type SigningInvitationEmailInput = {
  branding: Branding;
  envelopeTitle: string;
  /** The envelope's deadline, when it has one. */
  expiresAt?: number | null;
  /** An approver is asked to approve, not to sign. A signer by default. */
  role?: "approver" | "signer";
  senderName: string;
  signerEmail: string;
  signerName: string;
  signingUrl: string;
};

/** "This request expires on …", or nothing for an envelope with no deadline. */
export function buildDeadlineLine(
  expiresAt: number | null | undefined,
): string | null {
  return typeof expiresAt === "number"
    ? `This request expires on ${formatDeadline(expiresAt)}.`
    : null;
}

/** What the person is asked to do, in the invitation and the reminders. */
export function describeRequestedAction(
  role: "approver" | "signer" = "signer",
) {
  return role === "approver"
    ? {
        accountLine: "approve",
        linkText: "Review and approve or reject the document",
        noun: "approval",
        verb: "approve",
      }
    : {
        accountLine: "sign",
        linkText: "Review and sign the document",
        noun: "signature",
        verb: "sign",
      };
}

export function buildSigningInvitationEmail(
  input: SigningInvitationEmailInput,
): TransactionalEmailMessage {
  const {
    branding,
    envelopeTitle,
    senderName,
    signerEmail,
    signerName,
    signingUrl,
  } = input;
  const action = describeRequestedAction(input.role);
  const isLawUp = /^LawUp(?: eSign)?$/i.test(branding.productName);
  const productName = isLawUp ? "LawUp eSign" : branding.productName;
  const headline =
    input.role === "approver" ? "Approval requested" : "Signature requested";
  const button =
    input.role === "approver" ? "Review and respond" : "Review and sign";
  const introduction = `Review the agreement and ${action.verb} when ready.`;
  const account = `You can ${action.verb} without a ${productName} account.`;
  const latest = "Use the latest invitation or reminder link.";
  const personal =
    "This invitation link is intended for you. Please don’t forward it.";
  const unexpected =
    "If you weren’t expecting this request, confirm with the sender before opening it.";
  const support = branding.supportAddress ?? (isLawUp ? "help@lawup.in" : null);
  const appUrl = getEnv().appUrl;
  const logoPath = isLawUp ? "/lawup-esign-mark.png" : branding.logoUrl;
  const logo = logoPath && appUrl ? new URL(logoPath, appUrl).toString() : null;
  const links = buildFooterLinks(branding, process.env);
  const deadline =
    typeof input.expiresAt === "number"
      ? formatDeadline(input.expiresAt)
      : null;
  const details = [
    ["Document", envelopeTitle],
    ["Requested by", senderName],
    ...(deadline ? [["Expires", deadline]] : []),
  ];
  const textBody = [
    `Hi ${signerName},`,
    "",
    `${senderName} sent you "${envelopeTitle}" through ${branding.productName}.`,
    "",
    ...details.slice(0, 2).map(([label, value]) => `${label}: ${value}`),
    "",
    `${button}: ${signingUrl}`,
    "",
    ...(deadline ? [`This request expires on ${deadline}.`, ""] : []),
    account,
    latest,
    "",
    ...(support ? [`Need help? Contact ${support}.`, ""] : []),
    personal,
    unexpected,
    ...links.flatMap(({ label, url }) => ["", `${label}:`, url]),
  ].join("\n");

  const navy = "#111c36";
  const linkColor = "#245487";
  const detailsRows = details
    .map(([label, value], index) => {
      const border = index === 0 ? "none" : "1px solid #dfe5ee";
      return `<tr><th scope="row" width="32%" style="text-align:left;padding:12px 10px 12px 16px;border-top:${border};color:#4e5b6f;font-size:13px">${label}</th><td style="padding:12px 16px 12px 0;border-top:${border};font-size:14px;font-weight:bold;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(value)}</td></tr>`;
    })
    .join("");
  const footerLinks = links
    .map(
      ({ label, url }) =>
        `<a style="color:${linkColor};text-decoration:underline" href="${escapeHtml(url)}">${label}</a>`,
    )
    .join(" &nbsp;|&nbsp; ");
  const logoCell = logo
    ? `<td style="padding:0 14px 0 0"><img src="${escapeHtml(logo)}" alt="${isLawUp ? "" : escapeHtml(branding.productName)}" ${isLawUp ? 'width="42" ' : ""}height="42" style="display:block;border:0;height:42px;width:${isLawUp ? "42px" : "auto"};max-width:180px"></td>`
    : "";
  const htmlBody = [
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f0f3f7;font-family:Arial,Helvetica,sans-serif;color:${navy}"><tr><td align="center" style="padding:24px 12px">`,
    '<!--[if mso]><table role="presentation" width="600" align="center" cellspacing="0" cellpadding="0"><tr><td><![endif]-->',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #dde4ed">',
    `<tr><td style="background:${navy};border-bottom:2px solid #c79d58;padding:19px 24px"><table role="presentation" cellspacing="0" cellpadding="0"><tr>${logoCell}<td style="color:#ffffff;font-size:20px;line-height:1.3;font-weight:bold">${escapeHtml(productName)}</td></tr></table></td></tr>`,
    '<tr><td style="padding:30px 24px 28px">',
    `<h1 style="margin:0 0 10px;font-size:28px;line-height:1.2;color:${navy}">${headline}</h1>`,
    `<p style="margin:0 0 20px;color:#4e5b6f;font-size:15px;line-height:1.5">${introduction}</p>`,
    `<table width="100%" cellspacing="0" cellpadding="0" border="0" style="table-layout:fixed;background:#f2f5f9;border-radius:6px">${detailsRows}</table>`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:22px"><tr><td align="center" bgcolor="${navy}" style="background:${navy};border-radius:6px;mso-padding-alt:15px 20px"><a href="${escapeHtml(signingUrl)}" style="display:block;padding:15px 20px;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;mso-padding-alt:0">${button}</a></td></tr></table>`,
    `<p style="margin:18px 0 0;font-size:13px;line-height:1.6;color:#4e5b6f">${escapeHtml(account)}<br>${latest}</p></td></tr>`,
    '<tr><td style="background:#f5f7fa;border-top:1px solid #dde4ed;padding:22px 24px;color:#4e5b6f;font-size:13px;line-height:1.6">',
    support
      ? `<p style="margin:0 0 12px"><strong style="color:${navy}">Need help with ${action.accountLine === "approve" ? "this request" : "signing"}?</strong><br>Contact <a href="mailto:${escapeHtml(support)}" style="color:${linkColor}">${escapeHtml(support)}</a></p>`
      : "",
    `<p style="margin:0">${personal}<br>${unexpected}</p>`,
    footerLinks
      ? `<p style="margin:15px 0 0;padding-top:12px;border-top:1px solid #dfe5ee">${footerLinks}</p>`
      : "",
    "</td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table>",
  ].join("");

  return {
    htmlBody,
    subject: `${headline}: ${envelopeTitle}`,
    template: "signing_invitation",
    textBody,
    to: signerEmail,
  };
}

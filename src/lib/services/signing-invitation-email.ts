import { type Branding } from "../branding.ts";
import { formatDeadline } from "../envelope-deadline.ts";
import { escapeHtml } from "../utils/html.ts";
import {
  emailActionButton,
  renderEnterpriseEmail,
} from "./email-legal-footer.ts";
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
  ].join("\n");

  const detailsRows = details
    .map(([label, value], index) => {
      const border = index === 0 ? "none" : "1px solid #dfe5ee";
      return `<tr><th scope="row" width="32%" style="text-align:left;padding:12px 10px 12px 16px;border-top:${border};color:#4e5b6f;font-size:13px">${label}</th><td style="padding:12px 16px 12px 0;border-top:${border};font-size:14px;font-weight:bold;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(value)}</td></tr>`;
    })
    .join("");
  const htmlBody = [
    `<p style="margin:0 0 20px;color:#4e5b6f;font-size:15px;line-height:1.5">${escapeHtml(introduction)}</p>`,
    `<table width="100%" cellspacing="0" cellpadding="0" border="0" style="table-layout:fixed;background:#f2f5f9;border-radius:6px">${detailsRows}</table>`,
    emailActionButton(signingUrl, button),
    `<p style="margin:18px 0 0;font-size:13px;line-height:1.6;color:#4e5b6f">${escapeHtml(account)}<br>${latest}</p>`,
  ].join("");

  return {
    ...renderEnterpriseEmail(
      {
        headline,
        htmlBody,
        textBody,
        supportHeading:
          input.role === "approver"
            ? "Need help with this request?"
            : "Need help with signing?",
        safetyNotes: [personal, unexpected],
      },
      branding,
    ),
    subject: `${headline}: ${envelopeTitle}`,
    template: "signing_invitation",
    to: signerEmail,
  };
}

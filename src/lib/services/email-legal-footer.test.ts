import assert from "node:assert/strict";
import { test } from "node:test";

import { HOSTED_BRANDING, type Branding } from "../branding.ts";
import { renderEnterpriseEmail } from "./email-legal-footer.ts";

const env = { APP_URL: "https://sign.acme.com" };
const body = {
  headline: "Request complete",
  htmlBody: "<p>Hello</p>",
  textBody: "Hello",
};

const neutral: Branding = {
  brandColor: null,
  contactUrl: null,
  hosted: false,
  logoUrl: null,
  organizationName: "Acme Corp",
  privacyUrl: null,
  productName: "Acme Corp",
  signupAvailable: true,
  supportAddress: null,
  termsUrl: null,
};

test("the hosted layout uses the LawUp header and the site's legal pages", () => {
  const result = renderEnterpriseEmail(body, HOSTED_BRANDING, env);

  assert.match(result.htmlBody, /background:#111c36/);
  assert.match(result.htmlBody, /lawup-esign-mark\.png/);
  assert.match(result.htmlBody, /<h1[^>]*>Request complete<\/h1>/);
  assert.match(result.htmlBody, /mailto:help@lawup\.in/);
  assert.match(
    result.htmlBody,
    /href="https:\/\/sign\.acme\.com\/terms">Terms of Service/,
  );
  assert.match(
    result.textBody,
    /Privacy Policy:\nhttps:\/\/sign\.acme\.com\/privacy/,
  );
  assert.match(result.textBody, /Contact:\nhttps:\/\/sign\.acme\.com\/contact/);
});

test("a neutral install with no privacy policy links its signer privacy notice", () => {
  const result = renderEnterpriseEmail(body, neutral, env);

  assert.equal(
    result.textBody,
    "Hello\n\nPrivacy notice:\nhttps://sign.acme.com/signer-privacy",
  );
  assert.match(result.htmlBody, />Acme Corp<\/td>/);
  assert.doesNotMatch(result.htmlBody, /lawup-esign-mark/);
});

test("configured branding, support and legal links appear once and are escaped", () => {
  const result = renderEnterpriseEmail(
    body,
    {
      ...neutral,
      logoUrl: "/api/brand/logo?v=0123456789abcdef",
      productName: "Harbour & <Finch>",
      privacyUrl: "https://acme.com/privacy",
      supportAddress: "help@acme.com",
      termsUrl: 'https://acme.com/terms?a=1&b="2"',
    },
    env,
  );

  assert.match(result.htmlBody, /api\/brand\/logo\?v=0123456789abcdef/);
  assert.match(result.htmlBody, /Harbour &amp; &lt;Finch&gt;/);
  assert.match(result.htmlBody, /a=1&amp;b=%222%22/);
  assert.equal(result.htmlBody.match(/mailto:help@acme\.com/g)?.length, 1);
  assert.equal(result.htmlBody.match(/Privacy Policy/g)?.length, 1);
  assert.match(result.textBody, /Need help\? Contact help@acme\.com\./);
  assert.doesNotMatch(result.htmlBody, /<Finch>/);
});

test("a plain notice escapes its text and uses only its explicit action as a button", () => {
  const url = "https://sign.acme.com/envelopes/1?x=1&y=2";
  const textBody = `A & B <document>\n\nhttps://sender.example/path\n\n${url}`;
  const result = renderEnterpriseEmail(
    { headline: "Notice", textBody, action: { label: "Review envelope", url } },
    neutral,
    env,
  );

  assert.match(result.htmlBody, /A &amp; B &lt;document&gt;/);
  assert.match(
    result.htmlBody,
    /href="https:\/\/sign\.acme\.com\/envelopes\/1\?x=1&amp;y=2"[^>]*>Review envelope<\/a>/,
  );
  assert.doesNotMatch(result.htmlBody, /href="https:\/\/sender\.example/);
  assert.ok(result.textBody.startsWith(textBody));
});

test("an install without a public URL can send absolute links and skips relative assets", () => {
  const result = renderEnterpriseEmail(
    body,
    {
      ...neutral,
      logoUrl: "/api/brand/logo?v=0123456789abcdef",
      termsUrl: "https://acme.com/terms",
    },
    {},
  );

  assert.doesNotMatch(result.htmlBody, /<img|signer-privacy/);
  assert.match(result.htmlBody, /href="https:\/\/acme\.com\/terms"/);
});

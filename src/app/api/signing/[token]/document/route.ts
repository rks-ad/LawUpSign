import { NextResponse } from "next/server";

import { getDb } from "@/lib/db/connection";
import {
  verificationRequiredResponse,
  verifiedMethodsForRequest,
} from "@/lib/signing-route";
import {
  SigningAccessError,
  SigningVerificationRequiredError,
  getSigningDocumentForToken,
} from "@/lib/signing";
import { logRouteError } from "@/lib/security/logging";
import {
  applyPublicLinkRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import {
  getClientIpAddress,
  getRequestPathname,
  getRequestUserAgent,
} from "@/lib/security/request";

type SigningDocumentRouteContext = {
  params: Promise<{
    token: string;
  }>;
};

export async function GET(
  request: Request,
  context: SigningDocumentRouteContext,
) {
  const { token } = await context.params;
  const rateLimitResponse = await applyPublicLinkRateLimit({
    category: "signing_document_read",
    key: buildRateLimitKey([
      "signing-document",
      token,
      getClientIpAddress(request.headers) ?? "unknown",
    ]),
    limit: 60,
    request,
    windowMs: 5 * 60 * 1000,
  });

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const download = new URL(request.url).searchParams.get("download") === "1";
    const documentObject = await getSigningDocumentForToken(token, {
      database: getDb(),
      verifiedMethods: verifiedMethodsForRequest(token, request),
      viewRequest: download
        ? undefined
        : {
            ipAddress: getClientIpAddress(request.headers),
            userAgent: getRequestUserAgent(request.headers),
          },
    });
    const responseBody = documentObject.body.slice().buffer as ArrayBuffer;

    return new Response(responseBody, {
      headers: {
        "cache-control": "private, no-store",
        // ?download=1 saves the file instead of showing it, for the
        // signer's own copy before signing.
        "content-disposition": `${
          download ? "attachment" : "inline"
        }; filename="document.pdf"`,
        "content-length": String(
          documentObject.contentLength ?? documentObject.body.length,
        ),
        "content-type": documentObject.contentType ?? "application/pdf",
      },
      status: 200,
    });
  } catch (error) {
    if (error instanceof SigningVerificationRequiredError) {
      return verificationRequiredResponse(error);
    }

    if (error instanceof SigningAccessError) {
      return NextResponse.json(
        {
          error: error.message,
          state: error.state,
        },
        {
          headers: {
            "cache-control": "private, no-store",
          },
          status: error.statusCode,
        },
      );
    }

    logRouteError(error, {
      category: "signing_document_read_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while loading a signing document.",
      path: getRequestPathname(request).replace(token, "[token]"),
    });

    return NextResponse.json(
      {
        error: "Unable to load this document.",
      },
      {
        headers: {
          "cache-control": "private, no-store",
        },
        status: 500,
      },
    );
  }
}

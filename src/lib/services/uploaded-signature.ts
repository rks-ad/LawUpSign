import sharp from "sharp";

import { MAX_UPLOADED_SIGNATURE_BYTES } from "../schemas/field.ts";

const maxInputPixels = 4_000_000;

export async function normalizeUploadedSignature(
  dataUrl: string,
): Promise<Buffer> {
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
    dataUrl,
  );
  if (!match) throw new Error("Choose a JPG or PNG signature image.");

  const input = Buffer.from(match[2], "base64");
  if (
    input.length === 0 ||
    input.length > MAX_UPLOADED_SIGNATURE_BYTES ||
    input.toString("base64") !== match[2]
  ) {
    throw new Error("Choose a JPG or PNG signature image up to 200 KB.");
  }

  const isExpectedFormat =
    match[1] === "png"
      ? input.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      : input.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
  if (!isExpectedFormat)
    throw new Error("Choose a valid JPG or PNG signature image.");

  try {
    const image = sharp(input, {
      limitInputPixels: maxInputPixels,
      failOn: "warning",
    });
    const metadata = await image.metadata();
    if (metadata.format !== match[1] || (metadata.pages ?? 1) !== 1) {
      throw new Error("Unsupported image format.");
    }
    return await image
      .autoOrient()
      .resize({
        width: 800,
        height: 300,
        fit: "inside",
        withoutEnlargement: true,
      })
      .png()
      .toBuffer();
  } catch (error) {
    throw new Error(
      "Choose a valid JPG or PNG signature image with up to 4 million pixels.",
      { cause: error },
    );
  }
}

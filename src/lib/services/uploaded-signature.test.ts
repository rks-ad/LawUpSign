import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";

import { normalizeUploadedSignature } from "./uploaded-signature.ts";

test("uploaded JPG signatures are resized to PNG without changing proportions", async () => {
  const jpg = await sharp({
    create: { width: 1400, height: 350, channels: 3, background: "#223355" },
  })
    .jpeg()
    .toBuffer();
  const png = await normalizeUploadedSignature(
    `data:image/jpeg;base64,${jpg.toString("base64")}`,
  );
  const metadata = await sharp(png).metadata();
  assert.equal(metadata.format, "png");
  assert.equal(metadata.width, 800);
  assert.equal(metadata.height, 200);
});

test("PNG transparency is preserved and invalid uploads are rejected", async () => {
  const png = await sharp({
    create: { width: 100, height: 50, channels: 4, background: "#22335566" },
  })
    .png()
    .toBuffer();
  const data = png.toString("base64");
  assert.equal(
    (
      await sharp(
        await normalizeUploadedSignature(`data:image/png;base64,${data}`),
      ).metadata()
    ).hasAlpha,
    true,
  );
  await assert.rejects(
    normalizeUploadedSignature(`data:image/jpeg;base64,${data}`),
    /valid JPG or PNG/,
  );
  await assert.rejects(
    normalizeUploadedSignature(
      `data:image/png;base64,${Buffer.alloc(205_000).toString("base64")}`,
    ),
    /200 KB/,
  );
  const oversized = await sharp({
    create: { width: 2500, height: 2000, channels: 4, background: "#223355" },
  })
    .png()
    .toBuffer();
  await assert.rejects(
    normalizeUploadedSignature(
      `data:image/png;base64,${oversized.toString("base64")}`,
    ),
    /million pixels/,
  );
});

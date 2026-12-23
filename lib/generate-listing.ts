import { z } from "zod";
import { MARKETPLACES, buildUserPrompt, SellerDetailsSchema } from "./marketplaces";
import {
  ListingSchema,
  MAX_IMAGE_BYTES,
  MAX_PHOTOS,
  IMAGE_MEDIA_TYPES,
  type Listing,
  type Comps,
} from "./listing-contract";

export const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
const MAX_BASE64_LENGTH = 4 * Math.ceil(MAX_IMAGE_BYTES / 3);

type Image = { data: Uint8Array; mediaType: string };

export type GenerationDependencies = {
  models: readonly string[];
  generate: (input: { model: string; prompt: string; images: Image[] }) => Promise<Listing>;
  getComps: (title: string) => Promise<Comps | null>;
};

type GenerationOutcome =
  | { kind: "invalid-input" }
  | { kind: "too-large" }
  | { kind: "provider-failed" }
  | { kind: "generated"; listing: Listing; comps: Comps | null };

const RequestSchema = SellerDetailsSchema.extend({
  marketplace: z.enum(MARKETPLACES),
  images: z
    .array(z.string().max(MAX_BASE64_LENGTH + 32))
    .min(1)
    .max(MAX_PHOTOS),
});

class PayloadTooLarge extends Error {}

type ListingRequest = z.infer<typeof RequestSchema>;

async function readBody(request: Request): Promise<ListingRequest> {
  if (Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) {
    throw new PayloadTooLarge();
  }

  if (!request.body) {
    throw new Error("Missing body");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  try {
    while (true) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Stream reads must stay ordered and bounded by the request-size limit.
      const { value, done } = await reader.read();

      if (done) {
        break;
      }

      size += value.byteLength;

      if (size > MAX_REQUEST_BYTES) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- Stop the current oversized stream before throwing.
        await reader.cancel().catch(() => {});
        throw new PayloadTooLarge();
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return RequestSchema.parse(JSON.parse(Buffer.concat(chunks, size).toString("utf8")));
}

function decodeImage(url: string): Image {
  const comma = url.indexOf(",");
  const header = url.slice(0, comma);
  const match = /^data:([^;,]+);base64$/.exec(header);

  if (!match || !IMAGE_MEDIA_TYPES.includes(match[1])) {
    throw new Error("Unsupported image data URL");
  }

  const encoded = url.slice(comma + 1);

  if (
    !encoded.length ||
    encoded.length > MAX_BASE64_LENGTH ||
    encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
  ) {
    throw new Error("Invalid image encoding");
  }

  const data = Buffer.from(encoded, "base64");

  // Buffer.from is permissive. A canonical round trip rejects bad padding,
  // discarded characters, and unused bits instead of sending them to a model.
  if (data.byteLength > MAX_IMAGE_BYTES || data.toString("base64") !== encoded) {
    throw new Error("Invalid image encoding");
  }

  const mediaType = match[1];

  const signatureMatches =
    (mediaType === "image/jpeg" && data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) ||
    (mediaType === "image/png" &&
      data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (mediaType === "image/gif" &&
      ["GIF87a", "GIF89a"].some((signature) =>
        data.subarray(0, 6).equals(Buffer.from(signature)),
      )) ||
    (mediaType === "image/webp" &&
      data.subarray(0, 4).equals(Buffer.from("RIFF")) &&
      data.subarray(8, 12).equals(Buffer.from("WEBP")));

  if (!signatureMatches) {
    throw new Error("Image content does not match its media type");
  }

  return { data, mediaType };
}

/** Validate the complete request before trying any model. All model fallbacks
 * share the same decoded input; optional comparison failures preserve a listing.
 * This does not enforce the route's advisory anonymous-cookie allowance.
 */
export async function generateListing(
  request: Request,
  dependencies: GenerationDependencies,
): Promise<GenerationOutcome> {
  let input;
  let images;

  try {
    input = await readBody(request);
    images = input.images.map(decodeImage);
  } catch (error) {
    return { kind: error instanceof PayloadTooLarge ? "too-large" : "invalid-input" };
  }

  const { marketplace, images: _images, ...details } = input;
  const prompt = buildUserPrompt(marketplace, details);

  for (const model of dependencies.models) {
    let listing;

    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Try fallback providers sequentially; do not charge for parallel generations.
      listing = ListingSchema.parse(await dependencies.generate({ model, prompt, images }));
    } catch {
      continue;
    }

    const [a, b] = listing.price_range;
    const [low, high] = a <= b ? [a, b] : [b, a];
    listing.price_range = [low, high];
    listing.price_suggested = Math.min(high, Math.max(low, listing.price_suggested));

    // Provider diagnostics may contain input or credentials. Keep them out of
    // client errors; likewise, never echo invalid photo data in validation errors.
    // oxlint-disable-next-line eslint/no-await-in-loop -- Fetch optional comparisons only for the first successful provider.
    const comps = await dependencies.getComps(listing.title).catch(() => null);

    return { kind: "generated", listing, comps };
  }

  return { kind: "provider-failed" };
}

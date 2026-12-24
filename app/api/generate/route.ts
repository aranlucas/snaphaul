import { checkBotId } from "botid/server";
import { generateText, Output } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { botProtection } from "../../../lib/bot-protection";
import { SYSTEM_PROMPT } from "../../../lib/marketplaces";
import { ListingSchema } from "../../../lib/listing-contract";
import { getEbayComps } from "../../../lib/ebay";
import { createGenerateHandler } from "./handler";

export const runtime = "nodejs";

export const maxDuration = 60;

// ZeroRouter picks a vision model and fails over when a provider errors. It doesn't
// check the listing schema or cut off a stalled model within our timeout, so ask twice.
const MODELS = ["auto", "auto"];

export const POST = createGenerateHandler({
  isBot: async () => botProtection.enabled && (await checkBotId()).isBot,
  models: MODELS,
  async generate({ model, prompt, images }) {
    const { ZEROROUTER_API_KEY: apiKey, ZEROROUTER_BASE_URL: baseURL } = process.env;

    // Without a base URL the provider would send the key and photos to OpenRouter.
    if (!apiKey || !baseURL) {
      throw new Error("Missing ZEROROUTER_API_KEY or ZEROROUTER_BASE_URL");
    }

    // ZeroRouter speaks OpenRouter's API, so its provider works with another base URL.
    const zerorouter = createOpenRouter({
      apiKey,
      baseURL,
      // The gateway stores whole requests, photos included, unless told not to.
      // The privacy policy relies on this header.
      headers: { "x-zerorouter-omit-trace": "1" },
    });

    const result = await generateText({
      model: zerorouter.chat(model),
      output: Output.object({ schema: ListingSchema }),
      instructions: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            ...images.map(({ data, mediaType }) => ({ type: "file" as const, data, mediaType })),
          ],
        },
      ],
      temperature: 0.7,
      maxOutputTokens: 2000,
      maxRetries: 0,
      // Two attempts plus up to 16 seconds of optional eBay work fit within
      // the 60-second route budget, leaving time to validate and serialize.
      abortSignal: AbortSignal.timeout(18_000),
    });

    return result.output;
  },
  getComps: getEbayComps,
});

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

// Free vision models rotate in/out of OpenRouter's free tier; try in order.
const MODELS = process.env.OPENROUTER_MODEL
  ? [process.env.OPENROUTER_MODEL]
  : [
      "google/gemma-4-31b-it:free",
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
      "nvidia/nemotron-nano-12b-v2-vl:free",
      "google/gemma-4-26b-a4b-it:free",
    ];

export const POST = createGenerateHandler({
  isBot: async () => botProtection.enabled && (await checkBotId()).isBot,
  models: MODELS,
  async generate({ model, prompt, images }) {
    if (!process.env.OPENROUTER_API_KEY) {
      throw new Error("Missing OPENROUTER_API_KEY");
    }

    const openrouter = createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY });

    const result = await generateText({
      model: openrouter(model),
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
      // Four attempts plus up to 16 seconds of optional eBay work fit within
      // the 60-second route budget, leaving time to validate and serialize.
      abortSignal: AbortSignal.timeout(9000),
    });

    return result.output;
  },
  getComps: getEbayComps,
});

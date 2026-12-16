import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { generateListing, type GenerationDependencies } from "../../../lib/generate-listing";

const FREE_LIMIT = 10;

const AUTOMATED =
  "Snaphaul only makes drafts requested from its studio page. Reload the page and try again.";

type BotCheck = () => Promise<boolean>;

type GenerateRouteDependencies = GenerationDependencies & {
  /** Whether Vercel BotID flags the request as automated. */
  isBot: BotCheck;
};

/** A failed check lets the request through, so a BotID outage can't take the studio down. */
async function flaggedAsBot(isBot: BotCheck) {
  try {
    return await isBot();
  } catch (error) {
    // oxlint-disable-next-line eslint/no-console -- The function logs are the only place a failed bot check shows up.
    console.error("Bot check failed; generating without it:", error);

    return false;
  }
}

/** The generate route, with its bot check and listing adapters passed in so tests can replace them. */
export function createGenerateHandler({
  isBot,
  ...listingDependencies
}: GenerateRouteDependencies) {
  return async function POST(req: NextRequest) {
    if (await flaggedAsBot(isBot)) {
      return NextResponse.json({ error: AUTOMATED }, { status: 403 });
    }

    // Advisory per-browser allowance, not abuse protection: cookies can be cleared
    // or changed and parallel requests can share a count. A hard budget needs a
    // durable, atomic server-owned store and a defined anonymous identity policy.
    const session = req.cookies.get("sh_session")?.value;
    const sid = session && /^[A-Za-z0-9_-]{1,128}$/.test(session) ? session : crypto.randomUUID();
    const count = Number(req.cookies.get(`sh_used_${sid}`)?.value ?? 0);
    const used = Number.isSafeInteger(count) && count >= 0 ? count : 0;

    if (used >= FREE_LIMIT) {
      return NextResponse.json(
        {
          error: `You've used all ${FREE_LIMIT} free generations. Unlimited access is coming soon!`,
        },
        { status: 429 },
      );
    }

    const outcome = await generateListing(req, listingDependencies);

    if (outcome.kind === "invalid-input") {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    if (outcome.kind === "too-large") {
      return NextResponse.json({ error: "Request is too large" }, { status: 413 });
    }

    if (outcome.kind === "provider-failed") {
      return NextResponse.json({ error: "Generation failed, please try again." }, { status: 502 });
    }

    const { listing, comps } = outcome;

    const res = NextResponse.json({ listing, comps, remaining: FREE_LIMIT - used - 1 });
    res.cookies.set("sh_session", sid, {
      httpOnly: true,
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
    res.cookies.set(`sh_used_${sid}`, String(used + 1), {
      httpOnly: true,
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });

    return res;
  };
}

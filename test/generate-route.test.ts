import { NextRequest } from "next/server";
import { afterEach, expect, test, vi } from "vitest";
import syntheticImages from "@test/synthetic-images.json";
import { createGenerateHandler } from "@/app/api/generate/handler";

type Listing = Awaited<ReturnType<Parameters<typeof createGenerateHandler>[0]["generate"]>>;

const listing: Listing = {
  item_identification: "A synthetic test item",
  title: "Test item",
  description: "Generated with a local adapter",
  item_specifics: [{ name: "Condition", value: "Test" }],
  tags: ["test"],
  category: "Test",
  price_suggested: 10,
  price_range: [5, 15],
  price_reasoning: "Test estimate",
  photo_notes: ["Synthetic image"],
};

/** The route with a given BotID verdict and a local model that always answers. */
function routeWithBotCheck(isBot: () => Promise<boolean>) {
  const attempts: string[] = [];

  const POST = createGenerateHandler({
    isBot,
    models: ["local-model"],
    generate({ model }) {
      attempts.push(model);

      return Promise.resolve(listing);
    },
    getComps: () => Promise.resolve(null),
  });

  return { POST, attempts };
}

function draftRequest() {
  return new NextRequest("http://localhost/api/generate", {
    method: "POST",
    body: JSON.stringify({
      marketplace: "ebay",
      images: [`data:image/png;base64,${syntheticImages.png}`],
    }),
    headers: { Cookie: "sh_session=synthetic; sh_used_synthetic=3" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("a request BotID flags as automated is refused before it reaches a model or the allowance", async () => {
  const { POST, attempts } = routeWithBotCheck(() => Promise.resolve(true));
  const req = draftRequest();
  const res = await POST(req);

  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({
    error:
      "Snaphaul only makes drafts requested from its studio page. Reload the page and try again.",
  });
  expect(res.headers.has("set-cookie")).toBe(false);
  expect(req.bodyUsed).toBe(false);
  expect(attempts).toEqual([]);
});

test("a failed bot check is logged and the draft is still generated and counted", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const failure = new Error("Do you have the OIDC option enabled?");
  const { POST, attempts } = routeWithBotCheck(() => Promise.reject(failure));
  const res = await POST(draftRequest());

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ listing, comps: null, remaining: 6 });
  expect(res.cookies.get("sh_used_synthetic")?.value).toBe("4");
  expect(attempts).toEqual(["local-model"]);
  expect(log).toHaveBeenCalledWith("Bot check failed; generating without it:", failure);
});

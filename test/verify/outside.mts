// Preloaded into `next start` by the verify skill (.agents/skills/verify). The e2e browser can only
// fake the page's own requests, and lib/ebay.ts has eBay's address built in, so no flag or setting
// can answer the server's calls to eBay or refuse everything else it sends.
//
// VERIFY_LOG gets one JSON line per event: `armed` when this file loads, `model`, `ebay`, and
// `outside` for a connection that would have left the machine, which is refused.
import { appendFileSync } from "node:fs";
import { Socket } from "node:net";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";

const { VERIFY_LOG } = z.object({ VERIFY_LOG: z.string().min(1) }).parse(process.env);

/** Not a real host: if this file is not loaded, no photo can reach the real gateway. */
const MODEL_URL = "http://gateway.invalid/v1/chat/completions";

const TOKEN_URL = "https://api.ebay.com/identity/v1/oauth2/token";

const SEARCH_URL = "https://api.ebay.com/buy/browse/v1/item_summary/search";

type Json = z.infer<ReturnType<typeof z.json>>;

const ModelBody = z.object({ messages: z.array(z.object({ content: z.json() })).min(1) });

/** Socket.connect takes (options), (path), (port, host), or Node's own [normalized arguments]. */
const Destination = z.union([
  z.object({ path: z.string().min(1) }).transform(() => null),
  z
    .object({ host: z.string().default("localhost"), port: z.coerce.number() })
    .transform(({ host, port }) => ({ host, port })),
]);

const ConnectArguments = z.union([
  z.tuple([z.tuple([Destination], z.unknown())]).transform(([[destination]]) => destination),
  z.tuple([Destination], z.unknown()).transform(([destination]) => destination),
  z
    .tuple([z.coerce.number(), z.string()], z.unknown())
    .transform(([port, host]) => ({ host, port })),
  z.tuple([z.coerce.number()], z.unknown()).transform(([port]) => ({ host: "localhost", port })),
  z.tuple([z.string()], z.unknown()).transform(() => null),
]);

function record(event: string, details: Record<string, Json> = {}) {
  appendFileSync(VERIFY_LOG, `${JSON.stringify({ event, pid: process.pid, ...details })}\n`);
}

const isLocal = (host: string) => /^(localhost|.+\.localhost|127(\.\d+){3}|::1)$/.test(host);

// Every client in the process ends up here: fetch, node:http, TLS and database drivers.
// oxlint-disable-next-line typescript/unbound-method -- The proxy passes on the socket as `this`.
Socket.prototype.connect = new Proxy(Socket.prototype.connect, {
  apply(connect, socket: Socket, args: Parameters<Socket["connect"]>) {
    const destination = ConnectArguments.parse(args);

    if (destination === null || isLocal(destination.host)) {
      return connect.apply(socket, args);
    }

    const to = `${destination.host}:${destination.port}`;
    record("outside", { to });
    process.nextTick(() => socket.destroy(new Error(`verify refused a connection to ${to}`)));

    return socket;
  },
});

let modelCalls = 0;

/** The brand picks the answer: FAIL, ONCE (the first of two calls fails), SLOW, or a normal one. */
async function model(request: Request) {
  const { messages } = ModelBody.parse(await request.json());
  const prompt = JSON.stringify(messages);
  const photos = [...prompt.matchAll(/data:(image\/\w+);base64,/g)].map(([, type]) => type);
  const marketplace = /optimized (\w+) listing/.exec(prompt)?.[1] ?? "unknown";
  const brand = /- brand: (\w+)/.exec(prompt)?.[1] ?? "";
  modelCalls += 1;
  record("model", { marketplace, brand, photos });

  if (brand === "FAIL" || (brand === "ONCE" && modelCalls % 2 === 1)) {
    return Response.json({ error: { message: "secret provider detail" } }, { status: 500 });
  }

  if (brand === "SLOW") {
    await pause(5000);
  }

  // The price is outside a reversed range, so the app has to repair both.
  const listing = {
    item_identification: "Denim jacket",
    title: `Blue jacket for ${marketplace}`,
    description: "A blue jacket.",
    item_specifics: [{ name: "Brand", value: brand || "Unbranded" }],
    tags: ["jacket", "a tag that is far too long for Etsy"],
    category: "Clothing",
    price_suggested: 99,
    price_range: [25, 15],
    price_reasoning: "Stand-in estimate",
    photo_notes: ["Blue fabric"],
  };

  return Response.json({
    id: "verify",
    object: "chat.completion",
    created: 1,
    model: "verify",
    choices: [
      {
        index: 0,
        finish_reason: "stop",
        message: { role: "assistant", content: JSON.stringify(listing) },
      },
    ],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  });
}

/** Seven asking prices for a normal search; eBay is down for a Poshmark title. */
function ebaySearch(url: URL) {
  const query = url.searchParams.get("q") ?? "";
  record("ebay", { query });

  if (query.includes("Poshmark")) {
    return new Response(null, { status: 503 });
  }

  return Response.json({
    itemSummaries: [30, 10, 70, 50, 20, 60, 40].map((value) => ({
      price: { value: String(value) },
    })),
  });
}

const realFetch = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);

  if (request.url === MODEL_URL) {
    return model(request);
  }

  if (request.url === TOKEN_URL) {
    return Promise.resolve(Response.json({ access_token: "stand-in", expires_in: 7200 }));
  }

  return url.origin + url.pathname === SEARCH_URL
    ? Promise.resolve(ebaySearch(url))
    : realFetch(input, init);
};

record("armed");

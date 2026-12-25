import assert from "node:assert/strict";
import { afterEach, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/generate/route";
import syntheticImages from "@test/synthetic-images.json";
import { MAX_IMAGE_BYTES } from "@/lib/listing-contract";
import { generateListing, MAX_REQUEST_BYTES } from "@/lib/generate-listing";

type Dependencies = Parameters<typeof generateListing>[1];

type Listing = Awaited<ReturnType<Dependencies["generate"]>>;

type RequestBody = {
  marketplace: string;
  images: (string | number)[];
  brand?: string;
  flaws?: string;
  notes?: string;
} | null;

type StreamingRequestOptions = { duplex: string };

// Synthetic 1x1 PNG. No user photos or external services are used in this suite.
const PNG = syntheticImages.png;

const image = `data:image/png;base64,${PNG}`;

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

function adapters(overrides: Partial<Dependencies> = {}) {
  const attempts: Parameters<Dependencies["generate"]>[0][] = [];
  const searches: string[] = [];

  const dependencies: Dependencies = {
    models: ["local-first", "local-fallback"],
    generate(input) {
      attempts.push(input);

      return Promise.resolve(listing);
    },
    getComps(title) {
      searches.push(title);

      return Promise.resolve(null);
    },
    ...overrides,
  };

  return { dependencies, attempts, searches };
}

const DEFAULT_BODY = { marketplace: "ebay", images: [image] };

function request(body: RequestBody = DEFAULT_BODY, headers?: HeadersInit) {
  return new Request("http://localhost/api/generate", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

for (const [name, value] of Object.entries({
  "unsupported SVG": "data:image/svg+xml;base64,PHN2Zy8+",
  "external URL": "https://example.com/photo.png",
  "embedded whitespace": `data:image/png;base64,${PNG}\n`,
  "noncanonical padding bits": "data:image/png;base64,iVBORw0KGgp=",
  "MIME and content mismatch": `data:image/jpeg;base64,${PNG}`,
  "missing image header": "data:image/png;base64,AA==",
})) {
  test(`${name} is rejected before any provider work`, async () => {
    const { dependencies, attempts, searches } = adapters();
    assert.deepEqual(
      await generateListing(request({ marketplace: "ebay", images: [value] }), dependencies),
      { kind: "invalid-input" },
    );
    assert.equal(attempts.length, 0);
    assert.equal(searches.length, 0);
  });
}

for (const body of [
  { marketplace: "unknown", images: [image] },
  { marketplace: "ebay", images: [] },
  { marketplace: "ebay", images: Array.from({ length: 6 }, () => image) },
  { marketplace: "ebay", images: [image, "data:image/jpeg,broken"] },
  { marketplace: "ebay", images: [image], notes: "x".repeat(1001) },
  { marketplace: "ebay", images: [10] },
  null,
]) {
  test(`invalid fields are rejected: ${JSON.stringify(body).slice(0, 80)}`, async () => {
    const { dependencies, attempts } = adapters();
    assert.deepEqual(await generateListing(request(body), dependencies), { kind: "invalid-input" });
    assert.equal(attempts.length, 0);
  });
}

test("an image one decoded byte over the limit is rejected", async () => {
  // The encoded length matches the limit, so only a decoded-size check can reject it.
  const bytes = Buffer.alloc(MAX_IMAGE_BYTES + 1);
  Buffer.from(PNG, "base64").copy(bytes);
  const { dependencies, attempts } = adapters();
  assert.deepEqual(
    await generateListing(
      request({
        marketplace: "ebay",
        images: [`data:image/png;base64,${bytes.toString("base64")}`],
      }),
      dependencies,
    ),
    { kind: "invalid-input" },
  );
  assert.equal(attempts.length, 0);
});

for (const body of ["{broken", undefined]) {
  test(`invalid request body ${body ?? "missing"} is rejected`, async () => {
    const { dependencies, attempts } = adapters();
    const req = new Request("http://localhost/api/generate", { method: "POST", body });
    assert.deepEqual(await generateListing(req, dependencies), { kind: "invalid-input" });
    assert.equal(attempts.length, 0);
  });
}

test("oversized Content-Length is rejected before reading the body", async () => {
  const req = request(undefined, { "Content-Length": String(MAX_REQUEST_BYTES + 1) });
  const { dependencies, attempts } = adapters();
  assert.deepEqual(await generateListing(req, dependencies), { kind: "too-large" });
  assert.equal(req.bodyUsed, false);
  assert.equal(attempts.length, 0);
});

for (const length of [undefined, "1"]) {
  test(`stream limit holds with ${length ? "false" : "missing"} Content-Length and cancels the reader`, async () => {
    let cancelled = false;

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
      cancel() {
        cancelled = true;
      },
    });

    const init: RequestInit & StreamingRequestOptions = {
      method: "POST",
      body: stream,
      duplex: "half",
      headers: length ? { "Content-Length": length } : undefined,
    };

    const { dependencies, attempts } = adapters();
    assert.deepEqual(
      await generateListing(new Request("http://localhost/api/generate", init), dependencies),
      { kind: "too-large" },
    );
    assert.equal(cancelled, true);
    assert.equal(attempts.length, 0);
  });
}

test("valid images and seller details reach one model as decoded bytes", async () => {
  const { dependencies, attempts, searches } = adapters();

  const outcome = await generateListing(
    request({
      marketplace: "etsy",
      images: Array.from({ length: 5 }, () => image),
      brand: "Synthetic brand",
      flaws: "Test scratch",
    }),
    dependencies,
  );

  assert.deepEqual(outcome, { kind: "generated", listing, comps: null });
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].images.length, 5);
  assert.equal(attempts[0].images[0].mediaType, "image/png");
  assert.deepEqual(Buffer.from(attempts[0].images[0].data), Buffer.from(PNG, "base64"));
  assert.match(attempts[0].prompt, /Etsy/);
  assert.match(attempts[0].prompt, /Synthetic brand/);
  assert.match(attempts[0].prompt, /Test scratch/);
  assert.deepEqual(searches, [listing.title]);
});

test("fallback reuses validated input and stops after success", async () => {
  const attempts: Parameters<Dependencies["generate"]>[0][] = [];

  const { dependencies } = adapters({
    models: ["fails", "works", "unused"],
    generate(input) {
      attempts.push(input);

      if (input.model === "fails") {
        return Promise.reject(new Error("Mock provider failure"));
      }

      return Promise.resolve(listing);
    },
  });

  assert.equal((await generateListing(request(), dependencies)).kind, "generated");
  assert.deepEqual(
    attempts.map((attempt) => attempt.model),
    ["fails", "works"],
  );
  assert.deepEqual(attempts[0].images, attempts[1].images);
  assert.equal(attempts[0].prompt, attempts[1].prompt);
});

test("all providers failing returns a safe typed error without comparisons", async () => {
  let calls = 0;

  const { dependencies, searches } = adapters({
    generate() {
      calls++;

      return Promise.reject(new Error("private provider diagnostic"));
    },
  });

  assert.deepEqual(await generateListing(request(), dependencies), { kind: "provider-failed" });
  assert.equal(calls, 2);
  assert.deepEqual(searches, []);
});

test("malformed model output falls back instead of returning an invalid listing", async () => {
  let calls = 0;

  const { dependencies } = adapters({
    generate() {
      calls++;

      // SAFETY: This intentionally malformed provider fixture exercises the production schema boundary; it is never used as a valid listing.
      return Promise.resolve(calls === 1 ? ({} as Listing) : listing);
    },
  });

  assert.equal((await generateListing(request(), dependencies)).kind, "generated");
  assert.equal(calls, 2);
});

test.each([
  { range: [15, 5], suggestion: 10, expected: 10 },
  { range: [5, 15], suggestion: 2, expected: 5 },
  { range: [5, 15], suggestion: 25, expected: 15 },
] as const)(
  "normalizes $suggestion with range $range without retrying",
  async ({ range, suggestion, expected }) => {
    const { dependencies } = adapters({
      models: ["only"],
      generate: () =>
        Promise.resolve<Listing>({
          ...listing,
          price_range: [...range],
          price_suggested: suggestion,
        }),
    });

    assert.deepEqual(await generateListing(request(), dependencies), {
      kind: "generated",
      listing: { ...listing, price_suggested: expected },
      comps: null,
    });
  },
);

test.each([
  { price_suggested: -1 },
  { price_range: [0, 15] },
  { price_range: [5, -1] },
] satisfies Partial<Listing>[])("falls back on invalid prices %j", async (prices) => {
  const { dependencies } = adapters({
    generate: ({ model }) =>
      Promise.resolve(
        model === "local-first" ? { ...listing, title: "Invalid", ...prices } : listing,
      ),
  });

  assert.deepEqual(await generateListing(request(), dependencies), {
    kind: "generated",
    listing,
    comps: null,
  });
});

test("eBay failure keeps a successful listing with explicit absent comparisons", async () => {
  const { dependencies, attempts } = adapters({
    getComps() {
      return Promise.reject(new Error("Mock eBay outage"));
    },
  });

  assert.deepEqual(await generateListing(request(), dependencies), {
    kind: "generated",
    listing,
    comps: null,
  });
  assert.equal(attempts.length, 1);
});

test("successful comparisons are returned unchanged", async () => {
  const comps = { count: 5, median: 10, p25: 5, p75: 15 };

  const { dependencies } = adapters({
    getComps() {
      return Promise.resolve(comps);
    },
  });

  assert.deepEqual(await generateListing(request(), dependencies), {
    kind: "generated",
    listing,
    comps,
  });
});

for (const [name, body, status, headers] of [
  [
    "the original malformed-data-URL regression",
    JSON.stringify({ marketplace: "ebay", images: ["data:image/jpeg,broken"] }),
    400,
    {},
  ],
  ["oversized body", "{}", 413, { "Content-Length": String(MAX_REQUEST_BYTES + 1) }],
] as const) {
  test(`route maps ${name} to ${status} without consuming allowance`, async () => {
    const req = new NextRequest("http://localhost/api/generate", { method: "POST", body, headers });
    const res = await POST(req);
    assert.equal(res.status, status);
    assert.equal(res.headers.has("set-cookie"), false);
    assert.equal("detail" in (await res.json()), false);
  });
}

test("exhausted advisory allowance is rejected before reading the request", async () => {
  const req = new NextRequest("http://localhost/api/generate", {
    method: "POST",
    body: "{broken",
    headers: { Cookie: "sh_session=test; sh_used_test=10" },
  });

  assert.equal((await POST(req)).status, 429);
  assert.equal(req.bodyUsed, false);
});

for (const format of ["jpeg", "webp", "gif"] as const) {
  const encoded = syntheticImages[format];

  test(`synthetic ${format} is accepted with the correct media type`, async () => {
    const { dependencies, attempts } = adapters();
    assert.equal(
      (
        await generateListing(
          request({ marketplace: "ebay", images: [`data:image/${format};base64,${encoded}`] }),
          dependencies,
        )
      ).kind,
      "generated",
    );
    assert.equal(attempts[0].images[0].mediaType, `image/${format}`);
  });
}

test("non-ASCII bytes cannot masquerade as a GIF signature", async () => {
  const bytes = Buffer.from(syntheticImages.gif, "base64");
  bytes[0] |= 128;
  const { dependencies, attempts } = adapters();
  assert.deepEqual(
    await generateListing(
      request({
        marketplace: "ebay",
        images: [`data:image/gif;base64,${bytes.toString("base64")}`],
      }),
      dependencies,
    ),
    { kind: "invalid-input" },
  );
  assert.equal(attempts.length, 0);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function mockProviderEnvironment() {
  vi.stubEnv("ZEROROUTER_API_KEY", "synthetic-local-test-key");
  vi.stubEnv("ZEROROUTER_BASE_URL", "https://zerorouter.test/v1");
  vi.stubEnv("EBAY_CLIENT_ID", "");
  vi.stubEnv("EBAY_CLIENT_SECRET", "");
}

test("the route counts one successful generated listing using an offline HTTP adapter", async () => {
  mockProviderEnvironment();
  let calls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    calls++;

    return Promise.resolve(
      Response.json({
        id: "synthetic-completion",
        object: "chat.completion",
        created: 0,
        model: "synthetic-local-model",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: JSON.stringify(listing) },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }),
    );
  });

  const res = await POST(
    new NextRequest("http://localhost/api/generate", {
      method: "POST",
      body: JSON.stringify({ marketplace: "ebay", images: [image] }),
      headers: { Cookie: "sh_session=synthetic; sh_used_synthetic=8" },
    }),
  );

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { listing, comps: null, remaining: 1 });
  assert.equal(res.cookies.get("sh_used_synthetic")?.value, "9");
  assert.equal(calls, 1);
});

test("photos go only to ZeroRouter, as images with the listing schema", async () => {
  mockProviderEnvironment();

  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: JSON.stringify(listing) },
          finish_reason: "stop",
        },
      ],
    }),
  );

  const res = await POST(
    new NextRequest("http://localhost/api/generate", {
      method: "POST",
      body: JSON.stringify({ marketplace: "ebay", images: [image] }),
    }),
  );

  assert.equal(res.status, 200);
  assert.equal(fetch.mock.calls.length, 1);
  const sent = new Request(...fetch.mock.calls[0]);
  assert.equal(sent.url, "https://zerorouter.test/v1/chat/completions");
  assert.equal(sent.headers.get("authorization"), "Bearer synthetic-local-test-key");
  assert.equal(sent.headers.has("x-zerorouter-omit-trace"), false);
  const body: unknown = await sent.json();
  expect(body).toMatchObject({
    model: "auto",
    response_format: {
      type: "json_schema",
      json_schema: {
        strict: true,
        schema: {
          properties: { price_range: { items: { type: "number" }, minItems: 2, maxItems: 2 } },
        },
      },
    },
    messages: [
      { role: "system" },
      {
        role: "user",
        content: [{ type: "text" }, { type: "image_url", image_url: { url: image } }],
      },
    ],
  });
});

for (const name of ["ZEROROUTER_API_KEY", "ZEROROUTER_BASE_URL"]) {
  test(`a missing ${name} sends nothing to any provider`, async () => {
    mockProviderEnvironment();
    vi.stubEnv(name, "");
    const fetch = vi.spyOn(globalThis, "fetch");

    const res = await POST(
      new NextRequest("http://localhost/api/generate", {
        method: "POST",
        body: JSON.stringify({ marketplace: "ebay", images: [image] }),
      }),
    );

    assert.equal(res.status, 502);
    assert.equal(fetch.mock.calls.length, 0);
  });
}

test("provider failure through the route does not consume allowance or reveal diagnostics", async () => {
  mockProviderEnvironment();
  let calls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    calls++;

    return Promise.reject(new Error("synthetic-private-provider-diagnostic"));
  });

  const res = await POST(
    new NextRequest("http://localhost/api/generate", {
      method: "POST",
      body: JSON.stringify({ marketplace: "ebay", images: [image] }),
    }),
  );

  assert.equal(res.status, 502);
  assert.equal(res.headers.has("set-cookie"), false);
  assert.deepEqual(await res.json(), { error: "Generation failed, please try again." });
  assert.ok(calls > 0);
});

for (const count of ["broken", "-2", "1.5", "Infinity"]) {
  test(`malformed usage cookie ${count} still returns a usable listing`, async () => {
    mockProviderEnvironment();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: JSON.stringify(listing) },
            finish_reason: "stop",
          },
        ],
      }),
    );

    const res = await POST(
      new NextRequest("http://localhost/api/generate", {
        method: "POST",
        body: JSON.stringify(DEFAULT_BODY),
        headers: { Cookie: `sh_session=synthetic; sh_used_synthetic=${count}` },
      }),
    );

    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { listing, comps: null, remaining: 9 });
    assert.equal(res.cookies.get("sh_used_synthetic")?.value, "1");
  });
}

test("stalled model is aborted and a fallback produces the listing", async () => {
  mockProviderEnvironment();
  let calls = 0;
  let aborted = false;
  const deadlines: AbortController[] = [];

  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
    const deadline = new AbortController();
    deadlines.push(deadline);

    return deadline.signal;
  });

  vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
    calls++;

    if (calls === 1) {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => {
            aborted = true;
            reject(new Error("Provider request aborted"));
          },
          { once: true },
        );

        // The first model stalls until its deadline passes.
        deadlines[0]?.abort(new DOMException("The operation timed out", "TimeoutError"));
      });
    }

    return Promise.resolve(
      Response.json({
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: JSON.stringify(listing) },
            finish_reason: "stop",
          },
        ],
      }),
    );
  });

  const res = await POST(
    new NextRequest("http://localhost/api/generate", {
      method: "POST",
      body: JSON.stringify(DEFAULT_BODY),
    }),
  );

  expect(timeout).toHaveBeenCalledWith(18_000);
  assert.equal(aborted, true);
  assert.equal(calls, 2);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { listing, comps: null, remaining: 9 });
});

test("an unsafe session cookie is replaced before setting response cookies", async () => {
  mockProviderEnvironment();
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: JSON.stringify(listing) },
          finish_reason: "stop",
        },
      ],
    }),
  );

  const res = await POST(
    new NextRequest("http://localhost/api/generate", {
      method: "POST",
      body: JSON.stringify(DEFAULT_BODY),
      headers: { Cookie: "sh_session=bad%20session" },
    }),
  );

  assert.equal(res.status, 200);
  const sid = res.cookies.get("sh_session")?.value;
  assert.ok(sid);
  assert.match(sid, /^[A-Za-z0-9_-]{1,128}$/);
  assert.equal(res.cookies.get(`sh_used_${sid}`)?.value, "1");
});

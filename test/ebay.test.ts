import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { getEbayComps } from "@/lib/ebay";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("unconfigured eBay comparisons do not make a request", async () => {
  vi.stubEnv("EBAY_CLIENT_ID", "");
  vi.stubEnv("EBAY_CLIENT_SECRET", "");
  const fetch = vi.spyOn(globalThis, "fetch");
  expect(await getEbayComps("synthetic item")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

test("validated asking prices keep numeric order and ignore invalid amounts", async () => {
  vi.stubEnv("EBAY_CLIENT_ID", "synthetic-id");
  vi.stubEnv("EBAY_CLIENT_SECRET", "synthetic-secret");
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ access_token: "synthetic-token", expires_in: 0 }))
    .mockResolvedValueOnce(
      Response.json({
        itemSummaries: ["30", "10", "50", "20", "40", "bad", "-1"].map((value) => ({
          price: { value },
        })),
      }),
    );
  expect(await getEbayComps("synthetic item")).toEqual({ count: 5, median: 30, p25: 20, p75: 40 });
});

test("malformed comparison responses return no comparisons", async () => {
  vi.stubEnv("EBAY_CLIENT_ID", "synthetic-id");
  vi.stubEnv("EBAY_CLIENT_SECRET", "synthetic-secret");
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ access_token: "synthetic-token", expires_in: 0 }))
    .mockResolvedValueOnce(Response.json({ itemSummaries: "not an array" }));
  expect(await getEbayComps("synthetic item")).toBeNull();
});

for (const [name, response] of [
  ["malformed token", Response.json({ access_token: 123, expires_in: "invalid" })],
  ["HTTP 503", new Response(null, { status: 503 })],
] as const) {
  test(`OAuth failure leaves comparisons absent: ${name}`, async () => {
    vi.stubEnv("EBAY_CLIENT_ID", "synthetic-id");
    vi.stubEnv("EBAY_CLIENT_SECRET", "synthetic-secret");
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response);

    expect(await getEbayComps("synthetic item")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
}

test("concurrent comparisons share token acquisition but search separately", async () => {
  vi.stubEnv("EBAY_CLIENT_ID", "synthetic-id");
  vi.stubEnv("EBAY_CLIENT_SECRET", "synthetic-secret");
  const searches: (string | null)[] = [];

  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    if (input instanceof URL) {
      searches.push(input.searchParams.get("q"));

      return Promise.resolve(Response.json({}));
    }

    return Promise.resolve(Response.json({ access_token: "synthetic-token", expires_in: 0 }));
  });

  await Promise.all([getEbayComps("coat"), getEbayComps("hat")]);
  expect(searches).toEqual(expect.arrayContaining(["coat", "hat"]));
  expect(fetch).toHaveBeenCalledTimes(3);
});

function stubSearch(...values: string[]) {
  vi.stubEnv("EBAY_CLIENT_ID", "synthetic-id");
  vi.stubEnv("EBAY_CLIENT_SECRET", "synthetic-secret");

  return vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ access_token: "synthetic-token", expires_in: 0 }))
    .mockResolvedValueOnce(
      Response.json({ itemSummaries: values.map((value) => ({ price: { value } })) }),
    );
}

test("the median of an even number of asking prices lies between the middle two", async () => {
  stubSearch("10", "10", "10", "99.99", "100", "100");
  expect(await getEbayComps("synthetic item")).toMatchObject({ count: 6, median: 55 });
});

test.each([
  {
    title: `${"vintage ".repeat(10)}denim jacket, size medium`,
    query: `${"vintage ".repeat(10)}denim`,
  },
  { title: `${"vintage ".repeat(11)}x😀 jacket`, query: "vintage ".repeat(11).trim() },
  { title: "x".repeat(120), query: "x".repeat(90) },
])("a long title searches eBay with whole words: $title", async ({ title, query }) => {
  const fetch = stubSearch();
  await getEbayComps(title);
  const url = z.instanceof(URL).parse(fetch.mock.calls[1][0]);
  expect(url.searchParams.get("q")).toBe(query);
});

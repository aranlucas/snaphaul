import { act, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import GeneratorPage from "@/app/app/page";
import { PhotoPreparation, type PreparePhoto } from "@/app/components/photo-preparation";

test("leaving the photo drop zone for a non-DOM target clears its active state", () => {
  render(<GeneratorPage />);
  const sheet = screen.getByText("Choose photos").closest(".contact-sheet");

  expect(sheet).toBeInstanceOf(HTMLElement);

  if (!(sheet instanceof HTMLElement)) {
    throw new TypeError("Missing photo drop zone");
  }

  fireEvent.dragOver(sheet);
  expect(sheet.classList.contains("is-dragging")).toBe(true);
  const leave = createEvent.dragLeave(sheet);
  Object.defineProperty(leave, "relatedTarget", { value: window });
  fireEvent(sheet, leave);
  expect(sheet.classList.contains("is-dragging")).toBe(false);
});

test("moving within the photo drop zone keeps its active state", () => {
  render(<GeneratorPage />);
  const chooser = screen.getByText("Choose photos");
  const sheet = chooser.closest(".contact-sheet");

  if (!(sheet instanceof HTMLElement)) {
    throw new TypeError("Missing photo drop zone");
  }

  fireEvent.dragOver(sheet);
  const leave = createEvent.dragLeave(sheet);
  Object.defineProperty(leave, "relatedTarget", { value: chooser });
  fireEvent(sheet, leave);
  expect(sheet.classList.contains("is-dragging")).toBe(true);
});

const draftFor = {
  ebay: { title: "Blue jacket for eBay", tags: ["jacket"] },
  etsy: {
    title: "Vintage blue jacket for Etsy",
    tags: [
      "vintage denim jackets",
      "vintage denim jacket",
      ...Array.from({ length: 12 }, (_, i) => `tag ${i}`),
    ],
  },
};

const RequestSchema = z.object({ marketplace: z.enum(["ebay", "etsy"]) });

function stubGenerationService(...responses: (Promise<void> | undefined)[]) {
  const requests: string[] = [];

  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    const { marketplace } = RequestSchema.parse(JSON.parse(z.string().parse(init.body)));

    const requestNumber = requests.push(marketplace);

    const ready = responses[requestNumber - 1];

    return Promise.resolve(ready).then(() =>
      Response.json({
        listing: {
          item_identification: "Synthetic item",
          description: `Synthetic ${marketplace} description`,
          item_specifics: [{ name: "Brand", value: "Fixture Brand" }],
          category: "Clothing",
          price_suggested: 20,
          price_range: [15, 25],
          price_reasoning: "Synthetic estimate",
          photo_notes: ["Blue fabric"],
          ...draftFor[marketplace],
        },
        comps: null,
        remaining: 10 - requestNumber,
      }),
    );
  });

  return requests;
}

const jpeg = "data:image/jpeg;base64,/9j/2wBD";

function renderStudio(prepare: PreparePhoto = () => Promise.resolve(jpeg)) {
  const { container } = render(
    <PhotoPreparation value={prepare}>
      <GeneratorPage />
    </PhotoPreparation>,
  );

  const input = container.querySelector('input[type="file"]');

  if (!(input instanceof HTMLInputElement)) {
    throw new TypeError("Missing photo input");
  }

  return (...names: string[]) =>
    fireEvent.change(input, {
      target: { files: names.map((name) => new File(["synthetic"], name, { type: "image/png" })) },
    });
}

async function generateEditedEbayThenEtsyDraft() {
  renderStudio()("item.png");
  await screen.findByText("1 photo added.");
  fireEvent.click(screen.getByRole("button", { name: "Generate my listing" }));
  await screen.findByRole("heading", { name: "eBay draft" });
  fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "My edited eBay title" } });
  fireEvent.click(screen.getByRole("button", { name: "Etsy" }));
  await screen.findByRole("heading", { name: "Etsy draft" });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("a new marketplace draft keeps the edited draft it replaced and can swap back without a request", async () => {
  const requests = stubGenerationService();
  await generateEditedEbayThenEtsyDraft();

  expect(screen.getByLabelText(/^Title/)).toHaveProperty("value", draftFor.etsy.title);
  expect(
    screen.getByText("The eBay draft you had before, with your edits, is kept on this page."),
  ).toBeDefined();

  fireEvent.click(screen.getByRole("button", { name: "Restore previous draft" }));

  expect(screen.getByRole("heading", { name: "eBay draft" })).toBeDefined();
  expect(screen.getByLabelText(/^Title/)).toHaveProperty("value", "My edited eBay title");
  expect(screen.getByRole("radio", { name: "eBay" })).toHaveProperty("checked", true);
  expect(screen.queryByText(/Your source changed/)).toBeNull();
  expect(screen.getByText("The Etsy draft you had before is kept on this page.")).toBeDefined();

  fireEvent.click(screen.getByRole("button", { name: "Restore previous draft" }));

  expect(screen.getByRole("heading", { name: "Etsy draft" })).toBeDefined();
  expect(screen.getByLabelText(/^Title/)).toHaveProperty("value", draftFor.etsy.title);
  expect(requests).toEqual(["ebay", "etsy"]);
});

test("clearing an upload drops its pending photos and keeps the next batch busy", async () => {
  const oldPhoto = Promise.withResolvers<string>();
  const newPhoto = Promise.withResolvers<string>();

  const prepare = vi
    .fn<PreparePhoto>()
    .mockReturnValueOnce(oldPhoto.promise)
    .mockReturnValueOnce(newPhoto.promise);

  const select = renderStudio(prepare);
  select("first.png", "second.png");
  expect(prepare).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "New item" }));
  select("replacement.png");
  await act(async () => {
    oldPhoto.resolve(jpeg);
    await oldPhoto.promise;
  });
  expect(prepare.mock.calls.map(([file]) => file.name)).toEqual(["first.png", "replacement.png"]);
  expect(
    screen.getByText("Preparing your photos. You can clear the studio to stop."),
  ).toBeDefined();
  await act(async () => {
    newPhoto.resolve(jpeg);
    await newPhoto.promise;
  });
  expect(screen.getByText("1 photo added.")).toBeDefined();
  expect(screen.getByAltText("View 1: replacement.png")).toBeDefined();
});

test("a canceled generation cannot exhaust the allowance or finish its replacement", async () => {
  const oldRequest = Promise.withResolvers<Response>();
  const newRequest = Promise.withResolvers<Response>();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockReturnValueOnce(oldRequest.promise).mockReturnValueOnce(newRequest.promise),
  );
  renderStudio()("item.png");
  await screen.findByText("1 photo added.");
  fireEvent.click(screen.getByRole("button", { name: "Generate my listing" }));
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Generate my listing" }));
  await act(async () => {
    oldRequest.resolve(Response.json({ error: "Old quota error" }, { status: 429 }));
    await oldRequest.promise;
  });
  expect(screen.getByRole("region", { name: "Listing draft" }).getAttribute("aria-busy")).toBe(
    "true",
  );
  expect(screen.queryByRole("alert")).toBeNull();
  await act(async () => {
    newRequest.reject(new TypeError("Failed to fetch"));
    await Promise.allSettled([newRequest.promise]);
  });
  expect(screen.getByRole("alert").textContent).toContain(
    "Couldn’t reach the service. Check your connection and try again.",
  );
  expect(screen.getByRole("button", { name: "Try again" })).toHaveProperty("disabled", false);
});

// Vercel's own 413 and 504 pages are text, so they can't carry the route's JSON error.
test.each([
  {
    page: "Vercel's 413 text page",
    response: new Response("Request Entity Too Large\n\nFUNCTION_PAYLOAD_TOO_LARGE\n", {
      status: 413,
    }),
    message: "These photos are too large to send together. Remove one and try again.",
  },
  {
    page: "Vercel's 504 text page",
    response: new Response(
      "An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT\n",
      { status: 504 },
    ),
    message: "Generating took too long. Try again.",
  },
  {
    page: "the route's own JSON 413",
    response: Response.json({ error: "Request is too large" }, { status: 413 }),
    message: "Request is too large",
  },
])("$page tells the seller what went wrong and offers a retry", async ({ response, message }) => {
  vi.stubGlobal("fetch", () => Promise.resolve(response));
  renderStudio()("item.png");
  await screen.findByText("1 photo added.");
  fireEvent.click(screen.getByRole("button", { name: "Generate my listing" }));

  const alert = await screen.findByRole("alert");

  expect(alert.textContent).toContain(message);
  expect(alert.textContent).not.toMatch(/JSON|Unexpected token/);
  expect(screen.getByRole("button", { name: "Try again" })).toHaveProperty("disabled", false);
});

test("a late success after New item cannot overwrite the replacement draft or its allowance", async () => {
  const firstResponse = Promise.withResolvers<void>();
  const requests = stubGenerationService(firstResponse.promise);

  const select = renderStudio((file) =>
    Promise.resolve(file.name === "original.png" ? jpeg : "data:image/jpeg;base64,/9j/2wBE"),
  );

  select("original.png");
  await screen.findByText("1 photo added.");
  fireEvent.click(screen.getByRole("button", { name: "Generate my listing" }));
  await screen.findByRole("button", { name: "Cancel" });
  fireEvent.click(screen.getByRole("button", { name: "New item" }));
  select("replacement.png");
  await screen.findByAltText("View 1: replacement.png");
  fireEvent.click(screen.getByRole("button", { name: "Generate my listing" }));
  fireEvent.change(await screen.findByLabelText(/^Title/), {
    target: { value: "Edited replacement" },
  });
  expect(requests).toEqual(["ebay", "ebay"]);

  await act(async () => {
    firstResponse.resolve();
    await firstResponse.promise;
  });

  expect(screen.getByLabelText(/^Title/)).toHaveProperty("value", "Edited replacement");
  expect(screen.getByText("8 of 10 generations left")).toBeDefined();
});

test("a timed-out generation cannot replace edits, and a retry keeps them restorable", async () => {
  const late = Promise.withResolvers<void>();
  const requests = stubGenerationService(undefined, late.promise);
  renderStudio()("item.png");
  await screen.findByText("1 photo added.");
  fireEvent.click(screen.getByRole("button", { name: "Generate my listing" }));
  fireEvent.change(await screen.findByLabelText(/^Title/), { target: { value: "Edited jacket" } });

  vi.useFakeTimers();

  try {
    fireEvent.click(screen.getByRole("button", { name: "Etsy" }));
    act(() => {
      vi.advanceTimersByTime(90_000);
    });
    expect(screen.getByRole("button", { name: "Try again" })).toHaveProperty("disabled", false);
  } finally {
    vi.useRealTimers();
  }

  await act(async () => {
    late.resolve();
    await late.promise;
  });
  expect(screen.getByLabelText(/^Title/)).toHaveProperty("value", "Edited jacket");
  expect(screen.getByText("9 of 10 generations left")).toBeDefined();
  expect(screen.getByRole("alert").textContent).toContain("took too long");

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("heading", { name: "Etsy draft" });
  expect(requests).toEqual(["ebay", "etsy", "etsy"]);
  expect(screen.getByText("7 of 10 generations left")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Restore previous draft" }));
  expect(screen.getByLabelText(/^Title/)).toHaveProperty("value", "Edited jacket");
});

test("a late response cannot end the retry that replaced it", async () => {
  const late = Promise.withResolvers<void>();
  const retry = Promise.withResolvers<void>();
  const requests = stubGenerationService(late.promise, retry.promise);
  renderStudio()("item.png");
  await screen.findByText("1 photo added.");
  vi.useFakeTimers();

  try {
    fireEvent.click(screen.getByRole("button", { name: "Generate my listing" }));
    act(() => {
      vi.advanceTimersByTime(90_000);
    });
  } finally {
    vi.useRealTimers();
  }

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await act(async () => {
    late.resolve();
    await late.promise;
  });
  expect(requests).toEqual(["ebay", "ebay"]);
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDefined();
  expect(screen.queryByText("9 of 10 generations left")).toBeNull();
  expect(screen.queryByLabelText(/^Title/)).toBeNull();

  retry.resolve();
  await screen.findByLabelText(/^Title/);
  expect(screen.getByText("8 of 10 generations left")).toBeDefined();
});

test("Etsy flags excess tags and long phrases until the seller removes them", async () => {
  stubGenerationService();
  await generateEditedEbayThenEtsyDraft();
  expect(screen.getByText("14 / 13 tags · Over the Etsy limit")).toBeDefined();
  expect(screen.getByText("vintage denim jackets · Over 20 characters")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Remove tag vintage denim jackets" }));
  expect(screen.getByText("13 / 13 tags")).toBeDefined();
  expect(screen.getByText("vintage denim jacket")).toBeDefined();
  expect(screen.queryByText(/Over 20 characters/)).toBeNull();
});

test("the chosen marketplace stays selected while its draft generates", async () => {
  const response = Promise.withResolvers<void>();
  stubGenerationService(response.promise);
  renderStudio()("item.png");
  await screen.findByText("1 photo added.");
  fireEvent.click(screen.getByRole("radio", { name: "Etsy" }));
  fireEvent.click(screen.getByRole("button", { name: "Generate my listing" }));
  await screen.findByRole("button", { name: "Cancel" });
  expect(screen.getByRole("radio", { name: "Etsy" })).toHaveProperty("checked", true);
  response.resolve();
  await screen.findByRole("heading", { name: "Etsy draft" });
  expect(screen.getByRole("radio", { name: "Etsy" })).toHaveProperty("checked", true);
});

function pasteInto(target: Element, types: Record<string, File | string>) {
  const items = Object.entries(types).map(([type, value]) => ({
    kind: value instanceof File ? "file" : "string",
    type,
    getAsFile: () => (value instanceof File ? value : null),
  }));

  // fireEvent returns false when the page cancels the browser's own paste.
  return fireEvent.paste(target, { clipboardData: { items } });
}

const screenshot = new File(["synthetic"], "image.png", { type: "image/png" });

// Spreadsheets and word processors put a picture of the selection beside its text.
test("pasting copied cells into a field pastes their text, not a picture of them", () => {
  const prepare = vi.fn<PreparePhoto>().mockResolvedValue(jpeg);
  renderStudio(prepare);

  const cells = { "text/plain": "Waist 32 in", "text/html": "<td>", "image/png": screenshot };

  expect(pasteInto(screen.getByLabelText("Size / measurements"), cells)).toBe(true);
  expect(prepare).not.toHaveBeenCalled();
});

test("pasting an image adds a photo, even from inside a field", async () => {
  renderStudio();

  const image = { "text/html": "<img>", "image/png": screenshot };

  expect(pasteInto(screen.getByLabelText("Brand"), image)).toBe(false);
  await screen.findByText("1 photo added.");
  pasteInto(document.body, { "text/plain": "caption", "image/png": screenshot });
  await screen.findByText("2 photos added.");
  // A file copied from a file manager carries its name as text.
  pasteInto(screen.getByLabelText("Brand"), { "text/plain": "image.png", "image/png": screenshot });
  await screen.findByText("3 photos added.");
});

test("prices with cents show and copy both decimal places", async () => {
  const listing = {
    item_identification: "Synthetic item",
    title: "Blue jacket",
    description: "Synthetic description",
    item_specifics: [],
    tags: [],
    category: "Clothing",
    price_suggested: 24.5,
    price_range: [20, 29.9],
    price_reasoning: "Synthetic estimate",
    photo_notes: [],
  };

  const comps = { count: 6, median: 27.5, p25: 19.99, p75: 30 };
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ listing, comps })));
  renderStudio()("item.png");
  await screen.findByText("1 photo added.");
  fireEvent.click(screen.getByRole("button", { name: "Generate my listing" }));
  fireEvent.click(await screen.findByRole("button", { name: "Copy price" }));
  await screen.findByText("Price copied.");

  expect(writeText).toHaveBeenCalledWith("$24.50");
  expect(screen.getByText("Range $20–$29.90")).toBeDefined();
  expect(screen.getByText(/ask a median of \$27\.50 \(\$19\.99–\$30\)/)).toBeDefined();
});

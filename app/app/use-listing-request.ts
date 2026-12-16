import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { GenerationResponseSchema } from "@/lib/listing-contract";
import type { Marketplace, SellerDetails } from "@/lib/marketplaces";

const GenerationErrorSchema = z.object({ error: z.string().optional() });

const FAILED = "Couldn’t generate a draft. Try again.";

const OFFLINE = "Couldn’t reach the service. Check your connection and try again.";

// Vercel answers these itself, with a text page instead of the route's JSON:
// bodies over its request limit, and functions that run past maxDuration.
const PLATFORM_FAILURES = new Map([
  [413, "These photos are too large to send together. Remove one and try again."],
  [504, "Generating took too long. Try again."],
]);

/** A failure whose message is written for the seller, unlike parser or network errors. */
class ListingRequestError extends Error {}

type Generation = z.infer<typeof GenerationResponseSchema>;

type GenerationInput = SellerDetails & { marketplace: Marketplace; images: string[] };

type RequestStatus = { phase: "idle" | "pending" } | { phase: "failed"; message: string };

async function postListingRequest(input: GenerationInput, signal: AbortSignal) {
  try {
    return await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify(input),
    });
  } catch {
    throw new ListingRequestError(OFFLINE);
  }
}

export function useListingRequest() {
  const [remaining, setRemaining] = useState<number | null>(null);
  const [status, setStatus] = useState<RequestStatus>({ phase: "idle" });
  const requestRef = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      requestRef.current?.abort();
      requestRef.current = null;
    },
    [],
  );

  function abort() {
    requestRef.current?.abort();
    requestRef.current = null;
    setStatus({ phase: "idle" });
  }

  function setError(message: string) {
    setStatus({ phase: "failed", message });
  }

  async function run(input: GenerationInput, onSuccess: (data: Generation) => void) {
    const controller = new AbortController();
    requestRef.current = controller;
    setStatus({ phase: "pending" });
    let outcome: RequestStatus = { phase: "idle" };

    const timeout = setTimeout(() => {
      if (requestRef.current !== controller) {
        return;
      }

      requestRef.current = null;
      controller.abort();
      setError(
        "This request took too long. You can try again. The earlier request may still finish.",
      );
    }, 90000);

    try {
      const res = await postListingRequest(input, controller.signal);
      const response: unknown = await res.json().catch(() => null);

      if (requestRef.current !== controller) {
        return;
      }

      if (!res.ok) {
        if (res.status === 429) {
          setRemaining(0);
        }

        const failure = GenerationErrorSchema.safeParse(response);
        throw new ListingRequestError(
          failure.success && failure.data.error
            ? failure.data.error
            : (PLATFORM_FAILURES.get(res.status) ?? FAILED),
        );
      }

      const parsed = GenerationResponseSchema.safeParse(response);

      if (!parsed.success) {
        throw new ListingRequestError("The response was incomplete. Try again.");
      }

      const data = parsed.data;

      if (data.remaining !== undefined) {
        setRemaining(data.remaining);
      }

      onSuccess(data);
    } catch (e) {
      if (requestRef.current !== controller) {
        return;
      }

      outcome = { phase: "failed", message: e instanceof ListingRequestError ? e.message : FAILED };
    } finally {
      clearTimeout(timeout);

      if (requestRef.current === controller) {
        requestRef.current = null;
        setStatus(outcome);
      }
    }
  }

  return {
    remaining,
    requestRef,
    loading: status.phase === "pending",
    error: status.phase === "failed" ? status.message : "",
    setError,
    abort,
    run,
  };
}

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { GenerationResponseSchema } from "@/lib/listing-contract";
import type { Marketplace, SellerDetails } from "@/lib/marketplaces";

const GenerationErrorSchema = z.object({ error: z.string().optional() });

type Generation = z.infer<typeof GenerationResponseSchema>;

type GenerationInput = SellerDetails & { marketplace: Marketplace; images: string[] };

type RequestStatus = { phase: "idle" | "pending" } | { phase: "failed"; message: string };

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
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(input),
      });

      const response: unknown = await res.json();

      if (requestRef.current !== controller) {
        return;
      }

      if (!res.ok) {
        if (res.status === 429) {
          setRemaining(0);
        }

        const failure = GenerationErrorSchema.safeParse(response);
        throw new Error(
          failure.success && failure.data.error
            ? failure.data.error
            : "Couldn’t generate a draft. Try again.",
        );
      }

      const parsed = GenerationResponseSchema.safeParse(response);

      if (!parsed.success) {
        throw new Error("The response was incomplete. Try again.");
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

      outcome = {
        phase: "failed",
        message:
          e instanceof Error
            ? e.message
            : "Couldn’t reach the service. Check your connection and try again.",
      };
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

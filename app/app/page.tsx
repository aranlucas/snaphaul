"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useListingRequest } from "./use-listing-request";
import { MARKETPLACE_CONFIG, type Marketplace } from "@/lib/marketplaces";
import { Brand, Footer, Icon } from "../components/studio-ui";
import { DraftEditor, type Draft } from "./draft-editor";
import { GenerationActions } from "./generation-actions";
import { PhotoInput } from "./photo-input";
import { SellerFields } from "./seller-fields";
import { usePhotoUpload } from "./use-photo-upload";
import { useCopyFeedback } from "./use-copy-feedback";

const EMPTY_DETAILS = {
  brand: "",
  condition: "",
  size: "",
  flaws: "",
  originalPrice: "",
  notes: "",
};

export default function GeneratorPage() {
  const [marketplace, setMarketplace] = useState<Marketplace>("ebay");
  const [details, setDetails] = useState(EMPTY_DETAILS);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [previousDraft, setPreviousDraft] = useState<Draft | null>(null);
  const { remaining, requestRef, loading, error, setError, abort, run } = useListingRequest();
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const resultsRef = useRef<HTMLElement>(null);
  const revisionRef = useRef(0);
  const clipboard = useCopyFeedback();
  const upload = usePhotoUpload(requestRef, changed, () => setNotice(""));
  const { photos, photosRef, uploading } = upload;

  function changed() {
    revisionRef.current++;
    setRevision(revisionRef.current);
  }

  function cancel() {
    abort();
    setNotice("Stopped waiting. A request already sent may still finish and use a generation.");
  }

  function reset() {
    clipboard.clear();
    abort();
    upload.clear();
    setDetails(EMPTY_DETAILS);
    setMarketplace("ebay");
    setDraft(null);
    setPreviousDraft(null);
    setNotice("Studio cleared. Ready for your next item.");
  }

  async function generate(target?: Marketplace) {
    if (
      !photosRef.current.length ||
      requestRef.current ||
      upload.activeBatch.current ||
      remaining === 0
    ) {
      return;
    }

    const mp = target ?? marketplace;

    if (target && target !== marketplace) {
      setMarketplace(target);
    }

    const sourceRevision = revisionRef.current;
    clipboard.clear();
    setNotice("");
    await run(
      {
        marketplace: mp,
        images: photosRef.current.map((p) => p.src),
        ...Object.fromEntries(Object.entries(details).filter(([, value]) => value.trim())),
      },
      (data) => {
        setPreviousDraft(draft);
        setDraft({
          listing: data.listing,
          marketplace: mp,
          comps: data.comps ?? null,
          edited: false,
          revision: sourceRevision,
        });
        requestAnimationFrame(() => {
          if (!resultsRef.current || requestRef.current !== null) {
            return;
          }

          resultsRef.current?.focus({ preventScroll: true });

          if (window.matchMedia("(max-width: 1023px)").matches) {
            resultsRef.current?.scrollIntoView({
              behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "auto"
                : "smooth",
              block: "start",
            });
          }
        });
      },
    );
  }

  function restorePreviousDraft() {
    if (!previousDraft || !draft || requestRef.current) {
      return;
    }

    clipboard.clear();
    setPreviousDraft(draft);
    setDraft(previousDraft);
    setMarketplace(previousDraft.marketplace);
  }

  const busy = loading || uploading;
  const canGenerate = Boolean(photos.length) && !busy && remaining !== 0;

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to studio
      </a>
      <header className="site-header wrap">
        <Brand />
        <nav aria-label="Main">
          <Link className="nav-link" href="/#workflow">
            How it works
          </Link>
          <span className="allowance">
            {remaining === null
              ? "10 free generations / session"
              : `${remaining} of 10 generations left`}
          </span>
        </nav>
      </header>
      <main id="main" className="studio wrap">
        <div className="studio-intro">
          <div>
            <h1>Your listing studio.</h1>
            <p>Start with the item. Leave with a draft you can make your own.</p>
          </div>
          <button
            type="button"
            className="button button-outline"
            onClick={reset}
            disabled={!photos.length && !draft && !busy && !Object.values(details).some(Boolean)}
          >
            <Icon name="refresh" />
            New item
          </button>
        </div>
        <div className="studio-grid">
          <form
            className="source-panel"
            // Not a form action: React resets the form after one, which puts the
            // marketplace radios back on their first choice while the draft generates.
            onSubmit={(event) => {
              event.preventDefault();
              generate().catch(() => setError("Couldn’t generate a draft. Try again."));
            }}
          >
            <PhotoInput upload={upload} busy={busy} />
            <SellerFields
              busy={busy}
              marketplace={marketplace}
              setMarketplace={setMarketplace}
              details={details}
              onDetailChange={(key, value) => {
                setDetails((prev) => ({ ...prev, [key]: value }));
                changed();
              }}
            />
            <GenerationActions
              hasPhotos={photos.length > 0}
              hasDraft={draft !== null}
              hasAllowance={remaining !== 0}
              canGenerate={canGenerate}
              uploading={uploading}
              loading={loading}
              error={error}
              notice={notice}
              generate={generate}
              cancel={cancel}
            />
          </form>
          <section
            className="draft-panel"
            ref={resultsRef}
            tabIndex={-1}
            aria-label="Listing draft"
            aria-busy={loading}
          >
            {loading && (
              <div className="generation-status" role="status">
                <span className="waiting-mark" aria-hidden="true" />
                <div>
                  <h2>Making room for the words.</h2>
                  <p>
                    Generating a {MARKETPLACE_CONFIG[marketplace].name} draft from your photos. Wait
                    times vary.
                  </p>
                  <p className="fine">You can cancel waiting without clearing your item.</p>
                </div>
              </div>
            )}
            {!draft && !loading && (
              <div className="draft-empty">
                <h2>
                  A good draft starts
                  <br />
                  with a good view.
                </h2>
                <ul>
                  <li>
                    <span>Front & back</span>
                    <p>Show the whole item in clear light.</p>
                  </li>
                  <li>
                    <span>The small print</span>
                    <p>Include a readable brand or size label.</p>
                  </li>
                  <li>
                    <span>The honest details</span>
                    <p>Get close to flaws, texture and wear.</p>
                  </li>
                </ul>
                <p>Your title, description, specifics and price guidance will appear here.</p>
                <Link className="text-link" href="/#example">
                  See a sample transformation <Icon name="arrow" />
                </Link>
              </div>
            )}
            {draft && (
              <DraftEditor
                draft={draft}
                previousDraft={previousDraft}
                loading={loading}
                stale={revision !== draft.revision || marketplace !== draft.marketplace}
                canGenerate={canGenerate}
                clipboard={clipboard}
                generate={generate}
                restorePreviousDraft={restorePreviousDraft}
                onEdit={(listing) => setDraft({ ...draft, listing, edited: true })}
              />
            )}
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}

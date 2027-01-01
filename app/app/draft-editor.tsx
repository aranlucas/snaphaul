import { keyedValues } from "@/lib/listing-keys";
import { MARKETPLACE_CONFIG, MARKETPLACES, type Marketplace } from "@/lib/marketplaces";
import type { Listing, Comps } from "@/lib/listing-contract";
import { Icon } from "../components/studio-ui";
import type { useCopyFeedback } from "./use-copy-feedback";

// A replaced draft stays restorable so regeneration never silently discards edits.
export type Draft = {
  listing: Listing;
  marketplace: Marketplace;
  comps: Comps | null;
  revision: number;
  edited: boolean;
};

function usd(amount: number) {
  return `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

function fullListingText(l: Listing) {
  return `${l.title}\n\n${l.description}\n\nItem specifics:\n${l.item_specifics.map((s) => `${s.name}: ${s.value}`).join("\n")}\n\nCategory: ${l.category}\nTags: ${l.tags.join(", ")}\nSuggested price: ${usd(l.price_suggested)} (range ${usd(l.price_range[0])}–${usd(l.price_range[1])})`;
}

type DraftEditorProps = {
  draft: Draft;
  previousDraft: Draft | null;
  loading: boolean;
  stale: boolean;
  canGenerate: boolean;
  clipboard: ReturnType<typeof useCopyFeedback>;
  onEdit: (listing: Listing) => void;
  restorePreviousDraft: () => void;
  generate: (target: Marketplace) => Promise<void>;
};

export function DraftEditor({
  draft,
  previousDraft,
  loading,
  stale,
  canGenerate,
  clipboard,
  onEdit,
  restorePreviousDraft,
  generate,
}: DraftEditorProps) {
  const { listing, marketplace: listingFor, comps } = draft;
  const { copy, copied, copyNotice } = clipboard;
  const { titleLimit, tagLimit, name } = MARKETPLACE_CONFIG[listingFor];
  const overCount = tagLimit?.count !== undefined && listing.tags.length > tagLimit.count;

  function copyButton(label: string, text: string) {
    return (
      <button
        type="button"
        className="button button-small button-outline"
        disabled={loading}
        onClick={() => {
          copy(label, text).catch(reportError);
        }}
      >
        <Icon name={copied === label ? "check" : "copy"} />
        {copied === label ? "Copied" : `Copy ${label.toLowerCase()}`}
      </button>
    );
  }

  return (
    <div className="listing-editor">
      <div className="editor-heading">
        <div>
          <h2>{name} draft</h2>
          <p>Ready for your final say.</p>
        </div>
        {copyButton("Full listing", fullListingText(listing))}
      </div>
      <p className="review-note">
        Review every claim before publishing. This draft stays in this page only.
      </p>
      {stale && (
        <p className="feedback">
          Your source changed. This draft uses the earlier photos and details; generate again to
          update it.
        </p>
      )}
      {previousDraft && (
        <div className="feedback">
          <p>
            <output>
              {`The ${MARKETPLACE_CONFIG[previousDraft.marketplace].name} draft you had before${previousDraft.edited ? ", with your edits," : ""} is kept on this page.`}
            </output>
          </p>
          <button
            type="button"
            className="text-button"
            disabled={loading}
            onClick={restorePreviousDraft}
          >
            Restore previous draft
          </button>
        </div>
      )}
      <output className="copy-feedback" aria-live="polite">
        {copyNotice}
      </output>
      <div className="editor-section">
        <div className="editor-label">
          <label htmlFor="listing-title">
            Title <span>Editable</span>
          </label>
          {copyButton("Title", listing.title)}
        </div>
        <textarea
          id="listing-title"
          className="title-input"
          rows={2}
          value={listing.title}
          disabled={loading}
          onChange={(e) => onEdit({ ...listing, title: e.target.value })}
        />
        <p className={`fine ${listing.title.length > titleLimit ? "limit-warning" : ""}`}>
          {listing.title.length} / {titleLimit} characters ·{" "}
          {listing.title.length > titleLimit
            ? "Over the marketplace limit — shorten before publishing."
            : "Within the marketplace limit."}
        </p>
      </div>
      <div className="editor-section">
        <div className="editor-label">
          <label htmlFor="listing-description">
            Description <span>Editable</span>
          </label>
          {copyButton("Description", listing.description)}
        </div>
        <textarea
          id="listing-description"
          className="description-input"
          rows={8}
          value={listing.description}
          disabled={loading}
          onChange={(e) => onEdit({ ...listing, description: e.target.value })}
        />
      </div>
      <div className="editor-section">
        <div className="editor-label">
          <h3>Item specifics</h3>
          {copyButton(
            "Specifics",
            listing.item_specifics.map((s) => `${s.name}: ${s.value}`).join("\n"),
          )}
        </div>
        <dl className="specifics">
          {keyedValues(listing.item_specifics, (specific) =>
            JSON.stringify([specific.name, specific.value]),
          ).map(({ key, value: s }) => (
            <div key={key}>
              <dt>{s.name}</dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </dl>
        <p className="category">
          <span>Suggested category</span>
          {listing.category}
        </p>
      </div>
      <div className="editor-section">
        <div className="editor-label">
          <h3>Tags & keywords</h3>
          {copyButton("Tags", listing.tags.join(", "))}
        </div>
        {tagLimit?.count !== undefined && (
          <p className={overCount ? "fine limit-warning" : "fine"}>
            {listing.tags.length} / {tagLimit.count} tags
            {overCount && ` · Over the ${name} limit`}
          </p>
        )}
        <ul className="tag-list">
          {keyedValues(listing.tags, (tag) => tag).map(({ key, value }, index) => {
            const tooLong = tagLimit?.length !== undefined && value.length > tagLimit.length;

            return (
              <li key={key}>
                <span className={tooLong ? "limit-warning" : undefined}>
                  {value}
                  {tooLong && ` · Over ${String(tagLimit.length)} characters`}
                </span>
                {tagLimit && (
                  <button
                    type="button"
                    className="ms-1 size-6 cursor-pointer rounded hover:underline"
                    disabled={loading}
                    aria-label={`Remove tag ${value}`}
                    onClick={() =>
                      onEdit({ ...listing, tags: listing.tags.filter((_, i) => i !== index) })
                    }
                  >
                    ×
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <aside className="price-guidance">
        <div className="editor-label">
          <h3>Suggested price · USD</h3>
          {copyButton("Price", usd(listing.price_suggested))}
        </div>
        <div className="price-line">
          <strong>{usd(listing.price_suggested)}</strong>
          <span>
            Range {usd(listing.price_range[0])}–{usd(listing.price_range[1])}
          </span>
        </div>
        <p>{listing.price_reasoning}</p>
        {comps && (
          <p className="comps-note">
            {comps.count} live eBay listings ask a median of {usd(comps.median)} ({usd(comps.p25)}–
            {usd(comps.p75)}). Asking prices aren’t sold prices.
          </p>
        )}
        <p className="fine">
          A suggestion, not a valuation. Check comparable items before setting your price.
        </p>
      </aside>
      <details className="observations">
        <summary>What the AI noticed</summary>
        <p>{listing.item_identification}</p>
        <ul>
          {keyedValues(listing.photo_notes, (note) => note).map(({ key, value }) => (
            <li key={key}>{value}</li>
          ))}
        </ul>
      </details>
      <div className="rework">
        <h3>Try another marketplace</h3>
        <p>Creates a new draft. You can restore this one afterward.</p>
        <div>
          {MARKETPLACES.filter((mp) => mp !== listingFor).map((mp) => (
            <button
              type="button"
              className="button button-outline"
              key={mp}
              disabled={!canGenerate}
              onClick={() => {
                generate(mp).catch(reportError);
              }}
            >
              {MARKETPLACE_CONFIG[mp].name}
              <Icon name="arrow" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

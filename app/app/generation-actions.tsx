import Link from "next/link";
import { Icon } from "../components/studio-ui";

type GenerationActionsProps = {
  hasPhotos: boolean;
  hasDraft: boolean;
  hasAllowance: boolean;
  canGenerate: boolean;
  uploading: boolean;
  loading: boolean;
  error: string;
  notice: string;
  generate: () => Promise<void>;
  cancel: () => void;
};

export function GenerationActions({
  hasPhotos,
  hasDraft,
  hasAllowance,
  canGenerate,
  uploading,
  loading,
  error,
  notice,
  generate,
  cancel,
}: GenerationActionsProps) {
  const busy = uploading || loading;

  return (
    <>
      <div className="generate-actions">
        <button
          type="submit"
          className="button button-green generate-button"
          disabled={!canGenerate}
        >
          {loading
            ? "Generating your draft…"
            : uploading
              ? "Preparing photos…"
              : hasDraft
                ? "Generate a new draft"
                : "Generate my listing"}
          <Icon name="arrow" />
        </button>
        {loading && (
          <button type="button" className="button button-outline" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
      {!hasPhotos && <p className="fine">Add at least one photo to get started.</p>}
      {hasDraft && (
        <p className="fine">A new draft keeps this one on the page so you can restore it.</p>
      )}
      {error && (
        <div className="feedback feedback-error" role="alert">
          <p>{error}</p>
          {hasAllowance && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => {
                generate().catch(reportError);
              }}
            >
              Try again
            </button>
          )}
        </div>
      )}
      {notice && <output className="feedback">{notice}</output>}
      <p className="privacy-note">
        Photos and details go through ZeroRouter, Snaphaul’s AI gateway, to an AI provider to make
        your draft. The gateway saves them for about 14 days, and the provider may keep them too.{" "}
        <Link href="/privacy">Privacy</Link>
      </p>
      <p className="fine quota-note">
        The free allowance is based on browser cookies, can reset, and isn’t a per-person quota.
        Another draft uses another generation.
      </p>
    </>
  );
}

import Image from "next/image";
import { IMAGE_MEDIA_TYPES, MAX_PHOTOS } from "@/lib/listing-contract";
import { Icon } from "../components/studio-ui";
import type { usePhotoUpload } from "./use-photo-upload";

type PhotoInputProps = {
  upload: ReturnType<typeof usePhotoUpload>;
  busy: boolean;
};

export function PhotoInput({ upload, busy }: PhotoInputProps) {
  const {
    photos,
    fileRef,
    uploading,
    uploadError,
    dragActive,
    setDragActive,
    addFiles,
    removePhoto,
  } = upload;

  return (
    <>
      <fieldset disabled={busy}>
        <legend className="section-heading">
          <span>Your photos</span>
          <span className="count">{photos.length} / 5</span>
        </legend>
        <div
          className={`contact-sheet ${dragActive ? "is-dragging" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();

            if (!busy) {
              setDragActive(true);
            }
          }}
          onDragLeave={(e) => {
            if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) {
              setDragActive(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            addFiles(Array.from(e.dataTransfer.files));
          }}
        >
          {photos.length ? (
            <div className="photo-grid">
              {photos.map((photo, i) => (
                <figure className="photo-frame" key={photo.id}>
                  {/* Data URLs are already compressed locally; an image optimizer cannot fetch them. */}
                  <div className="photo-preview">
                    <Image
                      src={photo.src}
                      alt={`View ${i + 1}: ${photo.name}`}
                      fill
                      unoptimized
                      sizes="(max-width: 1023px) 100vw, 50vw"
                    />
                  </div>
                  <figcaption>
                    <span>{String(i + 1).padStart(2, "0")}</span>
                    <span>{i === 0 ? "Main view" : "Detail view"}</span>
                  </figcaption>
                  <button
                    className="photo-remove"
                    type="button"
                    aria-label={`Remove photo ${i + 1}`}
                    onClick={() => removePhoto(photo.id)}
                  >
                    <Icon name="close" />
                  </button>
                </figure>
              ))}
            </div>
          ) : (
            <div className="upload-empty">
              <Icon name="camera" />
              <h2>
                Let the photos
                <br />
                do the talking.
              </h2>
              <p>
                Drop your item photos here,
                <br />
                or choose them below.
              </p>
            </div>
          )}
          <label
            className={`upload-button button ${busy || photos.length === MAX_PHOTOS ? "is-disabled" : ""}`}
          >
            <Icon name="plus" />
            {uploading ? "Preparing photos…" : photos.length ? "Add another view" : "Choose photos"}
            <input
              ref={fileRef}
              type="file"
              accept={IMAGE_MEDIA_TYPES.join(",")}
              multiple
              disabled={busy || photos.length === MAX_PHOTOS}
              onChange={(e) => {
                addFiles(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </label>
          <p className="upload-hint">
            JPEG, PNG, WebP or GIF · Up to 20 MB each
            <br />
            You can also paste images from your clipboard.
          </p>
        </div>
      </fieldset>
      <output className="upload-feedback">
        {uploading
          ? "Preparing your photos. You can clear the studio to stop."
          : `${photos.length} photo${photos.length === 1 ? "" : "s"} added.`}
      </output>
      {uploadError && (
        <p className="feedback feedback-error" role="alert">
          {uploadError}
        </p>
      )}
    </>
  );
}

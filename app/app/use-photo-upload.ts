import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import { IMAGE_MEDIA_TYPES, MAX_PHOTOS } from "@/lib/listing-contract";
import { PhotoPreparation, type PreparePhoto } from "../components/photo-preparation";

type Photo = { id: number; src: string; name: string };

const MAX_FILE_BYTES = 20 * 1024 * 1024;

// An async generator starts the next compression only when the consumer asks for it.
// Breaking out after a reset leaves the remaining files untouched.
async function* prepareBatch(files: File[], slots: number, prepare: PreparePhoto) {
  for (const file of files) {
    if (!IMAGE_MEDIA_TYPES.includes(file.type)) {
      yield { error: `${file.name}: use JPEG, PNG, WebP or GIF.` };
      continue;
    }

    if (file.size > MAX_FILE_BYTES) {
      yield { error: `${file.name}: exceeds 20 MB. Choose a smaller image.` };
      continue;
    }

    if (slots === 0) {
      yield { error: "You can add up to 5 photos. Remove one to make room." };

      return;
    }

    try {
      yield prepare(file).then((src) => ({ src, name: file.name }));
      slots--;
    } catch {
      yield { error: `${file.name}: couldn’t read this photo. Try another image.` };
    }
  }
}

/** Spreadsheets and word processors copy text together with a picture of it. */
function pastesText({ target, clipboardData }: ClipboardEvent) {
  const inTextField =
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && target.type === "text");

  // A copied image has only HTML beside it, and a copied file only its name as plain text.
  const types = new Set(Array.from(clipboardData?.items ?? [], (item) => item.type));

  return inTextField && types.has("text/plain") && types.has("text/html");
}

export function usePhotoUpload(
  request: RefObject<AbortController | null>,
  changed: () => void,
  onStart: () => void,
) {
  const preparePhoto = useContext(PhotoPreparation);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<Photo[]>([]);
  const activeBatch = useRef<symbol | null>(null);
  const photoId = useRef(0);

  useEffect(
    () => () => {
      activeBatch.current = null;
    },
    [],
  );

  function updatePhotos(next: Photo[]) {
    photosRef.current = next;
    setPhotos(next);
    changed();
  }

  function addFiles(files: File[]) {
    if (activeBatch.current || request.current || !files.length) {
      return;
    }

    const batch = Symbol("photo batch");
    activeBatch.current = batch;
    setUploading(true);
    setUploadError("");
    onStart();
    const added: Photo[] = [];
    const errors: string[] = [];

    function finish(message: string) {
      if (activeBatch.current === batch) {
        activeBatch.current = null;
        setUploading(false);
        setUploadError(message);
      }
    }

    async function prepareFiles() {
      for await (const result of prepareBatch(
        files,
        MAX_PHOTOS - photosRef.current.length,
        preparePhoto,
      )) {
        if (activeBatch.current !== batch) {
          return;
        }

        if ("error" in result) {
          errors.push(result.error);
        } else {
          added.push({ id: ++photoId.current, src: result.src, name: result.name });
        }
      }

      if (activeBatch.current !== batch) {
        return;
      }

      if (added.length) {
        updatePhotos([...photosRef.current, ...added]);
      }
    }

    prepareFiles().then(
      () => finish(errors.join(" ")),
      () => finish("Couldn’t prepare these photos. Try again."),
    );
  }

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (pastesText(event)) {
        return;
      }

      const files = Array.from(event.clipboardData?.items ?? [])
        .filter((i) => i.kind === "file")
        .map((i) => i.getAsFile())
        .filter((f): f is File => f !== null);

      if (files.length) {
        event.preventDefault();
        addFiles(files);
      }
    };

    document.addEventListener("paste", onPaste);

    return () => document.removeEventListener("paste", onPaste);
  });

  function clear() {
    activeBatch.current = null;
    setUploading(false);
    updatePhotos([]);
    setUploadError("");
    setDragActive(false);
    fileRef.current?.focus();
  }

  function removePhoto(id: number) {
    updatePhotos(photosRef.current.filter((photo) => photo.id !== id));
  }

  return {
    photos,
    photosRef,
    activeBatch,
    fileRef,
    uploading,
    uploadError,
    dragActive,
    setDragActive,
    addFiles,
    removePhoto,
    clear,
  };
}

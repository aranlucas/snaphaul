import { useEffect, useState, useRef } from "react";

export function useCopyFeedback() {
  const [copyNotice, setCopyNotice] = useState("");
  const [copied, setCopied] = useState("");
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const version = useRef(0);
  useEffect(
    () => () => {
      version.current++;

      if (copyTimer.current) {
        clearTimeout(copyTimer.current);
      }
    },
    [],
  );

  function clear() {
    version.current++;

    if (copyTimer.current) {
      clearTimeout(copyTimer.current);
    }

    setCopied("");
    setCopyNotice("");
  }

  async function copy(label: string, text: string) {
    clear();
    const token = version.current;

    try {
      await navigator.clipboard.writeText(text);

      if (token !== version.current) {
        return;
      }

      setCopied(label);
      setCopyNotice(`${label} copied.`);
      copyTimer.current = setTimeout(() => {
        setCopied("");
      }, 2200);
    } catch {
      if (token === version.current) {
        setCopyNotice("Clipboard access was denied. Select the draft text and copy it manually.");
      }
    }
  }

  return { copy, copied, copyNotice, clear };
}

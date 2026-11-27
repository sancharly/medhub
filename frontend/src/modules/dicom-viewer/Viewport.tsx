import { useEffect, useRef } from "react";
import { purge, showStudy } from "./cornerstone";

interface ViewportProps {
  bytes: ArrayBuffer;
  /** Called once if the object could not be shown; the parent then stops rendering the viewport. */
  onError: (error: unknown) => void;
}

/**
 * One stack viewport for one object. Unmounting, or a new `bytes`, purges everything Cornerstone
 * holds (RISK-001, SR-017 AC 12).
 */
export function Viewport({ bytes, onError }: ViewportProps) {
  const element = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!element.current) return;
    let current = true;
    showStudy(element.current, bytes).catch((error: unknown) => {
      if (current) onError(error);
    });
    return () => {
      current = false;
      purge();
    };
  }, [bytes, onError]);

  return (
    <div
      ref={element}
      role="img"
      aria-label="DICOM image"
      style={{ width: "100%", height: "70vh", background: "#000" }}
    />
  );
}

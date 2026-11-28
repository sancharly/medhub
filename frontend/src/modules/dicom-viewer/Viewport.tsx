import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Box from "@mui/material/Box";
import { purge, scrollBy, scrollTo, showStudy, subscribe, type ViewState } from "./cornerstone";
import { ViewerControls } from "./ViewerControls";
import { ViewerStatus } from "./ViewerStatus";

interface ViewportProps {
  bytes: ArrayBuffer;
  /** Called once if the object could not be shown; the parent then stops rendering the viewport. */
  onError: (error: unknown) => void;
}

/** Arrow keys and Page keys move one slice, Home and End go to the first and the last (SR-018 AC 4). */
function sliceKey(event: KeyboardEvent) {
  const moves: Record<string, () => void> = {
    ArrowLeft: () => scrollBy(-1),
    ArrowUp: () => scrollBy(-1),
    PageUp: () => scrollBy(-1),
    ArrowRight: () => scrollBy(1),
    ArrowDown: () => scrollBy(1),
    PageDown: () => scrollBy(1),
    Home: () => scrollTo(0),
    End: () => scrollTo(Number.MAX_SAFE_INTEGER),
  };
  const move = moves[event.key];
  if (!move) return;
  event.preventDefault();
  move();
}

/**
 * One stack viewport for one object, with its status and controls. Unmounting, or a new `bytes`,
 * purges everything Cornerstone holds (RISK-001, SR-017 AC 12), and the status and controls are
 * shown only once the viewport reports a state of the current object (nothing of the previous one).
 */
export function Viewport({ bytes, onError }: ViewportProps) {
  const element = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<ViewState | null>(null);

  useEffect(() => {
    if (!element.current) return;
    let current = true;
    setState(null);
    const unsubscribe = subscribe(setState);
    showStudy(element.current, bytes).catch((error: unknown) => {
      if (current) onError(error);
    });
    return () => {
      current = false;
      unsubscribe();
      purge();
    };
  }, [bytes, onError]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      {state && <ViewerStatus state={state} />}
      <div
        ref={element}
        role="img"
        aria-label="DICOM image"
        tabIndex={0}
        onKeyDown={sliceKey}
        // Wheel and drag are Cornerstone's; the page must not scroll or select under them.
        style={{ width: "100%", height: "70vh", background: "#000", touchAction: "none" }}
      />
      {state && <ViewerControls state={state} />}
    </Box>
  );
}

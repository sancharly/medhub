import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Box from "@mui/material/Box";
import {
  purge,
  readDataSet,
  scrollBy,
  scrollTo,
  showStudy,
  subscribe,
  type ViewState,
} from "./cornerstone";
import { IdentityPanel, type MedHubName } from "./IdentityPanel";
import { IdentityUnreadableError } from "./errors";
import { identityOf } from "./identity";
import type { Markers } from "./orientation";
import { ViewerControls } from "./ViewerControls";
import { ViewerStatus } from "./ViewerStatus";

interface ViewportProps {
  bytes: ArrayBuffer;
  /** The MedHub patient shown next to the identity of the object (SR-017 AC 12). */
  medhub: MedHubName;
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

const EDGE_SX = {
  position: "absolute",
  color: "#fff",
  textShadow: "0 0 3px #000, 0 0 3px #000",
  fontWeight: 700,
  pointerEvents: "none",
} as const;

/** The orientation letters on the four edges of the image, from the object's own data (SR-017 AC 12). */
function EdgeMarkers({ markers }: { markers: Markers }) {
  const edges = [
    ["top", { top: 4, left: "50%", transform: "translateX(-50%)" }],
    ["bottom", { bottom: 4, left: "50%", transform: "translateX(-50%)" }],
    ["left", { left: 8, top: "50%", transform: "translateY(-50%)" }],
    ["right", { right: 8, top: "50%", transform: "translateY(-50%)" }],
  ] as const;
  return (
    <>
      {edges.map(([edge, position]) => (
        <Box key={edge} aria-hidden data-testid={`marker-${edge}`} sx={{ ...EDGE_SX, ...position }}>
          {markers[edge]}
        </Box>
      ))}
    </>
  );
}

/**
 * One stack viewport for one object, with its status and controls. Unmounting, or a new `bytes`,
 * purges everything Cornerstone holds (RISK-001, SR-017 AC 12), and the status and controls are
 * shown only once the viewport reports a state of the current object (nothing of the previous one),
 * and the identity panel only once the object is on screen, read from that object (SR-017 AC 12).
 */
export function Viewport({ bytes, medhub, onError }: ViewportProps) {
  const element = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<ViewState | null>(null);
  /** The object's data set: `undefined` until the object is shown. */
  const [dataSet, setDataSet] = useState<Record<string, unknown> | undefined>(undefined);

  useEffect(() => {
    if (!element.current) return;
    let current = true;
    setState(null);
    setDataSet(undefined);
    const unsubscribe = subscribe(setState);
    showStudy(element.current, bytes)
      .then(() => {
        if (!current) return;
        // No image without its identity: an object whose data set cannot be read is refused.
        const read = readDataSet();
        if (!read) throw new IdentityUnreadableError();
        setDataSet(read);
      })
      .catch((error: unknown) => {
        if (current) onError(error);
      });
    return () => {
      current = false;
      unsubscribe();
      purge();
    };
  }, [bytes, onError]);

  // The orientation markers follow the slice on screen (an enhanced object can differ per frame).
  const identity = dataSet && identityOf(dataSet, state?.sliceIndex ?? 0);
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      {state && <ViewerStatus state={state} />}
      {/* Below the md breakpoint the panel is above the image and the image is shorter, so the whole
          panel and the image are in the same view of a phone or a tablet held upright (SR-017 AC 12);
          from md the panel is a column on the right (`row-reverse`: it comes first in the document). */}
      <Box sx={{ display: "flex", flexDirection: { xs: "column", md: "row-reverse" }, gap: 2 }}>
        {/* The panel's column exists from the first render: Cornerstone sizes its canvas once, when the
            viewport is enabled, so a column that appeared later would shrink the image element and
            squeeze the picture (found by the TASK-242 browser run). */}
        <Box
          data-testid="identity-slot"
          sx={{ width: { xs: "100%", md: 320 }, flexShrink: 0, boxSizing: "border-box" }}
        >
          {identity && <IdentityPanel identity={identity} medhub={medhub} />}
        </Box>
        <Box sx={{ position: "relative", flex: 1, minWidth: 0 }}>
          <Box
            ref={element}
            role="img"
            aria-label="DICOM image"
            tabIndex={0}
            onKeyDown={sliceKey}
            sx={{
              width: "100%",
              // Shorter below md, where the identity panel is above the image.
              height: { xs: "40vh", sm: "50vh", md: "70vh" },
              background: "#000",
              // Wheel and drag are Cornerstone's; the page must not scroll or select under them.
              touchAction: "none",
            }}
          />
          {identity?.markers && <EdgeMarkers markers={identity.markers} />}
        </Box>
      </Box>
      {state && <ViewerControls state={state} />}
    </Box>
  );
}

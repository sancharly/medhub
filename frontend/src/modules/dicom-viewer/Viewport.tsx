import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import {
  purge,
  readDataSet,
  scrollBy,
  scrollTo,
  showStudy,
  subscribe,
  type LoadedObject,
  type ViewState,
} from "./cornerstone";
import { IdentityPanel, type MedHubName } from "./IdentityPanel";
import { IdentityUnreadableError } from "./errors";
import { identityOf } from "./identity";
import type { Markers } from "./orientation";
import { useSeries, type Sibling } from "./useSeries";
import { ViewerControls } from "./ViewerControls";
import { ViewerStatus } from "./ViewerStatus";

interface ViewportProps {
  bytes: ArrayBuffer;
  /** The MedHub patient shown next to the identity of the object (SR-017 AC 12). */
  medhub: MedHubName;
  /** The other DICOM attachments of the entry that may be slices of the opened object's series (TASK-243). */
  siblings: Sibling[];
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
 * One stack viewport for the opened object and the other slices of its series, with its status and
 * controls. Unmounting, or a new `bytes`, purges everything Cornerstone holds (RISK-001, SR-017
 * AC 12). The status and controls are shown only once the viewport reports a state of the current
 * study (nothing of the previous one), and the identity panel follows the image on screen: it is
 * read from the data set of the slice that is drawn, and a slice whose data set cannot be read
 * refuses the study (SR-017 AC 12).
 */
export function Viewport({ bytes, medhub, siblings, onError }: ViewportProps) {
  const element = useRef<HTMLDivElement>(null);
  /** What the viewport last drew, with the data set of that image. */
  const [shown, setShown] = useState<{
    state: ViewState;
    dataSet: Record<string, unknown>;
  } | null>(null);
  const [opened, setOpened] = useState<LoadedObject | null>(null);
  const { loading, notice } = useSeries(shown ? opened : null, siblings, onError);

  useEffect(() => {
    if (!element.current) return;
    let current = true;
    setShown(null);
    setOpened(null);
    const unsubscribe = subscribe((state) => {
      if (!current) return;
      // No image without its identity: a slice whose data set cannot be read is refused.
      const dataSet = readDataSet(state.imageId);
      if (dataSet) setShown({ state, dataSet });
      else onError(new IdentityUnreadableError());
    });
    showStudy(element.current, bytes)
      .then((loaded) => {
        if (current && loaded) setOpened(loaded);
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

  const state = shown?.state;
  // The identity and the orientation markers follow the slice on screen (SR-017 AC 12).
  const identity = shown && identityOf(shown.dataSet, shown.state.frameIndex);
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      {state && <ViewerStatus state={state} loading={loading ?? undefined} />}
      {notice && (
        <Alert
          severity="warning"
          sx={{ py: { xs: 0, sm: 0.75 }, fontSize: { xs: "0.8125rem", sm: "0.875rem" } }}
        >
          {notice.headline}
          {notice.details.length > 0 && (
            <Box component="ul" sx={{ m: 0, pl: { xs: 2, sm: 3 } }}>
              {notice.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </Box>
          )}
        </Alert>
      )}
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
              // Shorter below md, where the identity panel is above the image. On a phone 64 px less,
              // which is the room the series notice takes (up to four lines), so the whole image
              // stays in view when it is shown (QA-R1-6 of TASK-243; the notice appears after the
              // canvas is sized, so the image cannot be resized for it).
              height: { xs: "calc(40vh - 64px)", sm: "50vh", md: "70vh" },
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

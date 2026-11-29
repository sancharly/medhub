import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonGroup from "@mui/material/ButtonGroup";
import Slider from "@mui/material/Slider";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import {
  adjustWindow,
  panBy,
  resetView,
  scrollBy,
  scrollTo,
  setPrimaryTool,
  zoomBy,
  type ViewState,
} from "./cornerstone";
import type { PrimaryTool } from "./tools";

const TOOL_LABELS: Record<PrimaryTool, string> = {
  windowLevel: "Window/level",
  pan: "Pan",
  zoom: "Zoom",
};

/**
 * The on-screen controls of the viewer (SR-018 AC 1 to AC 4): every action of the mouse and touch
 * tools has a button, so the viewer can be used with the keyboard alone. The controls only call the
 * adapter; what they show is the state the viewport reports.
 */
export function ViewerControls({ state }: { state: ViewState }) {
  const lastSlice = state.sliceCount - 1;
  return (
    <Box
      role="toolbar"
      aria-label="Image controls"
      sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}
    >
      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label="Mouse and touch drag"
        value={state.primaryTool}
        onChange={(_event, tool: PrimaryTool | null) => tool && setPrimaryTool(tool)}
      >
        {(Object.keys(TOOL_LABELS) as PrimaryTool[]).map((tool) => (
          <ToggleButton key={tool} value={tool}>
            {TOOL_LABELS[tool]}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>

      <ButtonGroup size="small" aria-label="Window width">
        <Button aria-label="Narrow window" onClick={() => adjustWindow("width", -1)}>
          Width −
        </Button>
        <Button aria-label="Widen window" onClick={() => adjustWindow("width", 1)}>
          Width +
        </Button>
      </ButtonGroup>
      <ButtonGroup size="small" aria-label="Window center">
        <Button aria-label="Lower window center" onClick={() => adjustWindow("center", -1)}>
          Center −
        </Button>
        <Button aria-label="Raise window center" onClick={() => adjustWindow("center", 1)}>
          Center +
        </Button>
      </ButtonGroup>

      <ButtonGroup size="small" aria-label="Zoom">
        <Button aria-label="Zoom out" onClick={() => zoomBy(-1)}>
          −
        </Button>
        <Button aria-label="Zoom in" onClick={() => zoomBy(1)}>
          +
        </Button>
      </ButtonGroup>

      <ButtonGroup size="small" aria-label="Pan">
        <Button aria-label="Pan left" onClick={() => panBy("left")}>
          ←
        </Button>
        <Button aria-label="Pan up" onClick={() => panBy("up")}>
          ↑
        </Button>
        <Button aria-label="Pan down" onClick={() => panBy("down")}>
          ↓
        </Button>
        <Button aria-label="Pan right" onClick={() => panBy("right")}>
          →
        </Button>
      </ButtonGroup>

      <Button size="small" variant="outlined" onClick={resetView}>
        Reset
      </Button>

      {state.sliceCount > 1 && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flex: "1 1 240px" }}>
          <Button
            size="small"
            aria-label="Previous slice"
            disabled={state.sliceIndex <= 0}
            onClick={() => scrollBy(-1)}
          >
            Previous
          </Button>
          <Slider
            size="small"
            aria-label="Slice"
            min={1}
            max={state.sliceCount}
            step={1}
            value={state.sliceIndex + 1}
            onChange={(_event, value) => scrollTo((value as number) - 1)}
          />
          <Button
            size="small"
            aria-label="Next slice"
            disabled={state.sliceIndex >= lastSlice}
            onClick={() => scrollBy(1)}
          >
            Next
          </Button>
        </Box>
      )}
    </Box>
  );
}

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { ViewState } from "./cornerstone";

/** Rounds to one decimal, without a trailing ".0". */
const show = (value: number) => String(Math.round(value * 10) / 10);

/** The files of the series fetched so far, of all that were asked for (the opened one included). */
export interface SeriesProgress {
  loaded: number;
  total: number;
}

/**
 * Always-visible values of what the viewport has drawn (RISK-003): the window, the zoom and
 * "slice i of n", all read from the viewport after it rendered, never from a control's own value.
 * While the rest of a series loads, "Loading k of n" says that the slice count is not final.
 */
export function ViewerStatus({ state, loading }: { state: ViewState; loading?: SeriesProgress }) {
  return (
    <Box
      component="dl"
      aria-label="Image state"
      sx={{ display: "flex", flexWrap: "wrap", gap: 3, m: 0 }}
    >
      {[
        ["Window width", show(state.windowWidth)],
        ["Window center", show(state.windowCenter)],
        ["Zoom", `${state.zoom.toFixed(2)}×`],
        ["Slice", `${state.sliceIndex + 1} of ${state.sliceCount}`],
        ...(loading ? [["Loading", `${loading.loaded} of ${loading.total}`]] : []),
      ].map(([label, value]) => (
        <Box key={label} sx={{ display: "flex", gap: 1 }}>
          <Typography component="dt" variant="body2" color="text.secondary">
            {label}
          </Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0, fontWeight: 600 }}>
            {value}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

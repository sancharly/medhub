// Plain-data configuration of the viewer's tools (TASK-103, ADR-0025 decisions 2 and 9). It holds no
// Cornerstone import: `cornerstone.ts` maps these names and bindings onto the library, and the
// controls use the same names, so the table is the one list of what the viewer can do. There is
// no rotate, flip, invert or measurement tool: a flip could invert laterality (RISK-003).

/** The tools bound to the primary mouse button and to one finger; one of them is selected. */
export type PrimaryTool = "windowLevel" | "pan" | "zoom";
export type ToolName = PrimaryTool | "stackScroll";

export const PRIMARY_TOOLS: readonly PrimaryTool[] = ["windowLevel", "pan", "zoom"];
export const TOOL_NAMES: readonly ToolName[] = [...PRIMARY_TOOLS, "stackScroll"];
export const DEFAULT_PRIMARY_TOOL: PrimaryTool = "windowLevel";

export type Binding =
  | { button: "primary" | "secondary" | "auxiliary" | "wheel"; ctrl?: true }
  | { touches: number };

/** Always bound, whichever primary tool is selected. */
const FIXED_BINDINGS: Record<ToolName, readonly Binding[]> = {
  windowLevel: [],
  pan: [{ button: "auxiliary" }],
  zoom: [{ button: "secondary" }, { button: "wheel", ctrl: true }, { touches: 2 }],
  stackScroll: [{ button: "wheel" }],
};

const PRIMARY_BINDINGS: readonly Binding[] = [{ button: "primary" }, { touches: 1 }];

/** Zoom factor (1 = the image fitted to the viewport) limits and the step of the buttons. */
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 20;
export const ZOOM_STEP = 1.25;
/** Window and pan steps of the buttons: a fraction of the current window width, of the viewport. */
export const WINDOW_STEP = 0.1;
export const PAN_STEP = 0.1;

export function bindingsFor(tool: ToolName, primary: PrimaryTool): Binding[] {
  return [...FIXED_BINDINGS[tool], ...(tool === primary ? PRIMARY_BINDINGS : [])];
}

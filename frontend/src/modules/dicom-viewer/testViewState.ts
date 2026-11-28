import type { ViewState } from "./cornerstone";

/** A view state for component tests: a CT-like window, fitted zoom, the first of ten slices. */
export function viewState(overrides: Partial<ViewState> = {}): ViewState {
  return {
    windowWidth: 400,
    windowCenter: 40,
    zoom: 1,
    sliceIndex: 0,
    sliceCount: 10,
    imageId: "dicomfile:0",
    frameIndex: 0,
    primaryTool: "windowLevel",
    ...overrides,
  };
}

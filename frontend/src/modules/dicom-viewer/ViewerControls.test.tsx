import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { server } from "../../tests/setup";
import {
  adjustWindow,
  panBy,
  resetView,
  scrollBy,
  scrollTo,
  setPrimaryTool,
  zoomBy,
} from "./cornerstone";
import { ViewerControls } from "./ViewerControls";
import { viewState } from "./testViewState";

// TC-021.1 (SR-018 AC 1 to AC 3: each control calls the adapter with the expected tool and direction),
// TC-021.2 (SR-018 AC 4: slice controls, bounded; the display follows the rendered slice; RISK-003),
// TC-021.3 (one image: no slice controls; Reset) and TC-021.5 (no request from any control). The
// adapter is mocked (ADR-0025 decision 9); its behaviour is in `cornerstone.test.ts`.

vi.mock("./cornerstone", () => ({
  adjustWindow: vi.fn(),
  panBy: vi.fn(),
  resetView: vi.fn(),
  scrollBy: vi.fn(),
  scrollTo: vi.fn(),
  setPrimaryTool: vi.fn(),
  zoomBy: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

const focus = (element: HTMLElement) => act(() => element.focus());

describe("window/level, zoom and pan controls (SR-018 AC 1 to AC 3)", () => {
  it("selects the tool of the primary mouse button and of one finger", async () => {
    const user = userEvent.setup();
    render(<ViewerControls state={viewState()} />);
    expect(screen.getByRole("button", { name: "Window/level" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await user.click(screen.getByRole("button", { name: "Pan" }));
    expect(setPrimaryTool).toHaveBeenLastCalledWith("pan");
    await user.click(screen.getByRole("button", { name: "Zoom" }));
    expect(setPrimaryTool).toHaveBeenLastCalledWith("zoom");
  });

  it("shows the tool the viewport reports as selected, not the one last clicked", async () => {
    const { rerender } = render(<ViewerControls state={viewState({ primaryTool: "pan" })} />);
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute("aria-pressed", "true");
    rerender(<ViewerControls state={viewState({ primaryTool: "zoom" })} />);
    expect(screen.getByRole("button", { name: "Zoom" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute("aria-pressed", "false");
  });

  it("does not deselect the selected tool when it is clicked again", async () => {
    render(<ViewerControls state={viewState({ primaryTool: "pan" })} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Pan" }));
    expect(setPrimaryTool).not.toHaveBeenCalled();
  });

  it("changes the window width and center in both directions", async () => {
    const user = userEvent.setup();
    render(<ViewerControls state={viewState()} />);
    await user.click(screen.getByRole("button", { name: "Widen window" }));
    expect(adjustWindow).toHaveBeenLastCalledWith("width", 1);
    await user.click(screen.getByRole("button", { name: "Narrow window" }));
    expect(adjustWindow).toHaveBeenLastCalledWith("width", -1);
    await user.click(screen.getByRole("button", { name: "Raise window center" }));
    expect(adjustWindow).toHaveBeenLastCalledWith("center", 1);
    await user.click(screen.getByRole("button", { name: "Lower window center" }));
    expect(adjustWindow).toHaveBeenLastCalledWith("center", -1);
  });

  it("zooms in and out", async () => {
    const user = userEvent.setup();
    render(<ViewerControls state={viewState()} />);
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(zoomBy).toHaveBeenLastCalledWith(1);
    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(zoomBy).toHaveBeenLastCalledWith(-1);
  });

  it("pans in the four directions", async () => {
    const user = userEvent.setup();
    render(<ViewerControls state={viewState()} />);
    for (const direction of ["left", "up", "down", "right"] as const) {
      await user.click(screen.getByRole("button", { name: `Pan ${direction}` }));
      expect(panBy).toHaveBeenLastCalledWith(direction);
    }
  });

  it("works from the keyboard alone", async () => {
    const user = userEvent.setup();
    render(<ViewerControls state={viewState()} />);
    await user.tab();
    expect(screen.getByRole("button", { name: "Window/level" })).toHaveFocus();
    await user.keyboard("{Enter}"); // already selected: nothing happens
    await user.tab();
    await user.keyboard("{Enter}");
    expect(setPrimaryTool).toHaveBeenLastCalledWith("pan");
  });

  it("resets with the Reset button", async () => {
    render(<ViewerControls state={viewState()} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Reset" }));
    expect(resetView).toHaveBeenCalledTimes(1);
  });

  it("has no rotate, flip, invert or measurement control (RISK-003)", () => {
    render(<ViewerControls state={viewState()} />);
    expect(screen.queryByRole("button", { name: /rotate|flip|invert|mirror|measure/i })).toBeNull();
  });
});

describe("slice controls (SR-018 AC 4)", () => {
  it("moves to the next and the previous slice", async () => {
    const user = userEvent.setup();
    render(<ViewerControls state={viewState({ sliceIndex: 3 })} />);
    await user.click(screen.getByRole("button", { name: "Next slice" }));
    expect(scrollBy).toHaveBeenLastCalledWith(1);
    await user.click(screen.getByRole("button", { name: "Previous slice" }));
    expect(scrollBy).toHaveBeenLastCalledWith(-1);
  });

  it("stops at the first and the last slice: no previous at 1, no next at n", () => {
    const { rerender } = render(<ViewerControls state={viewState({ sliceIndex: 0 })} />);
    expect(screen.getByRole("button", { name: "Previous slice" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next slice" })).toBeEnabled();
    rerender(<ViewerControls state={viewState({ sliceIndex: 9 })} />);
    expect(screen.getByRole("button", { name: "Previous slice" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Next slice" })).toBeDisabled();
  });

  it("goes to the slice of the slider, with the keyboard, zero-based for the adapter", async () => {
    const user = userEvent.setup();
    render(<ViewerControls state={viewState({ sliceIndex: 4 })} />);
    const slider = screen.getByRole("slider", { name: "Slice" });
    expect(slider).toHaveAttribute("aria-valuemin", "1");
    expect(slider).toHaveAttribute("aria-valuemax", "10");
    focus(slider);
    await user.keyboard("{ArrowRight}");
    expect(scrollTo).toHaveBeenLastCalledWith(5);
    await user.keyboard("{End}");
    expect(scrollTo).toHaveBeenLastCalledWith(9);
    await user.keyboard("{Home}");
    expect(scrollTo).toHaveBeenLastCalledWith(0);
  });

  it("shows the slice the viewport reports on the slider, not the slice that was asked for", async () => {
    const { rerender } = render(<ViewerControls state={viewState({ sliceIndex: 4 })} />);
    expect(screen.getByRole("slider", { name: "Slice" })).toHaveAttribute("aria-valuenow", "5");
    await userEvent.setup().click(screen.getByRole("button", { name: "Next slice" }));
    // Asked for slice 6; the viewport has drawn slice 5 only, so the slider stays at 5 ...
    expect(screen.getByRole("slider", { name: "Slice" })).toHaveAttribute("aria-valuenow", "5");
    // ... and when it renders a different slice than the one asked for, that one is shown.
    rerender(<ViewerControls state={viewState({ sliceIndex: 7 })} />);
    expect(screen.getByRole("slider", { name: "Slice" })).toHaveAttribute("aria-valuenow", "8");
  });

  it("has no slice controls for a one-image stack", () => {
    render(<ViewerControls state={viewState({ sliceCount: 1 })} />);
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /slice/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument();
  });
});

describe("no requests (SR-016 AC 3, SR-017 AC 11)", () => {
  it("sends no request from any control", async () => {
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) => {
      requests.push(`${request.method} ${request.url}`);
    });
    const user = userEvent.setup();
    render(<ViewerControls state={viewState({ sliceIndex: 3 })} />);
    for (const button of screen.getAllByRole("button")) {
      if (!(button as HTMLButtonElement).disabled) await user.click(button);
    }
    focus(screen.getByRole("slider", { name: "Slice" }));
    await user.keyboard("{ArrowLeft}{End}");
    server.events.removeAllListeners();
    expect(requests).toEqual([]);
    expect(setPrimaryTool).toHaveBeenCalled();
  });
});

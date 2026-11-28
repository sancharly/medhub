import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { ViewerStatus } from "./ViewerStatus";
import { viewState } from "./testViewState";

// TC-021.2 (SR-018 AC 4; RISK-003): the window, zoom and "slice i of n" are always shown, and are the
// values the viewport reported.

function shown() {
  const list = screen.getByLabelText("Image state");
  return Object.fromEntries(
    within(list)
      .getAllByRole("term")
      .map((term) => [term.textContent, term.nextElementSibling?.textContent])
  );
}

describe("ViewerStatus", () => {
  it("shows the window width and center, the zoom factor and the slice, one-based, of the reported state", () => {
    render(<ViewerStatus state={viewState({ sliceIndex: 4, zoom: 1.5625 })} />);
    expect(shown()).toEqual({
      "Window width": "400",
      "Window center": "40",
      Zoom: "1.56×",
      Slice: "5 of 10",
    });
  });

  it("follows the state it is given: another slice, another window", () => {
    const { rerender } = render(<ViewerStatus state={viewState({ sliceIndex: 1 })} />);
    expect(shown().Slice).toBe("2 of 10");
    rerender(
      <ViewerStatus state={viewState({ sliceIndex: 6, windowWidth: 80.04, windowCenter: -12.5 })} />
    );
    expect(shown()).toMatchObject({
      Slice: "7 of 10",
      "Window width": "80",
      "Window center": "-12.5",
    });
  });

  it("shows slice 1 of 1 for a one-image stack", () => {
    render(<ViewerStatus state={viewState({ sliceCount: 1 })} />);
    expect(shown().Slice).toBe("1 of 1");
  });
});

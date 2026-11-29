import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../tests/setup";
import { queryKeys } from "../../api/queryKeys";
import {
  purge,
  readDataSet,
  scrollBy,
  scrollTo,
  showStudy,
  subscribe,
  type ViewState,
} from "./cornerstone";
import { DecodeError, NoWebGlError } from "./errors";
import { dicomBytes, encapsulatedDicomBytes } from "./testFixtures";
import { viewState } from "./testViewState";
import ViewerPage from "./ViewerPage";
import { Viewport } from "./Viewport";

// TC-020.1 (SR-017 AC 1, AC 2), TC-020.3 (SR-017 AC 5), TC-020.4 (SR-017 AC 11, SR-016 AC 3,
// RISK-003), TC-020.5 (allow-list), TC-020.6 (SR-017 AC 12, RISK-001). The Cornerstone adapter is
// mocked: it is never imported under jsdom (ADR-0025 decision 9).

vi.mock("./cornerstone", () => ({
  showStudy: vi.fn(),
  readDataSet: vi.fn(),
  purge: vi.fn(),
  subscribe: vi.fn(),
  scrollBy: vi.fn(),
  scrollTo: vi.fn(),
  adjustWindow: vi.fn(),
  panBy: vi.fn(),
  resetView: vi.fn(),
  setPrimaryTool: vi.fn(),
  zoomBy: vi.fn(),
}));

/** The listener of the viewport's current subscription, as the real adapter would call it. */
let report: ((state: ViewState) => void) | undefined;

const STUDY_URL = (id: string) => `http://localhost/api/v1/modules/dicom-viewer/studies/${id}`;
const LIST_URL = (entryId: string) =>
  `http://localhost/api/v1/clinical-entries/${entryId}/attachments`;
const ME_URL = "http://localhost/api/v1/me";
const EXPLICIT_LE = "1.2.840.10008.1.2.1";
const PATIENT_ID = "11111111-1111-4111-8111-111111111111";

const NO_NAME = { name: null, loading: false, unchecked: false };

function problem(status: number, title: string, type = `/errors/${title}`, detail?: string) {
  return HttpResponse.json(
    { type, title, status, ...(detail ? { detail } : {}) },
    { status, headers: { "Content-Type": "application/problem+json" } }
  );
}

function serveStudy(id: string, bytes: ArrayBuffer) {
  server.use(
    http.get(
      STUDY_URL(id),
      () => new HttpResponse(bytes, { headers: { "Content-Type": "application/dicom" } })
    )
  );
}

function Switch() {
  const navigate = useNavigate();
  return (
    <button onClick={() => navigate("/modules/dicom-viewer/entries/e1/studies/a2")}>
      next study
    </button>
  );
}

function renderPage(attachmentId = "a1", initialEntries?: unknown[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={
          (initialEntries as string[] | undefined) ?? [
            `/modules/dicom-viewer/entries/e1/studies/${attachmentId}`,
          ]
        }
      >
        <Switch />
        <Routes>
          <Route
            path="/modules/dicom-viewer/entries/:entryId/studies/:attachmentId"
            element={<ViewerPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { client, invalidate, ...view };
}

function attachment(id: string, patientId = PATIENT_ID) {
  return {
    id,
    clinicalEntryId: "e1",
    patientId,
    filename: `${id}.dcm`,
    contentType: "application/dicom",
    size: 10,
    checksum: "x",
    createdAt: "2026-11-28T10:00:00Z",
  };
}

/** The attachments of entry `e1` and the signed-in user, as the server would answer them. */
function serveContext({
  attachments = [attachment("a1"), attachment("a2")],
  me = patientMe(PATIENT_ID, "Pat", "Example"),
}: {
  attachments?: ReturnType<typeof attachment>[];
  me?: ReturnType<typeof patientMe>;
} = {}) {
  server.use(
    http.get(LIST_URL("e1"), () => HttpResponse.json(attachments)),
    http.get(ME_URL, () => HttpResponse.json(me))
  );
}

function patientMe(id: string, firstName: string | null, surname: string | null) {
  return {
    id,
    email: "p@example.test",
    userType: "PATIENT",
    state: "ACTIVE",
    firstName,
    surname,
    dateOfBirth: null,
    createdAt: "2026-01-01T00:00:00Z",
    mustChangePassword: false,
  };
}

beforeEach(() => {
  serveContext();
  vi.mocked(readDataSet).mockReset().mockReturnValue({});
  vi.mocked(showStudy).mockReset().mockResolvedValue(undefined);
  vi.mocked(purge).mockReset();
  vi.mocked(scrollBy).mockReset();
  vi.mocked(scrollTo).mockReset();
  report = undefined;
  vi.mocked(subscribe)
    .mockReset()
    .mockImplementation((listener) => {
      report = listener;
      return () => {
        if (report === listener) report = undefined;
      };
    });
});

describe("ViewerPage", () => {
  it("requests only GET .../modules/dicom-viewer/studies/<id>, without frame, and shows the viewport (SR-017 AC 11, SR-016 AC 3)", async () => {
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) => {
      requests.push(`${request.method} ${request.url}`);
    });
    serveStudy("a1", dicomBytes(EXPLICIT_LE));
    renderPage("a1");

    expect(await screen.findByRole("img", { name: "DICOM image" })).toBeInTheDocument();
    server.events.removeAllListeners();
    // The study itself only through the module endpoint; besides it, only the entry's attachment
    // list and the signed-in user, for the MedHub patient (SR-017 AC 12). Nothing else is read
    // from the route: no other id, no patient.
    expect(requests.sort()).toEqual(
      [`GET ${STUDY_URL("a1")}`, `GET ${LIST_URL("e1")}`, `GET ${ME_URL}`].sort()
    );
  });

  it("hands the response bytes to the adapter unchanged (RISK-003)", async () => {
    const sent = dicomBytes(EXPLICIT_LE);
    serveStudy("a1", sent);
    renderPage();

    await waitFor(() => expect(showStudy).toHaveBeenCalledTimes(1));
    const received = vi.mocked(showStudy).mock.calls[0][1];
    expect(Array.from(new Uint8Array(received))).toEqual(Array.from(new Uint8Array(sent)));
  });

  it.each([
    ["JPEG Baseline", "1.2.840.10008.1.2.4.50"],
    ["JPEG Extended", "1.2.840.10008.1.2.4.51"],
    ["JPEG-LS near-lossless", "1.2.840.10008.1.2.4.81"],
    ["JPEG 2000", "1.2.840.10008.1.2.4.91"],
    ["HTJ2K lossless", "1.2.840.10008.1.2.4.201"],
    ["HTJ2K RPCL", "1.2.840.10008.1.2.4.202"],
    ["HTJ2K", "1.2.840.10008.1.2.4.203"],
    ["an unknown UID", "1.2.3.4.5"],
  ])("refuses %s before the loader is reached, naming the UID", async (_name, uid) => {
    serveStudy("a1", dicomBytes(uid));
    renderPage();

    expect(
      await screen.findByText(`This study's encoding (${uid}) cannot be shown here`)
    ).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(showStudy).not.toHaveBeenCalled();
  });

  it("refuses an object with no transfer syntax, and one with no preamble, before the loader", async () => {
    serveStudy("a1", dicomBytes(null));
    const first = renderPage();
    expect(await screen.findByText(/cannot be shown here/)).toBeInTheDocument();
    first.unmount();

    serveStudy("a2", dicomBytes(EXPLICIT_LE, { preamble: false }));
    renderPage("a2");
    expect(await screen.findByText(/cannot be shown here/)).toBeInTheDocument();
    expect(showStudy).not.toHaveBeenCalled();
  });

  it.each([
    [403, "You do not have access to this study"],
    [404, "This study was not found"],
  ])("answers %s with its message and no image", async (status, message) => {
    server.use(http.get(STUDY_URL("a1"), () => problem(status, "denied")));
    renderPage();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(showStudy).not.toHaveBeenCalled();
  });

  it("answers a 400 problem with its detail", async () => {
    server.use(
      http.get(STUDY_URL("a1"), () => problem(400, "Invalid", "/errors/validation", "Too big"))
    );
    renderPage();
    expect(await screen.findByText("Too big")).toBeInTheDocument();
    expect(showStudy).not.toHaveBeenCalled();
  });

  it("sends a 401 to the existing sign-in path by invalidating the me query", async () => {
    server.use(
      http.get(STUDY_URL("a1"), () => problem(401, "Unauthenticated", "/errors/unauthenticated"))
    );
    const { invalidate } = renderPage();

    expect(await screen.findByText("Your session has ended. Sign in again.")).toBeInTheDocument();
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.me }));
    expect(showStudy).not.toHaveBeenCalled();
  });

  it("shows a generic message for a server error", async () => {
    server.use(http.get(STUDY_URL("a1"), () => new HttpResponse(null, { status: 500 })));
    renderPage();
    expect(await screen.findByText("The study could not be loaded")).toBeInTheDocument();
  });

  it("words a 403 by the HTTP status when the problem body has no status of its own", async () => {
    server.use(
      http.get(STUDY_URL("a1"), () =>
        HttpResponse.json(
          { type: "/errors/denied", title: "denied" },
          { status: 403, headers: { "Content-Type": "application/problem+json" } }
        )
      )
    );
    renderPage();
    expect(await screen.findByText("You do not have access to this study")).toBeInTheDocument();
  });

  it("shows no image when the loader rejects, and purges", async () => {
    vi.mocked(showStudy).mockRejectedValue(new DecodeError());
    serveStudy("a1", dicomBytes(EXPLICIT_LE));
    renderPage();

    expect(await screen.findByText("The image could not be decoded")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(purge).toHaveBeenCalled();
  });

  it("shows the browser message when there is no WebGL context", async () => {
    vi.mocked(showStudy).mockRejectedValue(new NoWebGlError());
    serveStudy("a1", dicomBytes(EXPLICIT_LE));
    renderPage();

    expect(await screen.findByText("This browser cannot display images")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("purges on unmount (RISK-001)", async () => {
    serveStudy("a1", dicomBytes(EXPLICIT_LE));
    const { unmount } = renderPage();
    await screen.findByRole("img");
    vi.mocked(purge).mockClear();

    unmount();
    expect(purge).toHaveBeenCalledTimes(1);
  });

  it("purges and starts a new viewport when the attachment changes (SR-017 AC 12)", async () => {
    const second = dicomBytes("1.2.840.10008.1.2");
    serveStudy("a1", dicomBytes(EXPLICIT_LE));
    serveStudy("a2", second);
    renderPage("a1");
    await waitFor(() => expect(showStudy).toHaveBeenCalledTimes(1));
    vi.mocked(purge).mockClear();

    await userEvent.setup().click(screen.getByRole("button", { name: "next study" }));

    await waitFor(() => expect(showStudy).toHaveBeenCalledTimes(2));
    expect(purge).toHaveBeenCalled();
    // The purge of the first study ran before the second study was shown.
    expect(vi.mocked(purge).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(showStudy).mock.invocationCallOrder[1]
    );
    const received = vi.mocked(showStudy).mock.calls[1][1];
    expect(Array.from(new Uint8Array(received))).toEqual(Array.from(new Uint8Array(second)));
  });

  it("carries no error of the previous study to the next one (SR-017 AC 12)", async () => {
    vi.mocked(showStudy).mockRejectedValueOnce(new DecodeError());
    serveStudy("a1", dicomBytes(EXPLICIT_LE));
    serveStudy("a2", dicomBytes(EXPLICIT_LE));
    renderPage("a1");
    expect(await screen.findByText("The image could not be decoded")).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "next study" }));

    expect(await screen.findByRole("img", { name: "DICOM image" })).toBeInTheDocument();
    expect(screen.queryByText("The image could not be decoded")).not.toBeInTheDocument();
  });

  it("goes back to the page the user came from after a refusal when the list gives no patient (QA-R1-8)", async () => {
    server.use(
      http.get(STUDY_URL("a1"), () => problem(403, "denied")),
      http.get(LIST_URL("e1"), () => new HttpResponse(null, { status: 500 }))
    );
    renderPage("a1", [
      "/patients/p1/clinical-entries",
      "/modules/dicom-viewer/entries/e1/studies/a1",
    ]);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Back to the entry" }));
    expect(screen.queryByText("You do not have access to this study")).not.toBeInTheDocument();
  });

  it("offers an in-app link, not a history step out of the app, when there is no history and the list gives no patient", async () => {
    server.use(
      http.get(STUDY_URL("a1"), () => problem(403, "denied")),
      http.get(LIST_URL("e1"), () => new HttpResponse(null, { status: 500 }))
    );
    renderPage();
    expect(await screen.findByRole("link", { name: "Back to your profile" })).toHaveAttribute(
      "href",
      "/profile"
    );
    expect(screen.queryByRole("button", { name: "Back to the entry" })).not.toBeInTheDocument();
  });

  it("refuses a truncated JPEG-family codestream before the loader, as not decodable (RISK-003)", async () => {
    serveStudy("a1", encapsulatedDicomBytes("1.2.840.10008.1.2.4.70", [0xff, 0xd8, 1, 2, 3, 4]));
    renderPage();
    expect(await screen.findByText("The image could not be decoded")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(showStudy).not.toHaveBeenCalled();
  });

  it("hands a complete JPEG-family codestream to the loader", async () => {
    serveStudy(
      "a1",
      encapsulatedDicomBytes("1.2.840.10008.1.2.4.70", [0xff, 0xd8, 1, 2, 0xff, 0xd9])
    );
    renderPage();
    expect(await screen.findByRole("img", { name: "DICOM image" })).toBeInTheDocument();
    expect(showStudy).toHaveBeenCalledTimes(1);
  });

  // TC-021.4 (SR-017 AC 12, viewport-state part): the state of study A is never shown for B.
  it("shows no window, zoom, pan tool or slice of study A once study B is opened, then B's own (SR-017 AC 12)", async () => {
    serveStudy("a1", dicomBytes(EXPLICIT_LE));
    serveStudy("a2", dicomBytes(EXPLICIT_LE));
    renderPage("a1");
    await waitFor(() => expect(showStudy).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText("Image state")).not.toBeInTheDocument(); // nothing before a render

    act(() =>
      report!(
        viewState({
          windowWidth: 123,
          windowCenter: -45,
          zoom: 3,
          sliceIndex: 6,
          sliceCount: 9,
          primaryTool: "pan",
        })
      )
    );
    const status = screen.getByLabelText("Image state");
    expect(status).toHaveTextContent("123");
    expect(status).toHaveTextContent("3.00×");
    expect(status).toHaveTextContent("7 of 9");
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.setup().click(screen.getByRole("button", { name: "next study" }));
    await waitFor(() => expect(showStudy).toHaveBeenCalledTimes(2));

    // B is loaded and subscribed, but has rendered nothing yet: no value of A, and no controls of A.
    expect(screen.queryByLabelText("Image state")).not.toBeInTheDocument();
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();

    act(() => report!(viewState({ sliceCount: 1 })));
    const next = screen.getByLabelText("Image state");
    expect(next).toHaveTextContent("400");
    expect(next).toHaveTextContent("1.00×");
    expect(next).toHaveTextContent("1 of 1");
    expect(next).not.toHaveTextContent("123");
    expect(screen.getByRole("button", { name: "Window/level" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute("aria-pressed", "false");
  });

  it("moves between slices with the arrow, page, Home and End keys on the image (TC-021.2, SR-018 AC 4)", async () => {
    serveStudy("a1", dicomBytes(EXPLICIT_LE));
    renderPage();
    await waitFor(() => expect(subscribe).toHaveBeenCalled());
    const user = userEvent.setup();
    await user.click(await screen.findByRole("img", { name: "DICOM image" }));
    expect(screen.getByRole("img", { name: "DICOM image" })).toHaveFocus();

    await user.keyboard("{ArrowRight}{ArrowDown}{PageDown}");
    expect(scrollBy).toHaveBeenCalledTimes(3);
    expect(vi.mocked(scrollBy).mock.calls.every(([delta]) => delta === 1)).toBe(true);
    vi.mocked(scrollBy).mockClear();
    await user.keyboard("{ArrowLeft}{ArrowUp}{PageUp}");
    expect(vi.mocked(scrollBy).mock.calls).toEqual([[-1], [-1], [-1]]);
    await user.keyboard("{Home}");
    expect(scrollTo).toHaveBeenLastCalledWith(0);
    await user.keyboard("{End}");
    expect(scrollTo).toHaveBeenLastCalledWith(Number.MAX_SAFE_INTEGER);
  });

  it("ignores other keys, and unsubscribes and purges on unmount", async () => {
    serveStudy("a1", dicomBytes(EXPLICIT_LE));
    const { unmount } = renderPage();
    await waitFor(() => expect(subscribe).toHaveBeenCalled());
    const user = userEvent.setup();
    await user.click(await screen.findByRole("img", { name: "DICOM image" }));
    await user.keyboard("a{Enter}");
    expect(scrollBy).not.toHaveBeenCalled();
    vi.mocked(purge).mockClear();
    unmount();
    expect(report).toBeUndefined();
    expect(purge).toHaveBeenCalled();
  });

  it("shows no status of the previous bytes when the same viewport gets new bytes (QA-R1-3)", async () => {
    const view = render(
      <Viewport
        bytes={dicomBytes(EXPLICIT_LE)}
        medhub={NO_NAME}
        siblings={[]}
        onError={() => undefined}
      />
    );
    await waitFor(() => expect(showStudy).toHaveBeenCalledTimes(1));
    act(() => report!(viewState({ zoom: 3 })));
    expect(screen.getByLabelText("Image state")).toBeInTheDocument();

    view.rerender(
      <Viewport
        bytes={dicomBytes("1.2.840.10008.1.2")}
        medhub={NO_NAME}
        siblings={[]}
        onError={() => undefined}
      />
    );
    await waitFor(() => expect(showStudy).toHaveBeenCalledTimes(2));
    expect(screen.queryByLabelText("Image state")).not.toBeInTheDocument();
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
  });
});

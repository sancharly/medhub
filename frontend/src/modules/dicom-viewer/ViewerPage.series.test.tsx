import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { parseDicom } from "dicom-parser";
import { http, HttpResponse } from "msw";
import { server } from "../../tests/setup";
import {
  loadObject,
  purge,
  readDataSet,
  showSlices,
  showStudy,
  subscribe,
  type LoadedObject,
  type ViewState,
} from "./cornerstone";
import { DecodeError, IdentityUnreadableError } from "./errors";
import { identityDicomBytes } from "./testFixtures";
import { queryKeys } from "../../api/queryKeys";
import { viewState } from "./testViewState";
import ViewerPage from "./ViewerPage";

// TC-020.8 to TC-020.10 (SR-017 AC 3, AC 12; SR-026 AC 3; RISK-003): the slices of a series that are
// the other DICOM attachments of the entry, their fetching, their isolation from other series, the
// order shown, the progress, and the refusals. The adapter is mocked (ADR-0025 decision 9): what it
// is given and what it is asked to show are asserted; the real library is exercised by
// the `series geometry read from the real metadata provider` cases of `cornerstone.realIdentity.test.ts`
// and, for the picture, by the browser run.

vi.mock("./cornerstone", () => ({
  showStudy: vi.fn(),
  loadObject: vi.fn(),
  showSlices: vi.fn(),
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

const API = "http://localhost/api/v1";
const STUDY_URL = (id: string) => `${API}/modules/dicom-viewer/studies/${id}`;
const LIST_URL = `${API}/clinical-entries/e1/attachments`;
const PATIENT = "11111111-1111-4111-8111-111111111111";
const OTHER_PATIENT = "22222222-2222-4222-8222-222222222222";
const SERIES = "1.2.840.99.1";
const AXIAL = [1, 0, 0, 0, 1, 0];

function attachment(id: string, contentType = "application/dicom", patientId = PATIENT) {
  return {
    id,
    clinicalEntryId: "e1",
    patientId,
    filename: `${id}.dcm`,
    contentType,
    size: 10,
    checksum: "x",
    createdAt: "2026-11-28T10:00:00Z",
  };
}

/** The data set of slice `n`: its Instance Number and a position of `10 * n` mm along z. */
function sliceData(n: number, series = SERIES, extra: Record<string, unknown> = {}) {
  return {
    SeriesInstanceUID: series,
    InstanceNumber: n,
    ImagePositionPatient: [0, 0, 10 * n],
    ImageOrientationPatient: AXIAL,
    ...extra,
  };
}

/** Bytes of an object that name their series and Instance Number; the adapter is mocked, so only the header counts. */
function sliceBytes(n: number, series: string | null = SERIES) {
  return identityDicomBytes([
    ...(series ? ([[0x0020, 0x000e, "UI", series]] as [number, number, string, string][]) : []),
    [0x0020, 0x0013, "IS", String(n)],
  ]);
}

/** What the mocked adapter makes of the bytes of `sliceBytes(n)`: the object of slice `n`. */
const instanceOf = (bytes: ArrayBuffer) =>
  parseDicom(new Uint8Array(bytes)).intString("x00200013") as number;

/** What the mocked adapter knows about each slice, by Instance Number. */
let data: Map<number, Record<string, unknown>>;
const loadedOf = (n: number): LoadedObject => ({
  imageIds: [`dicomfile:${n}`],
  dataSet: data.get(n) ?? sliceData(n),
});

let report: ((state: ViewState) => void) | undefined;

const lastStack = () => {
  const calls = vi.mocked(showSlices).mock.calls;
  return calls[calls.length - 1]?.[0];
};

function serveList(attachments: unknown[], me = patient()) {
  server.use(
    http.get(LIST_URL, () => HttpResponse.json(attachments as never)),
    http.get(`${API}/me`, () => HttpResponse.json(me as never))
  );
}

function patient() {
  return {
    id: PATIENT,
    email: "p@example.test",
    userType: "PATIENT",
    state: "ACTIVE",
    firstName: "Pat",
    surname: "Example",
    dateOfBirth: null,
    createdAt: "2026-01-01T00:00:00Z",
    mustChangePassword: false,
  };
}

function serveStudy(id: string, bytes: ArrayBuffer) {
  server.use(
    http.get(
      STUDY_URL(id),
      () => new HttpResponse(bytes, { headers: { "Content-Type": "application/dicom" } })
    )
  );
}

function renderPage(attachmentId = "a3") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/modules/dicom-viewer/entries/e1/studies/${attachmentId}`]}>
        <Routes>
          <Route
            path="/modules/dicom-viewer/entries/:entryId/studies/:attachmentId"
            element={<ViewerPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...result, invalidate };
}

/** A five-slice series of attachments `a1` to `a5` (slice n is attachment `an`), opened at `a3`. */
function fiveSlices() {
  serveList([1, 2, 3, 4, 5].map((n) => attachment(`a${n}`)));
  for (let n = 1; n <= 5; n += 1) serveStudy(`a${n}`, sliceBytes(n));
}

const shownSlices = () => within(screen.getByLabelText("Image state"));

beforeEach(() => {
  data = new Map();
  report = undefined;
  vi.mocked(readDataSet)
    .mockReset()
    .mockImplementation((imageId) => data.get(Number(/^dicomfile:(\d+)/.exec(imageId)?.[1])));
  vi.mocked(showStudy)
    .mockReset()
    .mockImplementation(async () => {
      report?.(viewState({ imageId: "dicomfile:3", sliceCount: 1 }));
      return loadedOf(3);
    });
  vi.mocked(loadObject)
    .mockReset()
    .mockImplementation(async (bytes) => loadedOf(instanceOf(bytes)));
  vi.mocked(showSlices).mockReset().mockResolvedValue(undefined);
  vi.mocked(purge).mockReset();
  vi.mocked(subscribe)
    .mockReset()
    .mockImplementation((listener) => {
      report = listener;
      return () => undefined;
    });
  for (let n = 1; n <= 8; n += 1) data.set(n, sliceData(n));
});

describe("the series of the opened object (TC-020.8 to TC-020.10, SR-017 AC 3)", () => {
  it("shows the opened slice first, then fetches the others through the module endpoint only, and stacks all five in position order", async () => {
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) => {
      requests.push(`${request.method} ${request.url}`);
    });
    fiveSlices();
    renderPage("a3");

    await waitFor(() => expect(lastStack()).toHaveLength(5));
    server.events.removeAllListeners();
    expect(lastStack()).toEqual([1, 2, 3, 4, 5].map((n) => `dicomfile:${n}`));
    // Only the entry's attachments, the signed-in user, and the study endpoint of each slice.
    expect(requests.sort()).toEqual(
      [
        `GET ${LIST_URL}`,
        `GET ${API}/me`,
        ...[1, 2, 3, 4, 5].map((n) => `GET ${STUDY_URL(`a${n}`)}`),
      ].sort()
    );
    expect(showStudy).toHaveBeenCalledTimes(1);
    expect(loadObject).toHaveBeenCalledTimes(4);
  });

  it("orders shuffled slices by position whatever the order they arrive in or their Instance Numbers", async () => {
    serveList([1, 2, 3, 4, 5].map((n) => attachment(`a${n}`)));
    // Instance Numbers run against the positions: slice n sits at z = 10 * (6 - n).
    for (let n = 1; n <= 5; n += 1) {
      data.set(n, sliceData(n, SERIES, { ImagePositionPatient: [0, 0, 10 * (6 - n)] }));
      serveStudy(`a${n}`, sliceBytes(n));
    }
    renderPage("a3");
    await waitFor(() => expect(lastStack()).toHaveLength(5));
    expect(lastStack()).toEqual([5, 4, 3, 2, 1].map((n) => `dicomfile:${n}`));
    expect(screen.queryByText(/Slice order taken from instance numbers/)).not.toBeInTheDocument();
  });

  it("renders the opened slice before any other fetch completes or even starts (SR-026 AC 3)", async () => {
    fiveSlices();
    const requested: string[] = [];
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    for (const n of [1, 2, 4, 5]) {
      server.use(
        http.get(STUDY_URL(`a${n}`), async () => {
          requested.push(`a${n}`);
          await hold;
          return new HttpResponse(sliceBytes(n), {
            headers: { "Content-Type": "application/dicom" },
          });
        })
      );
    }
    renderPage("a3");

    expect(await screen.findByLabelText("Image state")).toBeInTheDocument();
    expect(showStudy).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(requested.length).toBeGreaterThan(0));
    // The others are still being fetched: nothing of them is loaded or stacked yet.
    expect(loadObject).not.toHaveBeenCalled();
    expect(showSlices).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(lastStack()).toHaveLength(5));
  });

  it("starts no fetch of another slice before the viewport has reported the opened image as drawn (QA-R1-3)", async () => {
    fiveSlices();
    // `showStudy` resolves once the render is requested; the first state comes with the frame.
    vi.mocked(showStudy).mockResolvedValue(loadedOf(3));
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) => requests.push(request.url));
    renderPage("a3");
    await waitFor(() => expect(showStudy).toHaveBeenCalled());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(requests.filter((url) => url.includes("/studies/") && !url.endsWith("/a3"))).toEqual([]);
    await act(async () => report!(viewState({ imageId: "dicomfile:3", sliceCount: 1 })));
    await waitFor(() => expect(lastStack()).toHaveLength(5));
    server.events.removeAllListeners();
  });

  it("fetches at most four attachments at the same time", async () => {
    serveList([...Array(8).keys()].map((i) => attachment(`a${i + 1}`)));
    let inFlight = 0;
    let most = 0;
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    serveStudy("a3", sliceBytes(3));
    for (const n of [1, 2, 4, 5, 6, 7, 8]) {
      server.use(
        http.get(STUDY_URL(`a${n}`), async () => {
          inFlight += 1;
          most = Math.max(most, inFlight);
          await hold;
          inFlight -= 1;
          return new HttpResponse(sliceBytes(n), {
            headers: { "Content-Type": "application/dicom" },
          });
        })
      );
    }
    renderPage("a3");
    await waitFor(() => expect(inFlight).toBe(4));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(most).toBe(4);
    release();
    await waitFor(() => expect(lastStack()).toHaveLength(8));
    expect(most).toBe(4);
  });

  it("keeps the objects of another series out of the stack, unread and undecoded", async () => {
    serveList([1, 2, 3, 4, 5].map((n) => attachment(`a${n}`)));
    for (const n of [1, 2, 3]) serveStudy(`a${n}`, sliceBytes(n));
    // Two objects of another series, one of them in an encoding the viewer cannot show: it is not
    // judged, because it is not part of the series that was opened.
    serveStudy("a4", sliceBytes(4, "1.2.840.99.2"));
    serveStudy(
      "a5",
      withTransferSyntax(new Uint8Array(sliceBytes(5, "1.2.840.99.2")), "1.2.840.10008.1.2.4.50")
    );
    renderPage("a3");
    await waitFor(() => expect(lastStack()).toHaveLength(3));
    expect(lastStack()).toEqual([1, 2, 3].map((n) => `dicomfile:${n}`));
    expect(loadObject).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByText("Loading")).not.toBeInTheDocument());
  });

  it("does not fetch attachments that are not DICOM, or are another patient's, or the opened one again", async () => {
    serveList([
      attachment("a1"),
      attachment("a2", "image/png"),
      attachment("a3"),
      attachment("a4", "application/dicom", OTHER_PATIENT),
    ]);
    serveStudy("a1", sliceBytes(1));
    serveStudy("a3", sliceBytes(3));
    renderPage("a3");
    await waitFor(() => expect(lastStack()).toEqual(["dicomfile:1", "dicomfile:3"]));
    expect(loadObject).toHaveBeenCalledTimes(1);
  });

  it("fetches no other attachment when the opened object names no series", async () => {
    fiveSlices();
    data.set(3, { InstanceNumber: 3 });
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) => requests.push(request.url));
    renderPage("a3");
    await screen.findByLabelText("Image state");
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    server.events.removeAllListeners();
    expect(requests.filter((url) => url.includes("/studies/"))).toEqual([STUDY_URL("a3")]);
    expect(showSlices).not.toHaveBeenCalled();
    expect(screen.queryByText("Loading")).not.toBeInTheDocument();
  });
});

describe("the frame order of a multi-frame object on its own (TC-020.8)", () => {
  const frames = (z: number[]) => ({
    imageIds: ["dicomfile:3", "dicomfile:3?frame=2", "dicomfile:3?frame=3"],
    dataSet: {
      SeriesInstanceUID: SERIES,
      SharedFunctionalGroupsSequence: [
        { PlaneOrientationSequence: [{ ImageOrientationPatient: AXIAL }] },
      ],
      PerFrameFunctionalGroupsSequence: z.map((value) => ({
        PlanePositionSequence: [{ ImagePositionPatient: [0, 0, value] }],
      })),
    },
  });

  it("shows the notice at once when the frame positions do not run one way, and fetches nothing else", async () => {
    serveList([attachment("a3")]);
    serveStudy("a3", sliceBytes(3));
    vi.mocked(showStudy).mockImplementation(async () => {
      report?.(viewState({ imageId: "dicomfile:3", sliceCount: 3 }));
      return frames([0, 10, 5]);
    });
    renderPage("a3");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Slice order is the order of the frames in the file"
    );
    expect(showSlices).not.toHaveBeenCalled();
  });

  it("shows no notice when the frame positions run one way", async () => {
    serveList([attachment("a3")]);
    serveStudy("a3", sliceBytes(3));
    vi.mocked(showStudy).mockImplementation(async () => {
      report?.(viewState({ imageId: "dicomfile:3", sliceCount: 3 }));
      return frames([0, 5, 10]);
    });
    renderPage("a3");
    await screen.findByLabelText("Image state");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("progress and notice (TC-020.10, TC-020.8)", () => {
  it("says 'Loading k of n' while slices arrive and nothing once all are in; the slice count is the loaded ones", async () => {
    fiveSlices();
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get(STUDY_URL("a5"), async () => {
        await hold;
        return new HttpResponse(sliceBytes(5), {
          headers: { "Content-Type": "application/dicom" },
        });
      })
    );
    renderPage("a3");
    await waitFor(() => expect(lastStack()).toHaveLength(4));
    expect(shownSlices().getByText("Loading").nextElementSibling).toHaveTextContent("4 of 5");

    release();
    await waitFor(() => expect(lastStack()).toHaveLength(5));
    await waitFor(() => expect(screen.queryByText("Loading")).not.toBeInTheDocument());
  });

  it("shows the notice, with its reasons, when the geometry cannot order the slices, and orders by Instance Number", async () => {
    serveList([1, 2, 3].map((n) => attachment(`a${n}`)));
    for (let n = 1; n <= 3; n += 1) serveStudy(`a${n}`, sliceBytes(n));
    data.set(1, sliceData(1, SERIES, { ImagePositionPatient: undefined }));
    // Slice 2 sits where slice 3 does: the position along the normal cannot order them.
    data.set(2, sliceData(2, SERIES, { ImagePositionPatient: [0, 0, 30] }));
    renderPage("a3");
    await waitFor(() => expect(lastStack()).toHaveLength(3));
    expect(lastStack()).toEqual([1, 2, 3].map((n) => `dicomfile:${n}`));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Slice order taken from instance numbers");
    expect(alert).toHaveTextContent("no image position: instance 1");
    expect(alert).toHaveTextContent("slices share a position: instance 2, instance 3");
  });

  it("shows no notice when the geometry orders the slices", async () => {
    fiveSlices();
    renderPage("a3");
    await waitFor(() => expect(lastStack()).toHaveLength(5));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("fail closed (TC-020.9, RISK-003)", () => {
  async function refused(message: string | RegExp) {
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "DICOM image" })).not.toBeInTheDocument();
    await waitFor(() => expect(purge).toHaveBeenCalled());
  }

  it("refuses the whole series when a slice of it cannot be decoded (a truncated slice)", async () => {
    fiveSlices();
    vi.mocked(loadObject).mockImplementation(async (bytes) => {
      if (instanceOf(bytes) === 4) throw new DecodeError();
      return loadedOf(instanceOf(bytes));
    });
    renderPage("a3");
    await refused("The series cannot be shown: slice a4.dcm could not be decoded");
  });

  it("refuses the whole series when a slice of it is in an encoding the viewer does not show", async () => {
    fiveSlices();
    // JPEG Baseline, with the series of the opened object named in its header.
    const baseline = new Uint8Array(sliceBytes(2));
    serveStudy("a2", withTransferSyntax(baseline, "1.2.840.10008.1.2.4.50"));
    renderPage("a3");
    await refused(
      "The series cannot be shown: slice a2.dcm is in an encoding that cannot be shown (1.2.840.10008.1.2.4.50)"
    );
  });

  it("refuses the series when a slice's data set cannot be read", async () => {
    fiveSlices();
    vi.mocked(loadObject).mockRejectedValueOnce(new IdentityUnreadableError());
    renderPage("a3");
    await refused(/The series cannot be shown: the identity of slice a\d\.dcm could not be read/);
  });

  it("refuses the series when an object does not name its series, since it cannot be shown to be another one", async () => {
    fiveSlices();
    serveStudy("a2", sliceBytes(2, null));
    renderPage("a3");
    await refused("The series cannot be shown: slice a2.dcm does not name its series");
  });

  it("refuses the series when the geometry is ambiguous and the Instance Numbers cannot order it", async () => {
    serveList([1, 2, 3].map((n) => attachment(`a${n}`)));
    for (let n = 1; n <= 3; n += 1) serveStudy(`a${n}`, sliceBytes(n));
    data.set(1, { SeriesInstanceUID: SERIES }); // no position, no orientation, no Instance Number
    renderPage("a3");
    await refused(/The series cannot be shown: its slice geometry is ambiguous/);
  });

  it.each([
    [500, "The series cannot be shown: slice a4.dcm could not be loaded"],
    [403, "The series cannot be shown: slice a4.dcm is not accessible"],
  ])(
    "refuses the series when a slice's fetch answers %i, instead of showing it with a hole",
    async (status, message) => {
      fiveSlices();
      server.use(
        http.get(STUDY_URL("a4"), () =>
          HttpResponse.json(
            { type: "/errors/x", title: "x", status },
            { status, headers: { "Content-Type": "application/problem+json" } }
          )
        )
      );
      renderPage("a3");
      await refused(message);
    }
  );

  it("sends a slice fetch answering 401 to the sign-in path, by invalidating the me query (QA-R2-1 of TASK-243)", async () => {
    fiveSlices();
    server.use(
      http.get(STUDY_URL("a4"), () =>
        HttpResponse.json(
          { type: "/errors/unauthenticated", title: "Unauthenticated", status: 401 },
          { status: 401, headers: { "Content-Type": "application/problem+json" } }
        )
      )
    );
    const { invalidate } = renderPage("a3");
    await refused("Your session has ended. Sign in again.");
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.me }));
  });

  it("names the slice, not the opened image or the user's access, whatever the slice's problem body says (QA-R1-5)", async () => {
    fiveSlices();
    server.use(
      http.get(STUDY_URL("a2"), () =>
        HttpResponse.json(
          { type: "/errors/x", title: "x" },
          { status: 404, headers: { "Content-Type": "application/problem+json" } }
        )
      )
    );
    renderPage("a3");
    await refused("The series cannot be shown: slice a2.dcm is not accessible");
    expect(screen.queryByText("This study was not found")).not.toBeInTheDocument();
  });

  it("refuses the series when the stack cannot be set for a slice that arrived (F6)", async () => {
    fiveSlices();
    vi.mocked(showSlices).mockRejectedValue(new DecodeError());
    renderPage("a3");
    await refused(/The series cannot be shown: slice a\d\.dcm could not be decoded/);
  });
});

describe("the identity follows the slice on screen (TC-020.7, SR-017 AC 12)", () => {
  it("reads the data set of the image that is drawn, and its frame, whatever slice that is", async () => {
    fiveSlices();
    data.set(1, sliceData(1, SERIES, { PatientID: "ID-ONE", ImageLaterality: "L" }));
    data.set(4, sliceData(4, SERIES, { PatientID: "ID-FOUR", ImageLaterality: "R" }));
    renderPage("a3");
    await waitFor(() => expect(lastStack()).toHaveLength(5));

    act(() => report!(viewState({ imageId: "dicomfile:4", sliceIndex: 3, sliceCount: 5 })));
    const panel = await screen.findByRole("region", { name: "Study identity" });
    expect(within(panel).getByText("Patient ID").nextElementSibling).toHaveTextContent("ID-FOUR");
    expect(within(panel).getByText("Laterality").nextElementSibling).toHaveTextContent("R");
    act(() => report!(viewState({ imageId: "dicomfile:1", sliceIndex: 0, sliceCount: 5 })));
    expect(within(panel).getByText("Patient ID").nextElementSibling).toHaveTextContent("ID-ONE");
    expect(within(panel).getByText("Laterality").nextElementSibling).toHaveTextContent("L");
    expect(readDataSet).toHaveBeenLastCalledWith("dicomfile:1");
  });

  it("reads the frame of a multi-frame object that is not the first of the series by its frame index, not its place in the stack (QA-R1-4, I2)", async () => {
    fiveSlices();
    const anatomy = (laterality: string) => ({
      FrameAnatomySequence: [{ FrameLaterality: laterality }],
    });
    data.set(5, {
      SeriesInstanceUID: SERIES,
      InstanceNumber: 5,
      ImagePositionPatient: undefined,
      PerFrameFunctionalGroupsSequence: [anatomy("L"), anatomy("R")],
    });
    renderPage("a3");
    await waitFor(() => expect(lastStack()).toHaveLength(5));
    // Frame 2 of object 5, drawn at stack index 3: the frame index, 1, picks its laterality.
    act(() =>
      report!(
        viewState({ imageId: "dicomfile:5?frame=2", sliceIndex: 3, frameIndex: 1, sliceCount: 6 })
      )
    );
    const panel = await screen.findByRole("region", { name: "Study identity" });
    expect(within(panel).getByText("Laterality").nextElementSibling).toHaveTextContent("R");
  });

  it("refuses the study when the slice that is drawn has no readable data set", async () => {
    fiveSlices();
    renderPage("a3");
    await waitFor(() => expect(lastStack()).toHaveLength(5));
    data.delete(2);
    act(() => report!(viewState({ imageId: "dicomfile:2", sliceIndex: 1, sliceCount: 5 })));
    expect(
      await screen.findByText("The identity of this study could not be read")
    ).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "DICOM image" })).not.toBeInTheDocument();
  });
});

/** The bytes with the Transfer Syntax UID of the file meta group replaced by one of the same length class. */
function withTransferSyntax(bytes: Uint8Array, uid: string): ArrayBuffer {
  const old = "1.2.840.10008.1.2.1";
  const text = new TextDecoder().decode(bytes);
  const at = text.indexOf(old);
  const padded = uid.length % 2 ? `${uid}\0` : uid;
  const out = new Uint8Array(bytes);
  // Same element, new value: the length field is the two bytes before the value.
  const encoder = new TextEncoder();
  const before = out.slice(0, at - 2);
  const after = out.slice(at + old.length + 1);
  return new Uint8Array([...before, padded.length & 255, 0, ...encoder.encode(padded), ...after])
    .buffer;
}

import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../tests/setup";
import { purge, readDataSet, showStudy, subscribe, type ViewState } from "./cornerstone";
import { dicomBytes } from "./testFixtures";
import { viewState } from "./testViewState";
import ViewerPage from "./ViewerPage";
import { Viewport } from "./Viewport";

// TC-020.7 (SR-017 AC 12; RISK-003 information control; RISK-002): the identity of the displayed
// object beside the image, the MedHub patient next to it, and nothing of a previous study; and the
// extension of TC-020.3 (SR-017 AC 5; QA-R1-8): the patient-aware "Back to the entry". The adapter is
// mocked (ADR-0025 decision 9); its metadata read is checked against the real provider in
// `cornerstone.realIdentity.test.ts`.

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

const API = "http://localhost/api/v1";
const STUDY_URL = (id: string) => `${API}/modules/dicom-viewer/studies/${id}`;
const LIST_URL = `${API}/clinical-entries/e1/attachments`;
const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const EXPLICIT_LE = "1.2.840.10008.1.2.1";

/** Study A: patient "Alpha" of P1; study B: patient "Beta" of P2, with other values throughout. */
const STUDY_A = {
  PatientName: { Alphabetic: "Alpha^Anna^^^" },
  PatientID: "A-ID-1",
  PatientBirthDate: "19700131",
  StudyDate: "20200101",
  StudyDescription: "Alpha study",
  SeriesNumber: 11,
  SeriesDescription: "Alpha series",
  ImageLaterality: "L",
  ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
};
const STUDY_B = {
  PatientName: { Alphabetic: "Beta^Boris^^^" },
  PatientID: "B-ID-2",
  PatientBirthDate: "UNKNOWN",
  StudyDate: "20210202",
  StudyDescription: "Beta study",
  SeriesNumber: 22,
  SeriesDescription: "Beta series",
  Laterality: "R",
  PatientOrientation: ["R", "H"],
};

function attachment(id: string, patientId: string) {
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

function account(userType: string, id: string, firstName: string | null, surname: string | null) {
  return {
    id,
    email: "u@example.test",
    userType,
    state: "ACTIVE",
    firstName,
    surname,
    dateOfBirth: null,
    createdAt: "2026-01-01T00:00:00Z",
    mustChangePassword: false,
  };
}

const patientUser = (id = P1) => account("PATIENT", id, "Pat", "Alpha");
const doctorUser = () => account("DOCTOR", "dddddddd-dddd-4ddd-8ddd-dddddddddddd", "Doc", "Tor");

function summary(id: string, firstName: string | null, surname: string | null) {
  return { id, firstName, surname, dateOfBirth: null };
}

function serve(
  options: {
    attachments?: unknown;
    list?: "fail";
    me?: unknown;
    patients?: unknown;
  } = {}
) {
  server.use(
    http.get(LIST_URL, () =>
      options.list === "fail"
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.json(
            (options.attachments ?? [attachment("a1", P1), attachment("a2", P2)]) as never
          )
    ),
    http.get(`${API}/me`, () => HttpResponse.json((options.me ?? patientUser()) as never)),
    http.get(`${API}/clinical-entries/patients`, () =>
      HttpResponse.json((options.patients ?? [summary(P1, "Anna", "Alpha")]) as never)
    )
  );
}

function serveStudy(id: string, status?: number) {
  server.use(
    http.get(STUDY_URL(id), () =>
      status
        ? HttpResponse.json(
            { type: "/errors/denied", title: "denied", status },
            { status, headers: { "Content-Type": "application/problem+json" } }
          )
        : new HttpResponse(dicomBytes(EXPLICIT_LE), {
            headers: { "Content-Type": "application/dicom" },
          })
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

function renderPage(initialEntries: unknown[] = ["/modules/dicom-viewer/entries/e1/studies/a1"]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries as string[]}>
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
  return { client, ...view };
}

/** The value shown next to a label of the identity panel. */
function valueOf(label: string): string | null {
  const term = within(screen.getByRole("region", { name: "Study identity" })).getByText(label);
  return term.nextElementSibling?.textContent ?? null;
}

/** The listener of the viewport's current subscription, as the real adapter would call it. */
let report: ((state: ViewState) => void) | undefined;

/** What the adapter does once an object is on screen: it reports the state of the image it drew. */
const onScreen = () => report?.(viewState({ imageId: "dicomfile:1", sliceCount: 1 }));

/** A `showStudy` that settles when `settle` is called, and then has drawn the object. */
function pendingStudy() {
  let settle!: () => void;
  const promise = new Promise<undefined>((resolve) => {
    settle = () => {
      onScreen();
      resolve(undefined);
    };
  });
  return { promise, settle };
}

beforeEach(() => {
  serve();
  serveStudy("a1");
  serveStudy("a2");
  vi.mocked(readDataSet).mockReset().mockReturnValue(STUDY_A);
  vi.mocked(showStudy)
    .mockReset()
    .mockImplementation(async () => {
      onScreen();
      return undefined;
    });
  vi.mocked(purge).mockReset();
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

describe("the identity panel (TC-020.7, SR-017 AC 12)", () => {
  it("shows every AC 12 value of the object, each labelled, beside the image and not over it", async () => {
    renderPage();
    const image = await screen.findByRole("img", { name: "DICOM image" });
    const panel = await screen.findByRole("region", { name: "Study identity" });

    expect(valueOf("Patient's Name")).toBe("Alpha, Anna");
    expect(valueOf("Patient ID")).toBe("A-ID-1");
    expect(valueOf("Patient's Birth Date")).toBe("1970-01-31");
    expect(valueOf("Study Date")).toBe("20200101");
    expect(valueOf("Study Description")).toBe("Alpha study");
    expect(valueOf("Series Number")).toBe("11");
    expect(valueOf("Series Description")).toBe("Alpha series");
    expect(valueOf("Laterality")).toBe("L");
    expect(valueOf("Orientation")).toBe("top A, bottom P, left R, right L");
    // In the same view, as a sibling of the image, never inside the element Cornerstone draws in.
    expect(image.contains(panel)).toBe(false);
    expect(panel.contains(image)).toBe(false);
    expect(image.parentElement?.parentElement).toBe(panel.parentElement?.parentElement);
  });

  it("has the panel's column beside the image from the first render, before the identity is read (the browser run squeezed the picture when it appeared later)", async () => {
    vi.mocked(showStudy).mockReturnValue(new Promise<undefined>(() => undefined));
    renderPage();
    const image = await screen.findByRole("img", { name: "DICOM image" });
    const slot = screen.getByTestId("identity-slot");
    expect(slot).toBeEmptyDOMElement();
    expect(slot.parentElement).toBe(image.parentElement?.parentElement);
  });

  it("puts the orientation markers on the four edges of the image", async () => {
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(screen.getByTestId("marker-top")).toHaveTextContent("A");
    expect(screen.getByTestId("marker-bottom")).toHaveTextContent("P");
    expect(screen.getByTestId("marker-left")).toHaveTextContent("R");
    expect(screen.getByTestId("marker-right")).toHaveTextContent("L");
    const image = screen.getByRole("img", { name: "DICOM image" });
    expect(image.parentElement).toContainElement(screen.getByTestId("marker-top"));
  });

  it("says 'not in file' for every value the object lacks, shows no markers, and fills nothing in", async () => {
    vi.mocked(readDataSet).mockReturnValue({});
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });

    for (const label of [
      "Patient's Name",
      "Patient ID",
      "Patient's Birth Date",
      "Study Date",
      "Study Description",
      "Series Number",
      "Series Description",
      "Laterality",
      "Orientation",
    ]) {
      expect(valueOf(label)).toBe("not in file");
    }
    expect(screen.queryByTestId("marker-top")).not.toBeInTheDocument();
  });

  it("shows a valid birth date as YYYY-MM-DD and an invalid one exactly as stored", async () => {
    vi.mocked(readDataSet).mockReturnValue({ PatientBirthDate: "19800229" });
    const first = renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(valueOf("Patient's Birth Date")).toBe("1980-02-29");
    first.unmount();

    vi.mocked(readDataSet).mockReturnValue({ PatientBirthDate: "19810229" });
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(valueOf("Patient's Birth Date")).toBe("19810229");
  });

  it("refuses the study, with no image and no identity, when the data set of the object cannot be read (QA-R1-7)", async () => {
    vi.mocked(readDataSet).mockReturnValue(undefined);
    renderPage();
    expect(
      await screen.findByText("The identity of this study could not be read")
    ).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Study identity" })).not.toBeInTheDocument();
    // The way back stays, and the viewport is purged.
    expect(screen.getByRole("link", { name: "Back to the entry" })).toHaveAttribute(
      "href",
      `/patients/${P1}/clinical-entries`
    );
    expect(purge).toHaveBeenCalled();
  });

  it("shows the panel only once the object is on screen, and reads the data set after that", async () => {
    const study = pendingStudy();
    vi.mocked(showStudy).mockReturnValue(study.promise);
    renderPage();
    await waitFor(() => expect(showStudy).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "Study identity" })).not.toBeInTheDocument();
    expect(readDataSet).not.toHaveBeenCalled();

    await act(async () => study.settle());
    expect(await screen.findByRole("region", { name: "Study identity" })).toBeInTheDocument();
  });
});

describe("the MedHub patient (TC-020.7, SR-017 AC 12; RISK-002)", () => {
  it("is labelled apart from the DICOM values and shows the signed-in patient's own name", async () => {
    renderPage();
    const panel = await screen.findByRole("region", { name: "Study identity" });
    const dicom = within(panel).getByText("Patient's Name");
    const medhub = within(panel).getByText("MedHub patient");
    expect(medhub.nextElementSibling).toHaveTextContent("Pat Alpha");
    // Another group, so the two names are told apart at a glance and by a screen reader.
    expect(within(panel).getByLabelText("In the DICOM file")).toContainElement(dicom);
    expect(within(panel).getByLabelText("In MedHub")).toContainElement(medhub);
    expect(within(panel).getByLabelText("In the DICOM file")).not.toContainElement(medhub);
  });

  it("shows a deliberate mismatch: DICOM 'Alpha, Anna' next to MedHub 'Mismatch Person'", async () => {
    serve({ me: patientUser(), attachments: [attachment("a1", P1)] });
    server.use(
      http.get(`${API}/me`, () => HttpResponse.json(account("PATIENT", P1, "Mismatch", "Person")))
    );
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(valueOf("Patient's Name")).toBe("Alpha, Anna");
    expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent(
      "Mismatch Person"
    );
  });

  it("is, for a doctor, the consented patient of the attachment's patientId", async () => {
    serve({
      me: doctorUser(),
      patients: [summary(P2, "Wrong", "Patient"), summary(P1, "Anna", "Alpha")],
    });
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent("Anna Alpha");
  });

  it.each([
    ["a patient whose id is not the attachment's patient", () => serve({ me: patientUser(P2) })],
    [
      "a doctor without that patient among the consented ones",
      () => serve({ me: doctorUser(), patients: [summary(P2, "B", "B")] }),
    ],
    [
      "a doctor whose patient has no name",
      () => serve({ me: doctorUser(), patients: [summary(P1, null, null)] }),
    ],
    ["a patient without a name", () => serve({ me: account("PATIENT", P1, null, null) })],
    [
      "another role",
      () => serve({ me: account("ADMIN", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Ad", "Min") }),
    ],
    [
      "a failed patients request",
      () => {
        serve({ me: doctorUser() });
        server.use(
          http.get(
            `${API}/clinical-entries/patients`,
            () => new HttpResponse(null, { status: 500 })
          )
        );
      },
    ],
    [
      "a failed me request",
      () => {
        serve();
        server.use(http.get(`${API}/me`, () => new HttpResponse(null, { status: 500 })));
      },
    ],
  ])("is 'unknown', never a guess, for %s", async (_case, arrange) => {
    arrange();
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    await waitFor(() =>
      expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent("unknown")
    );
    expect(screen.queryByRole("img")).toBeInTheDocument();
  });

  it("reads nothing from the route but the entry id and the attachment id", async () => {
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) => {
      requests.push(`${request.method} ${request.url}`);
    });
    serve({ me: doctorUser() });
    // A URL and a router state that name another patient and another attachment's patient.
    renderPage([
      {
        pathname: "/modules/dicom-viewer/entries/e1/studies/a1",
        search: `?patientId=${P2}&patient=Beta`,
        state: { patientId: P2, patientName: "Beta Boris" },
      },
    ]);
    await screen.findByRole("region", { name: "Study identity" });
    await waitFor(() =>
      expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent("Anna Alpha")
    );
    server.events.removeAllListeners();
    expect(requests.sort()).toEqual(
      [
        `GET ${STUDY_URL("a1")}`,
        `GET ${LIST_URL}`,
        `GET ${API}/me`,
        `GET ${API}/clinical-entries/patients`,
      ].sort()
    );
  });

  it("refuses to display an attachment that is not in the entry's list: no image, no pairing", async () => {
    serve({ attachments: [attachment("a2", P2)] });
    renderPage();
    expect(await screen.findByText("This study was not found in this entry")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Study identity" })).not.toBeInTheDocument();
    expect(showStudy).not.toHaveBeenCalled();
  });

  it("does not show the image before the list has answered", async () => {
    let answer!: () => void;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.get(LIST_URL, async () => {
        await gate;
        return HttpResponse.json([attachment("a1", P1)]);
      })
    );
    renderPage();
    await screen.findByLabelText("Loading");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50)); // the study itself has arrived
    });
    expect(showStudy).not.toHaveBeenCalled();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();

    await act(async () => answer());
    expect(await screen.findByRole("img", { name: "DICOM image" })).toBeInTheDocument();
  });

  it.each([
    ["a server error", () => serve({ list: "fail" })],
    ["a network failure", () => server.use(http.get(LIST_URL, () => HttpResponse.error()))],
  ])(
    "still shows the image, with 'unknown (could not be checked)', after %s of the list request",
    async (_case, arrange) => {
      arrange();
      renderPage();
      await screen.findByRole("region", { name: "Study identity" });
      expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent(
        "unknown (could not be checked)"
      );
      expect(screen.getByRole("img", { name: "DICOM image" })).toBeInTheDocument();
    }
  );

  it.each([[403], [404]])(
    "refuses the study, like an attachment that is not in the list, when the list answers %s (QA-R1-6)",
    async (status) => {
      server.use(
        http.get(LIST_URL, () =>
          HttpResponse.json(
            { type: "/errors/denied", title: "denied", status },
            { status, headers: { "Content-Type": "application/problem+json" } }
          )
        )
      );
      renderPage();
      expect(await screen.findByText("This study was not found in this entry")).toBeInTheDocument();
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Study identity" })).not.toBeInTheDocument();
      expect(showStudy).not.toHaveBeenCalled();
      expect(screen.getByRole("link", { name: "Back to your profile" })).toHaveAttribute(
        "href",
        "/profile"
      );
    }
  );

  it.each([[403], [404]])(
    "refuses the study when the list answers %s with a problem body that has no status of its own (QA-R2-4)",
    async (status) => {
      server.use(
        http.get(LIST_URL, () =>
          HttpResponse.json(
            { type: "/errors/denied", title: "denied" },
            { status, headers: { "Content-Type": "application/problem+json" } }
          )
        )
      );
      renderPage();
      expect(await screen.findByText("This study was not found in this entry")).toBeInTheDocument();
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
      expect(showStudy).not.toHaveBeenCalled();
    }
  );

  it.each([[400], [410], [422]])(
    "treats a %s of the list as a temporary failure: the image is shown, the MedHub patient is 'unknown (could not be checked)' (QA-R2-3, N25; SR-017 AC 12)",
    async (status) => {
      server.use(
        http.get(LIST_URL, () =>
          HttpResponse.json(
            { type: "/errors/other", title: "other", status },
            { status, headers: { "Content-Type": "application/problem+json" } }
          )
        )
      );
      renderPage();
      await screen.findByRole("region", { name: "Study identity" });
      expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent(
        "unknown (could not be checked)"
      );
      expect(screen.getByRole("img", { name: "DICOM image" })).toBeInTheDocument();
    }
  );

  it("says plain 'unknown', not 'could not be checked', when the list answered but no name resolves", async () => {
    serve({ me: patientUser(P2) });
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    await waitFor(() =>
      expect(screen.getByText("MedHub patient").nextElementSibling?.textContent).toBe("unknown")
    );
  });
});

describe("a study change shows nothing of the previous study (TC-020.7, SR-017 AC 12; RISK-003, RISK-002)", () => {
  it("shows only B's values and B's MedHub patient after A, at no render the values of A", async () => {
    serve({
      me: doctorUser(),
      patients: [summary(P1, "Anna", "Alpha"), summary(P2, "Boris", "Beta")],
    });
    vi.mocked(readDataSet).mockReset().mockReturnValueOnce(STUDY_A).mockReturnValueOnce(STUDY_B);
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    await waitFor(() =>
      expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent("Anna Alpha")
    );
    expect(valueOf("Patient's Birth Date")).toBe("1970-01-31");

    // Record what the document says after every change from the moment B is requested.
    const snapshots: string[] = [];
    const observer = new MutationObserver(() => snapshots.push(document.body.textContent ?? ""));
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    await userEvent.setup().click(screen.getByRole("button", { name: "next study" }));
    snapshots.push(document.body.textContent ?? ""); // directly after the click's render
    await waitFor(() => expect(valueOf("Patient ID")).toBe("B-ID-2"));
    await waitFor(() =>
      expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent("Boris Beta")
    );
    observer.disconnect();

    expect(valueOf("Patient's Name")).toBe("Beta, Boris");
    expect(valueOf("Patient's Birth Date")).toBe("UNKNOWN");
    expect(valueOf("Study Date")).toBe("20210202");
    expect(valueOf("Series Number")).toBe("22");
    expect(valueOf("Laterality")).toBe("R");
    expect(valueOf("Orientation")).toBe("top F, bottom H, left L, right R");
    expect(snapshots.length).toBeGreaterThan(2);
    for (const text of snapshots) {
      for (const a of [
        "Alpha",
        "Anna",
        "A-ID-1",
        "1970-01-31",
        "19700131",
        "20200101",
        "Alpha series",
      ]) {
        expect(text).not.toContain(a);
      }
    }
  });

  it("shows no panel for B until B's object is on screen, and none of A's markers", async () => {
    vi.mocked(readDataSet).mockReset().mockReturnValueOnce(STUDY_A).mockReturnValueOnce(STUDY_B);
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(screen.getByTestId("marker-right")).toHaveTextContent("L");

    const study = pendingStudy();
    vi.mocked(showStudy).mockReturnValueOnce(study.promise);
    await userEvent.setup().click(screen.getByRole("button", { name: "next study" }));
    await waitFor(() => expect(showStudy).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("region", { name: "Study identity" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("marker-right")).not.toBeInTheDocument();
    expect(readDataSet).toHaveBeenCalledTimes(1); // B's data set is not read before B is shown

    await act(async () => study.settle());
    expect(await screen.findByTestId("marker-right")).toHaveTextContent("R");
    expect(valueOf("Patient ID")).toBe("B-ID-2");
  });

  it("shows no identity of the previous bytes when the same viewport gets new bytes", async () => {
    vi.mocked(readDataSet).mockReset().mockReturnValueOnce(STUDY_A).mockReturnValueOnce(STUDY_B);
    const name = { name: null, loading: false, unchecked: false };
    const view = render(
      <Viewport
        bytes={dicomBytes(EXPLICIT_LE)}
        medhub={name}
        siblings={[]}
        onError={() => undefined}
      />
    );
    await screen.findByRole("region", { name: "Study identity" });
    expect(valueOf("Patient ID")).toBe("A-ID-1");

    const study = pendingStudy();
    vi.mocked(showStudy).mockReturnValueOnce(study.promise);
    view.rerender(
      <Viewport
        bytes={dicomBytes("1.2.840.10008.1.2")}
        medhub={name}
        siblings={[]}
        onError={() => undefined}
      />
    );
    await waitFor(() => expect(showStudy).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("region", { name: "Study identity" })).not.toBeInTheDocument();
    await act(async () => study.settle());
    await waitFor(() => expect(valueOf("Patient ID")).toBe("B-ID-2"));
  });
});

describe("Back to the entry (TC-020.3 extension, SR-017 AC 5; QA-R1-8)", () => {
  const ENTRIES = `/patients/${P1}/clinical-entries`;

  it("on a refusal is a link to the patient the list names, opened with no history", async () => {
    serveStudy("a1", 403);
    renderPage();
    expect(await screen.findByText("You do not have access to this study")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Back to the entry" })).toHaveAttribute(
      "href",
      ENTRIES
    );
    expect(screen.queryByRole("button", { name: "Back to the entry" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Back to your profile" })).not.toBeInTheDocument();
  });

  it("on a refusal ignores the URL and the router state when they name another patient", async () => {
    serveStudy("a1", 404);
    renderPage([
      "/patients/" + P2 + "/clinical-entries",
      {
        pathname: "/modules/dicom-viewer/entries/e1/studies/a1",
        search: `?patientId=${P2}`,
        state: { patientId: P2 },
      },
    ]);
    expect(await screen.findByText("This study was not found")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Back to the entry" })).toHaveAttribute(
      "href",
      ENTRIES
    );
  });

  it("is the same link on the displayed view", async () => {
    renderPage();
    await screen.findByRole("img", { name: "DICOM image" });
    expect(await screen.findByRole("link", { name: "Back to the entry" })).toHaveAttribute(
      "href",
      ENTRIES
    );
  });

  it("follows the patient of each study when the study changes", async () => {
    renderPage();
    expect(await screen.findByRole("link", { name: "Back to the entry" })).toHaveAttribute(
      "href",
      ENTRIES
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "next study" }));
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Back to the entry" })).toHaveAttribute(
        "href",
        `/patients/${P2}/clinical-entries`
      )
    );
  });

  it("falls back to the history step when the list request fails (refusal and displayed view)", async () => {
    serve({ list: "fail" });
    serveStudy("a1", 403);
    const view = renderPage([
      "/patients/p1/clinical-entries",
      "/modules/dicom-viewer/entries/e1/studies/a1",
    ]);
    expect(await screen.findByRole("button", { name: "Back to the entry" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Back to the entry" })).not.toBeInTheDocument();
    view.unmount();

    serveStudy("a1");
    renderPage(["/patients/p1/clinical-entries", "/modules/dicom-viewer/entries/e1/studies/a1"]);
    await screen.findByRole("img", { name: "DICOM image" });
    expect(screen.getByRole("button", { name: "Back to the entry" })).toBeInTheDocument();
  });

  it("falls back to the profile with no history when the list request fails", async () => {
    serve({ list: "fail" });
    serveStudy("a1", 403);
    renderPage();
    expect(await screen.findByRole("link", { name: "Back to your profile" })).toHaveAttribute(
      "href",
      "/profile"
    );
  });

  it("falls back, never to another attachment's patient, when the list lacks the attachment", async () => {
    serve({ attachments: [attachment("a2", P2)] });
    serveStudy("a1", 403);
    renderPage();
    expect(await screen.findByText("You do not have access to this study")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Back to your profile" })).toHaveAttribute(
      "href",
      "/profile"
    );
    expect(document.body.innerHTML).not.toContain(P2);
  });

  it("is the profile fallback, not a patient link, while the list has not answered", async () => {
    server.use(http.get(LIST_URL, () => new Promise(() => undefined)));
    serveStudy("a1", 403);
    renderPage();
    expect(await screen.findByRole("link", { name: "Back to your profile" })).toHaveAttribute(
      "href",
      "/profile"
    );
  });
});

// QA-R1-1, QA-R1-4 and QA-R1-5 of TASK-242.
describe("enhanced objects: markers follow the slice (QA-R1-1)", () => {
  const group = (cosines: number[]) => ({
    PlaneOrientationSequence: [{ ImageOrientationPatient: cosines }],
  });

  it("shows the markers of the frame on screen, from the Per-frame Functional Groups", async () => {
    vi.mocked(readDataSet).mockReturnValue({
      PerFrameFunctionalGroupsSequence: [group([1, 0, 0, 0, 1, 0]), group([0, 1, 0, 0, 0, -1])],
    });
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(screen.getByTestId("marker-right")).toHaveTextContent("L");
    expect(valueOf("Orientation")).toBe("top A, bottom P, left R, right L");

    act(() => report!(viewState({ sliceIndex: 1, frameIndex: 1, sliceCount: 2 })));
    expect(screen.getByTestId("marker-right")).toHaveTextContent("P");
    expect(screen.getByTestId("marker-top")).toHaveTextContent("H");
    expect(valueOf("Orientation")).toBe("top H, bottom F, left A, right P");
  });

  it("shows the Frame Laterality of the frame on screen when the object has no other laterality", async () => {
    const anatomy = (laterality: string) => ({
      FrameAnatomySequence: [{ FrameLaterality: laterality }],
    });
    vi.mocked(readDataSet).mockReturnValue({
      PerFrameFunctionalGroupsSequence: [anatomy("L"), anatomy("R")],
    });
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(valueOf("Laterality")).toBe("L");
    act(() => report!(viewState({ sliceIndex: 1, frameIndex: 1, sliceCount: 2 })));
    expect(valueOf("Laterality")).toBe("R");
  });

  it("shows the mirrored orientation of the Shared Functional Groups as it is", async () => {
    vi.mocked(readDataSet).mockReturnValue({
      SharedFunctionalGroupsSequence: [group([-1, 0, 0, 0, 1, 0])],
    });
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(screen.getByTestId("marker-right")).toHaveTextContent("R");
    expect(screen.getByTestId("marker-left")).toHaveTextContent("L");
  });
});

describe("the MedHub patient is never from the URL, and loads before it is unknown (QA-R1-4, QA-R1-5)", () => {
  const NAMING = (patient: string) => [
    {
      pathname: "/modules/dicom-viewer/entries/e1/studies/a1",
      search: `?patientId=${patient}`,
      state: { patientId: patient },
    },
  ];

  it("ignores a patient in the URL and the router state when the list failed", async () => {
    serve({ list: "fail" });
    serveStudy("a1", 403);
    renderPage(NAMING(P2));
    expect(await screen.findByRole("link", { name: "Back to your profile" })).toHaveAttribute(
      "href",
      "/profile"
    );
    expect(document.body.innerHTML).not.toContain(P2);
  });

  it("ignores a patient in the URL and the router state while the list has not answered", async () => {
    server.use(http.get(LIST_URL, () => new Promise(() => undefined)));
    serveStudy("a1", 403);
    renderPage(NAMING(P2));
    expect(await screen.findByRole("link", { name: "Back to your profile" })).toHaveAttribute(
      "href",
      "/profile"
    );
    expect(document.body.innerHTML).not.toContain(P2);
  });

  it("drops the attachment list from the query cache once the viewer is left (RISK-001 habit)", async () => {
    const { client, unmount } = renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(
      client.getQueryCache().find({ queryKey: ["dicomViewerAttachments", "e1"] })
    ).toBeDefined();
    unmount();
    await waitFor(() =>
      expect(
        client.getQueryCache().find({ queryKey: ["dicomViewerAttachments", "e1"] })
      ).toBeUndefined()
    );
  });

  it("says 'loading', not 'unknown', while the signed-in user is being read", async () => {
    let answer!: () => void;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.get(`${API}/me`, async () => {
        await gate;
        return HttpResponse.json(patientUser());
      })
    );
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent("loading");
    await act(async () => answer());
    await waitFor(() =>
      expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent("Pat Alpha")
    );
  });

  it("says 'loading' while a doctor's patients list is being read", async () => {
    let answer!: () => void;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    serve({ me: doctorUser() });
    server.use(
      http.get(`${API}/clinical-entries/patients`, async () => {
        await gate;
        return HttpResponse.json([summary(P1, "Anna", "Alpha")]);
      })
    );
    renderPage();
    await screen.findByRole("region", { name: "Study identity" });
    await waitFor(() =>
      expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent("loading")
    );
    await act(async () => answer());
    await waitFor(() =>
      expect(screen.getByText("MedHub patient").nextElementSibling).toHaveTextContent("Anna Alpha")
    );
  });

  it.each([
    ["the list failed", () => serve({ me: doctorUser(), list: "fail" })],
    [
      "the attachment is not in the list",
      () => serve({ me: doctorUser(), attachments: [attachment("a2", P2)] }),
    ],
    ["the user is a patient", () => serve()],
  ])("does not request the patients list when %s", async (_case, arrange) => {
    arrange();
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) => {
      requests.push(request.url);
    });
    renderPage();
    await waitFor(() => expect(requests.some((url) => url === LIST_URL)).toBe(true));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50)); // time for any further request
    });
    server.events.removeAllListeners();
    expect(requests.some((url) => url.endsWith("/clinical-entries/patients"))).toBe(false);
  });

  it("does not read the data set of an object that was replaced before it finished showing (QA-R1-5)", async () => {
    vi.mocked(readDataSet).mockReset().mockReturnValue(STUDY_B);
    const name = { name: null, loading: false, unchecked: false };
    let finishFirst!: () => void;
    vi.mocked(showStudy).mockReturnValueOnce(
      new Promise<undefined>((resolve) => (finishFirst = () => resolve(undefined)))
    );
    const view = render(
      <Viewport
        bytes={dicomBytes(EXPLICIT_LE)}
        medhub={name}
        siblings={[]}
        onError={() => undefined}
      />
    );
    await waitFor(() => expect(showStudy).toHaveBeenCalledTimes(1));
    view.rerender(
      <Viewport
        bytes={dicomBytes("1.2.840.10008.1.2")}
        medhub={name}
        siblings={[]}
        onError={() => undefined}
      />
    );
    await screen.findByRole("region", { name: "Study identity" }); // the second object is on screen
    expect(readDataSet).toHaveBeenCalledTimes(1);

    vi.mocked(readDataSet).mockReturnValue(STUDY_A);
    await act(async () => finishFirst()); // the first, superseded, object finishes late
    expect(readDataSet).toHaveBeenCalledTimes(1);
    expect(valueOf("Patient ID")).toBe("B-ID-2");
  });
});

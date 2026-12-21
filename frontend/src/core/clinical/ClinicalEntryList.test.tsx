import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider as MuiThemeProvider } from "@mui/material/styles";
import { server } from "../../tests/setup";
import { moduleRegistry } from "../../modules";
import { ClinicalEntryList } from "./ClinicalEntryList";
import { theme } from "../theme/theme";

// TASK-271 AC 1 (PRB-125, SR-026 AC 1): the list asks for the attachments of all of a patient's entries
// in one request, however many entries there are, and gives each entry its own.

const BASE = "http://localhost/api/v1";
const PATIENT_ID = "pat-1";

const entry = (i: number) => ({
  id: `e${i}`,
  patientId: PATIENT_ID,
  authorId: "doc-1",
  authorName: "Greg House",
  occurredAt: new Date(Date.UTC(2024, 0, 1, 0, i)).toISOString(),
  description: `Entry ${i}`,
  createdAt: "2024-01-01T00:00:00Z",
});

const attachment = (id: string, entryId: string, filename: string, contentType = "text/plain") => ({
  id,
  clinicalEntryId: entryId,
  patientId: PATIENT_ID,
  filename,
  contentType,
  size: 10,
  checksum: "0".repeat(64),
  dicomMetadata: null,
  createdAt: "2024-01-01T00:00:00Z",
});

afterEach(() => {
  vi.restoreAllMocks();
});

function setup(entryCount: number, attachments: ReturnType<typeof attachment>[]) {
  const patientCalls = vi.fn();
  const entryCalls = vi.fn();
  server.use(
    http.get(`${BASE}/me/modules`, () => HttpResponse.json({ modules: ["dicom-viewer"] })),
    http.get(`${BASE}/patients/${PATIENT_ID}/attachments`, () => {
      patientCalls();
      return HttpResponse.json(attachments);
    }),
    http.get(`${BASE}/clinical-entries/:entryId/attachments`, () => {
      entryCalls();
      return HttpResponse.json([]);
    })
  );
  vi.spyOn(moduleRegistry, "list").mockReturnValue([
    {
      moduleKey: "dicom-viewer",
      routes: [],
      attachmentActions: [
        {
          label: "Open in viewer",
          appliesTo: (a) => a.contentType === "application/dicom",
          to: (a, { entryId }) => `/modules/dicom-viewer/entries/${entryId}/attachments/${a.id}`,
        },
      ],
    },
  ]);
  const entries = Array.from({ length: entryCount }, (_, i) => entry(i + 1));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MuiThemeProvider theme={theme}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ClinicalEntryList entries={entries} patientId={PATIENT_ID} />
        </MemoryRouter>
      </QueryClientProvider>
    </MuiThemeProvider>
  );
  return { patientCalls, entryCalls };
}

describe("ClinicalEntryList attachments", () => {
  it.each([1, 50])(
    "makes one patient request and no per-entry request for %i entries",
    async (n) => {
      const { patientCalls, entryCalls } = setup(n, [attachment("a1", "e1", "report.txt")]);

      await screen.findByText("report.txt");
      // let any further request show itself
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(patientCalls).toHaveBeenCalledTimes(1);
      expect(entryCalls).not.toHaveBeenCalled();
    }
  );

  it("shows each entry only its own attachments", async () => {
    setup(3, [
      attachment("a1", "e1", "one.txt"),
      attachment("a2", "e3", "scan.dcm", "application/dicom"),
      attachment("a3", "e3", "notes.txt"),
    ]);

    await screen.findByText("one.txt");
    const item = (text: string) => screen.getByText(text).closest("li") as HTMLElement;

    expect(within(item("Entry 1")).getByText("one.txt")).toBeInTheDocument();
    expect(within(item("Entry 1")).queryByText("scan.dcm")).not.toBeInTheDocument();
    expect(within(item("Entry 2")).queryByText(/\.(txt|dcm)$/)).not.toBeInTheDocument();
    expect(within(item("Entry 3")).getByText("scan.dcm")).toBeInTheDocument();
    expect(within(item("Entry 3")).getByText("notes.txt")).toBeInTheDocument();
    expect(within(item("Entry 3")).queryByText("one.txt")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(within(item("Entry 3")).getByRole("link", { name: "Open in viewer" })).toHaveAttribute(
        "href",
        "/modules/dicom-viewer/entries/e3/attachments/a2"
      )
    );
  });
});

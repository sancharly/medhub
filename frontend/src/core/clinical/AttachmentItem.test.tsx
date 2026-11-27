import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../tests/setup";
import type { Attachment } from "../../api/generated/types";
import { queryKeys } from "../../api/queryKeys";
import { moduleRegistry } from "../../modules";
import type { FrontendModule } from "../../modules";
import { AttachmentItem } from "./AttachmentItem";

const BASE = "http://localhost/api/v1";
const VIEWER = "Open in viewer";

// A test module with an attachment action, as the DICOM viewer will declare it (TASK-102).
const viewerModule: FrontendModule = {
  moduleKey: "dicom-viewer",
  routes: [],
  attachmentActions: [
    {
      label: VIEWER,
      appliesTo: (a) => a.contentType === "application/dicom",
      to: (a, { entryId }) => `/modules/dicom-viewer/entries/${entryId}/attachments/${a.id}`,
    },
  ],
};

function attachment(contentType: string, filename = "file.bin"): Attachment {
  return { id: "att-1", filename, contentType } as Attachment;
}

function renderItem(item: Attachment) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AttachmentItem attachment={item} entryId="entry-1" />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return client;
}

/** Serves `/me/modules` from a mutable list and counts the requests it receives. */
function serveModules(modules: string[]) {
  const state = { modules, calls: 0, fail: false };
  server.use(
    http.get(`${BASE}/me/modules`, () => {
      state.calls += 1;
      if (state.fail) return new HttpResponse(null, { status: 500 });
      return HttpResponse.json({ modules: state.modules });
    })
  );
  return state;
}

/** Registers the test module for one test only: the singleton is untouched, the spy is restored. */
function registerViewerModule() {
  vi.spyOn(moduleRegistry, "list").mockReturnValue([viewerModule]);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// SR-017 AC 11 (TC-019.12): Download stays on every attachment; the only viewer control is the
// in-app route of an enabled module. SR-016 AC 2 (TC-010.11), SR-015 AC 3 and AC 5
// (TC-005.7, TC-005.8). ADR-0026 decision 4.
describe("AttachmentItem", () => {
  it("shows the file name and a Download link to the attachment", () => {
    renderItem(attachment("application/pdf", "report.pdf"));

    expect(screen.getByText("report.pdf")).toBeInTheDocument();
    const download = screen.getByRole("link", { name: "Download" });
    expect(download).toHaveAttribute("href", "/api/v1/attachments/att-1");
    expect(download).toHaveAttribute("target", "_blank");
    expect(download).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("makes no module request when no registered module declares an attachment action", async () => {
    const state = serveModules(["dicom-viewer"]);
    renderItem(attachment("application/dicom"));
    await act(() => new Promise((r) => setTimeout(r, 100)));

    expect(state.calls).toBe(0);
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("offers Open in viewer, an in-app link, next to Download for a DICOM attachment when the module is enabled", async () => {
    registerViewerModule();
    serveModules(["dicom-viewer"]);
    renderItem(attachment("application/dicom", "scan.dcm"));

    const viewer = await screen.findByRole("link", { name: VIEWER });
    expect(viewer).toHaveAttribute(
      "href",
      "/modules/dicom-viewer/entries/entry-1/attachments/att-1"
    );
    expect(viewer.getAttribute("href")).not.toMatch(/\/api\//);
    expect(viewer).not.toHaveAttribute("target");
    const download = screen.getByRole("link", { name: "Download" });
    expect(download).toHaveAttribute("href", "/api/v1/attachments/att-1");
    expect(screen.getAllByRole("link")[0]).toBe(download);
  });

  it("offers only Download when the module is not in the user's list", async () => {
    registerViewerModule();
    const state = serveModules([]);
    renderItem(attachment("application/dicom", "scan.dcm"));
    await act(() => vi.waitFor(() => expect(state.calls).toBe(1)));
    await act(() => new Promise((r) => setTimeout(r, 50)));

    expect(screen.queryByRole("link", { name: VIEWER })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Download" })).toBeInTheDocument();
  });

  it("offers only Download for a non-DICOM attachment, even when the module is enabled", async () => {
    registerViewerModule();
    const state = serveModules(["dicom-viewer"]);
    renderItem(attachment("image/png", "photo.png"));
    await act(() => vi.waitFor(() => expect(state.calls).toBe(1)));
    await act(() => new Promise((r) => setTimeout(r, 50)));

    expect(screen.queryByRole("link", { name: VIEWER })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("offers no viewer before the list has loaded, nor when the first load fails (fail closed)", async () => {
    registerViewerModule();
    const state = serveModules(["dicom-viewer"]);
    state.fail = true;
    renderItem(attachment("application/dicom", "scan.dcm"));

    expect(screen.queryByRole("link", { name: VIEWER })).not.toBeInTheDocument();
    // The hook retries once after 1 s: wait for the second request, then for the re-render.
    await act(() => vi.waitFor(() => expect(state.calls).toBe(2), { timeout: 4000 }));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.queryByRole("link", { name: VIEWER })).not.toBeInTheDocument();
  });

  it("keeps the viewer action when a refetch fails (RISK-004)", async () => {
    registerViewerModule();
    const state = serveModules(["dicom-viewer"]);
    const client = renderItem(attachment("application/dicom", "scan.dcm"));
    expect(await screen.findByRole("link", { name: VIEWER })).toBeInTheDocument();

    state.fail = true;
    await act(async () => {
      await client.refetchQueries({ queryKey: queryKeys.myModules });
    });
    expect(client.getQueryState(queryKeys.myModules)?.status).toBe("error");
    await act(() => new Promise((r) => setTimeout(r, 50)));

    expect(screen.getByRole("link", { name: VIEWER })).toBeInTheDocument();
  });

  it("shows and hides the viewer action within 60 s of an enablement change (SR-015 AC 5)", async () => {
    // Only the interval and the clock are faked: MSW keeps real timers.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    registerViewerModule();
    const state = serveModules([]);
    renderItem(attachment("application/dicom", "scan.dcm"));
    await act(() => vi.waitFor(() => expect(state.calls).toBe(1)));
    expect(screen.queryByRole("link", { name: VIEWER })).not.toBeInTheDocument();

    state.modules = ["dicom-viewer"];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50_000);
    });
    expect(await screen.findByRole("link", { name: VIEWER })).toBeInTheDocument();

    state.modules = [];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50_000);
    });
    await act(() => vi.waitFor(() => expect(state.calls).toBe(3)));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.queryByRole("link", { name: VIEWER })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download" })).toBeInTheDocument();
  });
});

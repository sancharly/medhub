import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../tests/setup";
import { queryKeys } from "../api/queryKeys";
import { ModuleGate } from "./ModuleGate";
import { moduleRoutes } from "./ModuleRoutes";
import { ModuleRegistry } from "./registry";

// TC-005.7 (SR-015 AC 3, AC 4: client gate, fail closed, last list kept; RISK-004),
// TC-005.8 (SR-015 AC 5), TC-010.11 (SR-016 AC 2); ADR-0026 decision 3.

const BASE = "http://localhost/api/v1";
const CHILD = "module page";
const NOT_AVAILABLE = "This module is not available to you";

/** Serves `/me/modules` from a mutable list; `fail` makes it answer 500. */
function serveModules(initial: string[]) {
  const state = { modules: initial, calls: 0, fail: false };
  server.use(
    http.get(`${BASE}/me/modules`, () => {
      state.calls += 1;
      if (state.fail) return new HttpResponse(null, { status: 500 });
      return HttpResponse.json({ modules: state.modules });
    })
  );
  return state;
}

function makeClient() {
  return new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false }, mutations: { retry: false } },
  });
}

function renderGate(client = makeClient()) {
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ModuleGate moduleKey="dicom-viewer">
          <div>{CHILD}</div>
        </ModuleGate>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { client, ...view };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("ModuleGate", () => {
  it("renders the module page when the module is in the user's list (SR-016 AC 2)", async () => {
    serveModules(["dicom-viewer"]);
    renderGate();
    expect(await screen.findByText(CHILD)).toBeInTheDocument();
    expect(screen.queryByText(NOT_AVAILABLE)).not.toBeInTheDocument();
  });

  it("shows the not-available page with a way back, and never imports the chunk, when the module is not in the list", async () => {
    serveModules(["other-module"]);
    const lazyComponent = vi.fn(() => Promise.resolve({ default: () => <div>{CHILD}</div> }));
    const registry = new ModuleRegistry();
    registry.register({ moduleKey: "dicom-viewer", routes: [{ path: "x", lazyComponent }] });
    const client = makeClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/modules/dicom-viewer/x"]}>
          <Routes>{moduleRoutes(registry)}</Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText(NOT_AVAILABLE)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back/i })).toHaveAttribute("href", "/profile");
    expect(screen.queryByText(CHILD)).not.toBeInTheDocument();
    expect(lazyComponent).not.toHaveBeenCalled();
  });

  it("shows nothing of the module while the list is pending (fail closed)", async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    server.use(
      http.get(`${BASE}/me/modules`, async () => {
        await held;
        return HttpResponse.json({ modules: ["dicom-viewer"] });
      })
    );
    renderGate();

    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    expect(screen.queryByText(CHILD)).not.toBeInTheDocument();
    expect(screen.queryByText(NOT_AVAILABLE)).not.toBeInTheDocument();

    release();
    expect(await screen.findByText(CHILD)).toBeInTheDocument();
  });

  it("shows nothing of the module when the first load fails (fail closed)", async () => {
    const state = serveModules(["dicom-viewer"]);
    state.fail = true;
    renderGate();

    // The hook retries once after 1 s, so wait for the final error.
    expect(await screen.findByRole("alert", {}, { timeout: 4000 })).toHaveTextContent(
      "Your modules could not be loaded."
    );
    expect(screen.queryByText(CHILD)).not.toBeInTheDocument();
    expect(screen.queryByText(NOT_AVAILABLE)).not.toBeInTheDocument();
  });

  it("keeps the module page when a refetch fails (RISK-004)", async () => {
    const state = serveModules(["dicom-viewer"]);
    const { client } = renderGate();
    expect(await screen.findByText(CHILD)).toBeInTheDocument();

    state.fail = true;
    await act(async () => {
      await client.refetchQueries({ queryKey: queryKeys.myModules });
    });

    expect(client.getQueryState(queryKeys.myModules)?.status).toBe("error");
    // TanStack notifies observers in a batched setTimeout(0): let the re-render happen first.
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.getByText(CHILD)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("replaces the module page with the not-available page within 60 s of a disablement (SR-015 AC 4, AC 5)", async () => {
    // Only the interval and the clock are faked: MSW keeps real timers.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const state = serveModules(["dicom-viewer"]);
    renderGate();
    expect(await screen.findByText(CHILD)).toBeInTheDocument();

    state.modules = [];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50_000);
    });

    expect(await screen.findByText(NOT_AVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(CHILD)).not.toBeInTheDocument();
  });
});

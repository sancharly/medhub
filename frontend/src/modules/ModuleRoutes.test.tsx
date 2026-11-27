import { describe, it, expect, vi, afterEach } from "vitest";
import { Suspense } from "react";
import type { ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes } from "react-router-dom";
import { ThemeProvider as MuiThemeProvider } from "@mui/material/styles";
import { theme } from "../core/theme/theme";
import { AppErrorBoundary } from "../core/error/AppErrorBoundary";
import { RouteChunkBoundary } from "../core/error/RouteChunkBoundary";
import { ModuleGate } from "./ModuleGate";
import { moduleRoutes } from "./ModuleRoutes";
import { ModuleRegistry } from "./registry";
import type { ModuleRoute } from "./registry";

// TC-010.10: SR-016 AC 1, SR-027 AC 3 (retry surface), SR-026 AC 7; ADR-0026 decisions 3 and 5.

function TestPage() {
  return <div>test module page</div>;
}

function registryWith(route: ModuleRoute) {
  const registry = new ModuleRegistry();
  registry.register({ moduleKey: "test", routes: [route] });
  return registry;
}

const loads = (): ModuleRoute["lazyComponent"] => () => Promise.resolve({ default: TestPage });

/** The lazy page element inside the route's gate, to exercise `lazyRoute` without the gate. */
function pageOf(registry: ModuleRegistry): ReactElement {
  return moduleRoutes(registry)[0].props.element.props.children;
}

function Shell({ children }: { children: ReactElement }) {
  return (
    <MuiThemeProvider theme={theme}>
      <AppErrorBoundary>
        <RouteChunkBoundary resetKey="/modules/test/x">
          <Suspense fallback={<div>waiting</div>}>{children}</Suspense>
        </RouteChunkBoundary>
        <div>shell</div>
      </AppErrorBoundary>
    </MuiThemeProvider>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("moduleRoutes", () => {
  it("builds one route per module route under /modules/<key>/<path>", () => {
    const registry = new ModuleRegistry();
    registry.register({
      moduleKey: "test",
      routes: [
        { path: "x", lazyComponent: loads() },
        { path: "studies/:studyId", lazyComponent: loads() },
        { path: "", lazyComponent: loads() },
      ],
    });
    expect(moduleRoutes(registry).map((r) => r.props.path)).toEqual([
      "/modules/test/x",
      "/modules/test/studies/:studyId",
      "/modules/test",
    ]);
  });

  it("is empty for an empty registry", () => {
    expect(moduleRoutes(new ModuleRegistry())).toEqual([]);
  });

  it("keeps one lazy component per route across calls", () => {
    const registry = registryWith({ path: "x", lazyComponent: loads() });
    expect(pageOf(registry).type).toBe(pageOf(registry).type);
  });

  it("renders the module page through lazyRoute once its chunk loads", async () => {
    const registry = registryWith({ path: "x", lazyComponent: loads() });
    render(<Shell>{pageOf(registry)}</Shell>);
    expect(await screen.findByText("test module page")).toBeInTheDocument();
  });
});

describe("a failed module chunk", () => {
  it("shows the retry surface and the shell stays (SR-027 AC 3)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const registry = registryWith({
      path: "x",
      lazyComponent: () => Promise.reject(new TypeError("Failed to fetch module")),
    });
    render(<Shell>{pageOf(registry)}</Shell>);
    expect(await screen.findByRole("alert")).toHaveTextContent("This page could not be loaded.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.getByText("shell")).toBeInTheDocument();
  });
});

describe("ModuleGate placeholder (fails closed until TASK-101)", () => {
  it("renders nothing and never requests the module chunk", () => {
    const lazyComponent = vi.fn(loads());
    const registry = registryWith({ path: "x", lazyComponent });
    render(
      <MemoryRouter initialEntries={["/modules/test/x"]}>
        <Routes>{moduleRoutes(registry)}</Routes>
        <div>shell</div>
      </MemoryRouter>
    );
    expect(screen.getByText("shell")).toBeInTheDocument();
    expect(screen.queryByText("test module page")).not.toBeInTheDocument();
    expect(lazyComponent).not.toHaveBeenCalled();
  });

  it("renders no children", () => {
    const { container } = render(
      <ModuleGate moduleKey="test">
        <div>child</div>
      </ModuleGate>
    );
    expect(container).toBeEmptyDOMElement();
  });
});

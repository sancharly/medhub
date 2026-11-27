import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider as MuiThemeProvider } from "@mui/material/styles";
import { AppNavigation } from "./AppNavigation";
import { navConfig } from "./navConfig";
import { theme } from "../theme/theme";
import { server } from "../../tests/setup";
import { queryKeys } from "../../api/queryKeys";
import { moduleRegistry } from "../../modules";

function renderNav(userType: "PATIENT" | "SYSADMIN" | "DOCTOR" | "ADMIN") {
  return render(
    <MuiThemeProvider theme={theme}>
      <MemoryRouter>
        <AppNavigation userType={userType} />
      </MemoryRouter>
    </MuiThemeProvider>
  );
}

describe("AppNavigation role filtering", () => {
  it("patient sees patient entries", () => {
    renderNav("PATIENT");
    expect(screen.getByText("Profile")).toBeInTheDocument();
    expect(screen.getByText("Appointments")).toBeInTheDocument();
    expect(screen.getByText("Consent")).toBeInTheDocument();
  });

  it("patient does not see admin entries", () => {
    renderNav("PATIENT");
    expect(screen.queryByText("Accounts")).not.toBeInTheDocument();
    expect(screen.queryByText("Groups")).not.toBeInTheDocument();
  });

  it("sysadmin sees admin entries", () => {
    renderNav("SYSADMIN");
    expect(screen.getByText("Accounts")).toBeInTheDocument();
    expect(screen.getByText("Groups")).toBeInTheDocument();
  });

  it("labels come from navConfig", () => {
    renderNav("DOCTOR");
    const doctorLabels = navConfig
      .filter((e) => e.roles.includes("DOCTOR"))
      .map((e) => e.label);
    doctorLabels.forEach((label) => {
      expect(screen.getByText(label)).toBeInTheDocument();
    });
  });
});

// SR-015 AC 3, AC 5: a module's optional navItem appears only while the module is in the user's list.
describe("AppNavigation module entries", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function renderWithModule(modules: string[]) {
    vi.spyOn(moduleRegistry, "list").mockReturnValue([
      {
        moduleKey: "test-module",
        routes: [],
        navItem: { label: "Test module", path: "/modules/test-module" },
      },
    ]);
    server.use(
      http.get("http://localhost/api/v1/me/modules", () => HttpResponse.json({ modules }))
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MuiThemeProvider theme={theme}>
          <MemoryRouter>
            <AppNavigation userType="DOCTOR" />
          </MemoryRouter>
        </MuiThemeProvider>
      </QueryClientProvider>
    );
    return client;
  }

  it("shows the entry of an enabled module", async () => {
    renderWithModule(["test-module"]);
    expect(await screen.findByText("Test module")).toBeInTheDocument();
  });

  it("hides the entry of a module that is not in the list", async () => {
    renderWithModule([]);
    expect(await screen.findByText("Profile")).toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(screen.queryByText("Test module")).not.toBeInTheDocument();
  });

  it("keeps the entry of an enabled module when a refetch fails (RISK-004)", async () => {
    const client = renderWithModule(["test-module"]);
    expect(await screen.findByText("Test module")).toBeInTheDocument();

    server.use(
      http.get("http://localhost/api/v1/me/modules", () => new HttpResponse(null, { status: 500 }))
    );
    await act(async () => {
      await client.refetchQueries({ queryKey: queryKeys.myModules });
    });
    expect(client.getQueryState(queryKeys.myModules)?.status).toBe("error");
    await act(() => new Promise((r) => setTimeout(r, 50)));

    expect(screen.getByText("Test module")).toBeInTheDocument();
  });
});

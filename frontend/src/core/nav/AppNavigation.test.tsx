import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { MemoryRouter, useLocation } from "react-router-dom";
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

// PRB-119 (SR-007 AC 2, SR-027 AC 4): the patient opens their own clinical entries from the menu.
describe("AppNavigation patient records entry (PRB-119)", () => {
  it("offers the patient an entry that opens their own clinical entries", async () => {
    renderNav("PATIENT");
    await userEvent.click(screen.getByRole("button", { name: "open navigation" }));
    expect(screen.getByRole("button", { name: "My records" })).toBeInTheDocument();
  });

  it.each(["DOCTOR", "ADMIN", "SYSADMIN"] as const)("does not offer it to %s", async (role) => {
    renderNav(role);
    await userEvent.click(screen.getByRole("button", { name: "open navigation" }));
    expect(screen.queryByRole("button", { name: "My records" })).not.toBeInTheDocument();
  });

  it("is reached with the keyboard and opens /my-records", async () => {
    const user = userEvent.setup();
    function Where() {
      return <span data-testid="where">{useLocation().pathname}</span>;
    }
    render(
      <MuiThemeProvider theme={theme}>
        <MemoryRouter>
          <AppNavigation userType="PATIENT" />
          <Where />
        </MemoryRouter>
      </MuiThemeProvider>
    );
    await user.click(screen.getByRole("button", { name: "open navigation" }));
    for (let i = 0; i < 6 && document.activeElement?.textContent !== "My records"; i++)
      await user.tab();
    expect(document.activeElement).toHaveAccessibleName("My records");
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("where")).toHaveTextContent("/my-records");
  });
});

// PRB-121 (SR-020 AC 3): the temporary drawer starts below the header, so no entry lies under it.
describe("AppNavigation phone and tablet drawer (PRB-121)", () => {
  it("puts a header-height spacer above the first entry", async () => {
    renderNav("PATIENT");
    await userEvent.click(screen.getByRole("button", { name: "open navigation" }));
    const paper = document.querySelector(".MuiDrawer-paper");
    expect(paper?.firstElementChild).toHaveClass("MuiToolbar-root");
    expect(paper?.firstElementChild?.nextElementSibling).toContainElement(
      screen.getByRole("button", { name: "Profile" })
    );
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

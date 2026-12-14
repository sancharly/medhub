import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider as MuiThemeProvider } from "@mui/material/styles";
import { server } from "../../tests/setup";
import { MyRecordsPage } from "./MyRecordsPage";
import { theme } from "../theme/theme";

const BASE = "http://localhost/api/v1";

// PRB-119: /my-records shows the clinical entries of the signed-in account, read-only, through the existing API.
describe("MyRecordsPage", () => {
  it("lists the entries of the signed-in patient, without the doctor's forms", async () => {
    const requested = vi.fn();
    server.use(
      http.get(`${BASE}/me`, () =>
        HttpResponse.json({ id: "me-1", userType: "PATIENT", mustChangePassword: false })
      ),
      http.get(`${BASE}/patients/me-1/clinical-entries`, () => {
        requested();
        return HttpResponse.json([
          {
            id: "e1",
            patientId: "me-1",
            authorId: "doc-1",
            authorName: "Greg House",
            occurredAt: "2024-01-10T10:00:00Z",
            description: "My own entry",
            createdAt: "2024-01-10T10:00:00Z",
          },
        ]);
      }),
      http.get(`${BASE}/clinical-entries/e1/attachments`, () => HttpResponse.json([])),
      http.get(`${BASE}/me/modules`, () => HttpResponse.json({ modules: [] }))
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MuiThemeProvider theme={theme}>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/my-records"]}>
            <MyRecordsPage />
          </MemoryRouter>
        </QueryClientProvider>
      </MuiThemeProvider>
    );
    expect(await screen.findByText("My own entry")).toBeInTheDocument();
    expect(requested).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Clinical Entries" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Add Entry" })).not.toBeInTheDocument();
  });
});

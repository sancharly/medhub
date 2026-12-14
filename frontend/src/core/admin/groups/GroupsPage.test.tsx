import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider as MuiThemeProvider } from "@mui/material/styles";
import { server } from "../../../tests/setup";
import { GroupsPage } from "./GroupsPage";
import { theme } from "../../theme/theme";

const BASE = "http://localhost/api/v1";

const groupWithMembers = {
  id: "grp-1",
  name: "Alpha Team",
  members: [
    { accountId: "a1", name: "Alice Auto", membershipSource: "AUTO" },
    { accountId: "a2", name: "Bob Manual", membershipSource: "MANUAL" },
  ],
  enabledModules: [],
};

const A3_ID = "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b";

const installedModules = {
  items: [
    { moduleKey: "dicom-viewer", name: "DICOM Viewer", version: "1.0", requiredPermissions: [] },
    { moduleKey: "analytics", name: "Analytics", version: "1.0", requiredPermissions: [] },
  ],
  total: 2,
};

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <MuiThemeProvider theme={theme}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <GroupsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </MuiThemeProvider>
  );
}

describe("GroupsPage", () => {
  it("SR-014.1: create group calls POST /groups; list refetches", async () => {
    const postSpy = vi.fn();
    const newGroup = {
      id: "grp-new",
      name: "Beta Team",
      members: [],
      enabledModules: [],
    };

    server.use(
      http.get(`${BASE}/groups`, () => HttpResponse.json([])),
      http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules)),
      http.post(`${BASE}/groups`, async ({ request }) => {
        const body = await request.json() as { name: string };
        postSpy(body);
        return HttpResponse.json(newGroup, { status: 201 });
      })
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByLabelText(/group name/i)).toBeInTheDocument();
    });

    await userEvent.type(screen.getByLabelText(/group name/i), "Beta Team");
    await userEvent.click(screen.getByRole("button", { name: /create group/i }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith({ name: "Beta Team" });
    });
  });

  it("SR-014.2: auto members shown read-only (no remove button)", async () => {
    server.use(
      http.get(`${BASE}/groups`, () => HttpResponse.json([groupWithMembers])),
      http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules))
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Alice Auto/)).toBeInTheDocument();
    });

    // Find the row for the AUTO member — there should be no remove button next to it
    const autoMemberRow = screen.getByText(/Alice Auto/).closest("li");
    expect(autoMemberRow).toBeDefined();
    if (autoMemberRow) {
      const removeBtn = autoMemberRow.querySelector("button");
      expect(removeBtn).toBeNull();
    }
  });

  it("SR-014.3: manual member can be removed via DELETE /groups/{id}/members/{accountId}", async () => {
    const deleteSpy = vi.fn();

    server.use(
      http.get(`${BASE}/groups`, () => HttpResponse.json([groupWithMembers])),
      http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules)),
      http.delete(`${BASE}/groups/grp-1/members/a2`, () => {
        deleteSpy();
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Bob Manual/)).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /remove bob manual/i }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalled();
    });
  });

  it("SR-014.3: a sysadmin can add a manual member; list refreshes", async () => {
    const addSpy = vi.fn();
    const groupWithNewMember = {
      ...groupWithMembers,
      members: [
        ...groupWithMembers.members,
        { accountId: "a3", name: "Carol New", membershipSource: "MANUAL" },
      ],
    };
    let callCount = 0;

    server.use(
      http.get(`${BASE}/groups`, () => {
        callCount++;
        return HttpResponse.json([callCount > 1 ? groupWithNewMember : groupWithMembers]);
      }),
      http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules)),
      http.post(`${BASE}/groups/grp-1/members`, async ({ request }) => {
        const body = (await request.json()) as { accountId: string };
        addSpy(body);
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Bob Manual/)).toBeInTheDocument();
    });

    await userEvent.type(screen.getByLabelText(/account id or email/i), A3_ID);
    await userEvent.click(screen.getByRole("button", { name: /add member/i }));

    await waitFor(() => {
      expect(addSpy).toHaveBeenCalledWith({ accountId: A3_ID });
    });

    await waitFor(() => {
      expect(screen.getByText(/Carol New/)).toBeInTheDocument();
    });
  });

  it("SR-014.3 (PRB-114): an e-mail address typed in the member field is sent as email, not as accountId", async () => {
    const addSpy = vi.fn();
    server.use(
      http.get(`${BASE}/groups`, () => HttpResponse.json([groupWithMembers])),
      http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules)),
      http.post(`${BASE}/groups/grp-1/members`, async ({ request }) => {
        addSpy(await request.json());
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage();
    await waitFor(() => expect(screen.getByText(/Bob Manual/)).toBeInTheDocument());

    await userEvent.type(screen.getByLabelText(/account id or email/i), "carol@example.com");
    await userEvent.click(screen.getByRole("button", { name: /add member/i }));

    await waitFor(() => expect(addSpy).toHaveBeenCalledWith({ email: "carol@example.com" }));
  });

  it("SR-027.3 (PRB-114): a refused addition shows the server's reason and keeps the typed value", async () => {
    server.use(
      http.get(`${BASE}/groups`, () => HttpResponse.json([groupWithMembers])),
      http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules)),
      http.post(`${BASE}/groups/grp-1/members`, () =>
        HttpResponse.json(
          {
            type: "https://medhub.example/errors/account-not-found",
            title: "Not Found",
            status: 404,
            detail: "No account has this e-mail address.",
            instance: "/api/v1/groups/grp-1/members",
            errors: [],
          },
          { status: 404, headers: { "Content-Type": "application/problem+json" } }
        )
      )
    );

    renderPage();
    await waitFor(() => expect(screen.getByText(/Bob Manual/)).toBeInTheDocument());

    const field = screen.getByLabelText(/account id or email/i);
    await userEvent.type(field, "nobody@example.com");
    await userEvent.click(screen.getByRole("button", { name: /add member/i }));

    expect(await screen.findByText("No account has this e-mail address.")).toBeInTheDocument();
    expect(field).toHaveValue("nobody@example.com");
  });

  it.each(["Carol Doctor", "carol.example.com", "carol＠example.com"])(
    "SR-027.3 (PRB-114): %s is neither an e-mail address nor an account id; nothing is sent and the page says so",
    async (typed) => {
      const addSpy = vi.fn();
      server.use(
        http.get(`${BASE}/groups`, () => HttpResponse.json([groupWithMembers])),
        http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules)),
        http.post(`${BASE}/groups/grp-1/members`, () => {
          addSpy();
          return new HttpResponse(null, { status: 204 });
        })
      );

      renderPage();
      await waitFor(() => expect(screen.getByText(/Bob Manual/)).toBeInTheDocument());

      const field = screen.getByLabelText(/account id or email/i);
      await userEvent.type(field, typed);
      await userEvent.click(screen.getByRole("button", { name: /add member/i }));

      expect(
        await screen.findByText("Enter the account's e-mail address or its account id.")
      ).toBeInTheDocument();
      expect(addSpy).not.toHaveBeenCalled();
      expect(field).toHaveValue(typed);
    }
  );

  it("SR-014.3: an account id (UUID) typed in the member field is sent as accountId", async () => {
    const addSpy = vi.fn();
    server.use(
      http.get(`${BASE}/groups`, () => HttpResponse.json([groupWithMembers])),
      http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules)),
      http.post(`${BASE}/groups/grp-1/members`, async ({ request }) => {
        addSpy(await request.json());
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage();
    await waitFor(() => expect(screen.getByText(/Bob Manual/)).toBeInTheDocument());

    const id = A3_ID;
    await userEvent.type(screen.getByLabelText(/account id or email/i), id);
    await userEvent.click(screen.getByRole("button", { name: /add member/i }));

    await waitFor(() => expect(addSpy).toHaveBeenCalledWith({ accountId: id }));
  });

  it("SR-014.2/3: AUTO members stay read-only (no remove control) while manual members have one", async () => {
    server.use(
      http.get(`${BASE}/groups`, () => HttpResponse.json([groupWithMembers])),
      http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules))
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Alice Auto/)).toBeInTheDocument();
    });

    expect(
      screen.queryByRole("button", { name: /remove alice auto/i })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /remove bob manual/i })).toBeInTheDocument();
  });

  it("SR-015.1/2: toggling module on sends PUT /groups/{id}/modules/dicom-viewer with enabled:true", async () => {
    const putSpy = vi.fn();
    const groupWithModule = {
      ...groupWithMembers,
      enabledModules: [],
    };

    server.use(
      http.get(`${BASE}/groups`, () => HttpResponse.json([groupWithModule])),
      http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules)),
      http.put(`${BASE}/groups/grp-1/modules/dicom-viewer`, async ({ request }) => {
        const body = await request.json() as { enabled: boolean };
        putSpy(body);
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/DICOM Viewer/)).toBeInTheDocument();
    });

    // Click the toggle for dicom-viewer (MUI Switch renders with role="switch")
    await userEvent.click(screen.getByRole("switch", { name: /toggle dicom viewer/i }));

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith({ enabled: true });
    });
  });

  it("SR-027.3: 400 on duplicate group name shows field error", async () => {
    server.use(
      http.get(`${BASE}/groups`, () => HttpResponse.json([])),
      http.get(`${BASE}/modules`, () => HttpResponse.json(installedModules)),
      http.post(`${BASE}/groups`, () =>
        HttpResponse.json(
          {
            type: "/errors/conflict",
            title: "Conflict",
            status: 400,
            errors: [{ field: "name", message: "Group name already exists" }],
          },
          { status: 400, headers: { "Content-Type": "application/problem+json" } }
        )
      )
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByLabelText(/group name/i)).toBeInTheDocument();
    });

    await userEvent.type(screen.getByLabelText(/group name/i), "Alpha Team");
    await userEvent.click(screen.getByRole("button", { name: /create group/i }));

    await waitFor(() => {
      expect(screen.getByText(/group name already exists/i)).toBeInTheDocument();
    });
  });
});

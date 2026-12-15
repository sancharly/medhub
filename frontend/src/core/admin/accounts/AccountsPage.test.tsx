import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider as MuiThemeProvider } from "@mui/material/styles";
import { ConfirmProvider } from "../../confirm/ConfirmProvider";
import { server } from "../../../tests/setup";
import { AccountsPage } from "./AccountsPage";
import { theme } from "../../theme/theme";

const BASE = "http://localhost/api/v1";

const adminMe = {
  id: "admin-1",
  email: "admin@test.com",
  userType: "ADMIN",
  state: "ACTIVE",
};

const sysadminMe = {
  id: "sys-1",
  email: "sys@test.com",
  userType: "SYSADMIN",
  state: "ACTIVE",
};

const accounts = [
  {
    id: "u1",
    firstName: "Alice",
    surname: "Smith",
    email: "alice@test.com",
    userType: "PATIENT",
    state: "ACTIVE",
    createdAt: "2024-01-01T00:00:00Z",
  },
  {
    id: "u2",
    firstName: "Bob",
    surname: "Jones",
    email: "bob@test.com",
    userType: "DOCTOR",
    state: "INACTIVE",
    createdAt: "2024-01-01T00:00:00Z",
  },
];

const accountsResponse = { items: accounts, total: 2, page: 1, pageSize: 20 };

function renderPage(meResponse = adminMe) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  server.use(
    http.get(`${BASE}/me`, () => HttpResponse.json(meResponse))
  );

  return render(
    <MuiThemeProvider theme={theme}>
      <QueryClientProvider client={client}>
        <ConfirmProvider>
          <MemoryRouter>
            <AccountsPage />
          </MemoryRouter>
        </ConfirmProvider>
      </QueryClientProvider>
    </MuiThemeProvider>
  );
}

describe("AccountsPage", () => {
  it("SR-009 AC-1/2: account list shows non-clinical fields only; no clinical data", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json(accountsResponse))
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Alice/)).toBeInTheDocument();
    });

    // Clinical fields must not appear
    expect(screen.queryByText(/diagnosis/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/medication/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/prescription/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/condition/i)).not.toBeInTheDocument();

    // Non-clinical fields present
    expect(screen.getByText(/alice@test.com/i)).toBeInTheDocument();
    expect(screen.getByText(/patient/i)).toBeInTheDocument();
  });

  it("SR-032.4: admin creator user-type select does not offer System Administrator", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 20 }))
    );

    renderPage(adminMe);

    await waitFor(() => {
      expect(screen.getByLabelText(/user type/i)).toBeInTheDocument();
    });

    const select = screen.getByLabelText(/user type/i);
    await userEvent.click(select);

    await waitFor(() => {
      expect(screen.queryByRole("option", { name: /system administrator/i })).not.toBeInTheDocument();
    });
  });

  it("SR-032.5: sysadmin creator can select System Administrator", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 20 }))
    );

    renderPage(sysadminMe);

    await waitFor(() => {
      expect(screen.getByLabelText(/user type/i)).toBeInTheDocument();
    });

    const select = screen.getByLabelText(/user type/i);
    await userEvent.click(select);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: /system administrator/i })).toBeInTheDocument();
    });
  });

  it("SR-032.2: create with missing fields shows error", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 20 }))
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /create account/i })).toBeInTheDocument();
    });

    expect(screen.getByRole("button", { name: /create account/i })).toBeDisabled();
  });

  it("SR-032.3: duplicate email 409 mapped to email field error", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 20 })),
      http.post(`${BASE}/accounts`, () =>
        HttpResponse.json(
          {
            type: "/errors/conflict",
            title: "Conflict",
            status: 409,
            errors: [{ field: "email", message: "Email already in use" }],
          },
          { status: 409, headers: { "Content-Type": "application/problem+json" } }
        )
      )
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByLabelText(/first name/i)).toBeInTheDocument();
    });

    await userEvent.type(screen.getByLabelText(/first name/i), "John");
    await userEvent.type(screen.getByLabelText(/surname/i), "Doe");
    await userEvent.type(screen.getByLabelText(/email/i), "dup@test.com");

    // Select user type
    const select = screen.getByLabelText(/user type/i);
    await userEvent.click(select);
    await waitFor(() => expect(screen.getByRole("option", { name: /patient/i })).toBeInTheDocument());
    await userEvent.click(screen.getByRole("option", { name: /patient/i }));

    await userEvent.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() => {
      expect(screen.getByText(/email already in use/i)).toBeInTheDocument();
    });
  });

  it("SR-034.6 / ADR-0013: delete dialog shows email + type + lost-code warning text", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json(accountsResponse))
    );

    renderPage(sysadminMe);

    await waitFor(() => {
      expect(screen.getByText(/Alice/)).toBeInTheDocument();
    });

    const deleteButtons = screen.getAllByRole("button", { name: /delete/i });
    await userEvent.click(deleteButtons[0]);

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/alice@test.com/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/patient/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/unrecoverable/i)).toBeInTheDocument();
  });

  it("ADR-0013: delete dialog states anonymization, retrieval-code, and email-release semantics", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json(accountsResponse))
    );

    renderPage(sysadminMe);

    await waitFor(() => {
      expect(screen.getByText(/Alice/)).toBeInTheDocument();
    });

    const deleteButtons = screen.getAllByRole("button", { name: /delete/i });
    await userEvent.click(deleteButtons[0]);

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/anonymiz/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/5 years/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/retrieval code/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/never stored/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/released/i)).toBeInTheDocument();
  });

  it("TASK-264 AC 4 (PRB-115): Reactivate is offered on DEACTIVATED rows only, Resend activation on INACTIVE rows only", async () => {
    const reactivateSpy = vi.fn();
    const rows = [
      ...accounts,
      {
        id: "u3",
        firstName: "Carol",
        surname: "Lee",
        email: "carol@test.com",
        userType: "PATIENT",
        state: "DEACTIVATED",
        createdAt: "2024-01-01T00:00:00Z",
      },
      {
        id: "u4",
        firstName: "Dan",
        surname: "Roe",
        email: "erased-u4@deleted.invalid",
        userType: "PATIENT",
        state: "DELETED",
        createdAt: "2024-01-01T00:00:00Z",
      },
    ];
    server.use(
      http.get(`${BASE}/accounts`, () =>
        HttpResponse.json({ items: rows, total: rows.length, page: 1, pageSize: 20 })
      ),
      http.post(`${BASE}/accounts/u3/reactivate`, () => {
        reactivateSpy();
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage(sysadminMe);
    await waitFor(() => {
      expect(screen.getByText(/Carol/)).toBeInTheDocument();
    });

    const rowOf = (email: string) => screen.getByText(email).closest("tr") as HTMLElement;
    const names = (email: string) =>
      within(rowOf(email))
        .queryAllByRole("button")
        .map((b) => b.textContent);
    expect(names("alice@test.com")).toEqual(["Deactivate", "Delete"]);
    expect(names("bob@test.com")).toEqual(["Resend activation", "Delete"]);
    expect(names("carol@test.com")).toEqual(["Reactivate", "Delete"]);
    expect(names("erased-u4@deleted.invalid")).toEqual([]);

    await userEvent.click(
      within(rowOf("carol@test.com")).getByRole("button", { name: "Reactivate" })
    );
    await waitFor(() => {
      expect(reactivateSpy).toHaveBeenCalled();
    });
  });

  it("TASK-264 AC 4 (PRB-115): the refusal to reactivate is shown", async () => {
    const detail = "Only a deactivated account can be reactivated. Nothing was changed.";
    let lists = 0;
    server.use(
      http.get(`${BASE}/accounts`, () => {
        lists += 1;
        return HttpResponse.json({
          items: [{ ...accounts[0], id: "u3", email: "carol@test.com", state: "DEACTIVATED" }],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      }),
      http.post(`${BASE}/accounts/u3/reactivate`, () =>
        HttpResponse.json(
          {
            type: "https://medhub.example/errors/account-not-deactivated",
            title: "Conflict",
            status: 409,
            detail,
            instance: "/api/v1/accounts/u3/reactivate",
            errors: [],
          },
          { status: 409, headers: { "content-type": "application/problem+json" } }
        )
      )
    );

    renderPage(sysadminMe);
    await userEvent.click(await screen.findByRole("button", { name: "Reactivate" }));

    expect(await screen.findByText(detail)).toBeInTheDocument();
    // the stale row is reloaded
    await waitFor(() => {
      expect(lists).toBeGreaterThan(1);
    });
  });

  it("an admin can resend an activation email for an inactive account", async () => {
    const resendSpy = vi.fn();

    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json(accountsResponse)),
      http.post(`${BASE}/accounts/u2/resend-activation`, () => {
        resendSpy();
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage(sysadminMe);

    await waitFor(() => {
      expect(screen.getByText(/Bob/)).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /resend activation/i }));

    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(screen.getByText(/activation email resent/i)).toBeInTheDocument();
    });
  });

  it("SR-027.2: cancelling delete dialog issues no request", async () => {
    const deleteSpy = vi.fn();

    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json(accountsResponse)),
      http.delete(`${BASE}/accounts/u1`, () => {
        deleteSpy();
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage(sysadminMe);

    await waitFor(() => {
      expect(screen.getByText(/Alice/)).toBeInTheDocument();
    });

    const deleteButtons = screen.getAllByRole("button", { name: /delete/i });
    await userEvent.click(deleteButtons[0]);

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /cancel/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it("TASK-269 AC 1 (PRB-116, SR-027 AC 5): Delete opens with the focus on Cancel, and Enter closes it without a request", async () => {
    const deleteSpy = vi.fn();
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json(accountsResponse)),
      http.delete(`${BASE}/accounts/u1`, () => {
        deleteSpy();
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage(sysadminMe);
    await waitFor(() => {
      expect(screen.getByText(/Alice/)).toBeInTheDocument();
    });

    await userEvent.click(screen.getAllByRole("button", { name: /delete/i })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();

    await userEvent.keyboard("{Enter}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it("TASK-269 AC 2 (PRB-120): the name and the e-mail break inside a word, and the row actions wrap", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () =>
        HttpResponse.json({
          items: [
            {
              ...accounts[0],
              surname: "Wolfeschlegelsteinhausenberger",
              email: "erased-0a1b2c3d-0000-4000-8000-000000000001@deleted.invalid",
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        })
      )
    );

    renderPage(sysadminMe);
    const name = await screen.findByRole("cell", { name: /Wolfeschlegelsteinhausenberger/ });
    expect(name).toHaveStyle({ overflowWrap: "anywhere" });
    expect(screen.getByRole("cell", { name: /@deleted\.invalid/ })).toHaveStyle({
      overflowWrap: "anywhere",
    });
    const actions = screen.getByRole("button", { name: "Delete" }).parentElement;
    expect(actions).toHaveStyle({ flexWrap: "wrap" });
  });

  it("TASK-269 QA (SR-020): below md the hidden header is 1px by 1px, not as large as the table", async () => {
    server.use(http.get(`${BASE}/accounts`, () => HttpResponse.json(accountsResponse)));
    renderPage(sysadminMe);
    await screen.findByText(/Alice/);

    // jsdom does not apply media queries, so read the rule emotion injected for the header
    const css = Array.from(document.querySelectorAll("style"))
      .map((style) => style.textContent ?? "")
      .join("");
    const rule = /@media[^{]*\{[^{}]*thead\{([^}]*)\}/.exec(css.replace(/\s+/g, ""));
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain("width:1px");
    expect(rule![1]).toContain("height:1px");
    expect(rule![1]).not.toMatch(/(^|;)(width|height):100%/);
  });

  // TASK-266 (PRB-112): 23 accounts, 20 to a page. The server pages the list; the page offers the others.
  function pagedAccounts() {
    const rows = Array.from({ length: 23 }, (_, i) => ({
      id: `p${i + 1}`,
      firstName: `First${String(i + 1).padStart(2, "0")}`,
      surname: "Paged",
      email: `p${i + 1}@test.com`,
      userType: "PATIENT",
      state: "ACTIVE",
      createdAt: "2024-01-01T00:00:00Z",
    }));
    const requested: string[] = [];
    const handler = http.get(`${BASE}/accounts`, ({ request }) => {
      const url = new URL(request.url);
      const page = Number(url.searchParams.get("page") ?? "1");
      const pageSize = Number(url.searchParams.get("page_size") ?? "20");
      requested.push(`${page}/${pageSize}`);
      return HttpResponse.json({
        items: rows.slice((page - 1) * pageSize, page * pageSize),
        total: rows.length,
        page,
        pageSize,
      });
    });
    return { rows, requested, handler };
  }

  it("TASK-266 AC 1 (PRB-112): the 21st to 23rd accounts are reached on page 2", async () => {
    const { requested, handler } = pagedAccounts();
    server.use(handler);

    renderPage(sysadminMe);
    expect(await screen.findByText("First20 Paged")).toBeInTheDocument();
    expect(screen.queryByText("First21 Paged")).not.toBeInTheDocument();
    expect(screen.getByText("1\u201320 of 23")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /next page/i }));

    expect(await screen.findByText("First21 Paged")).toBeInTheDocument();
    expect(screen.getByText("First23 Paged")).toBeInTheDocument();
    expect(screen.queryByText("First20 Paged")).not.toBeInTheDocument();
    expect(screen.getByText("21\u201323 of 23")).toBeInTheDocument();
    expect(requested).toContain("2/20");
  });

  it("TASK-266 AC 3 (PRB-112): Deactivate on page 2 reloads page 2 and the row shows its new state", async () => {
    const { rows, requested, handler } = pagedAccounts();
    server.use(
      handler,
      http.post(`${BASE}/accounts/p22/deactivate`, () => {
        rows[21].state = "DEACTIVATED";
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage(sysadminMe);
    await userEvent.click(await screen.findByRole("button", { name: /next page/i }));
    const row = (await screen.findByText("p22@test.com")).closest("tr") as HTMLElement;
    const before = requested.length;

    await userEvent.click(within(row).getByRole("button", { name: "Deactivate" }));

    await waitFor(() => {
      expect(within(row).getByText("DEACTIVATED")).toBeInTheDocument();
    });
    expect(requested.slice(before)).toContain("2/20");
    expect(within(row).getByRole("button", { name: "Reactivate" })).toBeInTheDocument();
  });

  it("TASK-266: a page size of 50 is requested when chosen", async () => {
    const { requested, handler } = pagedAccounts();
    server.use(handler);

    renderPage(sysadminMe);
    await screen.findByText("First20 Paged");
    await userEvent.click(screen.getByRole("combobox", { name: /rows per page/i }));
    await userEvent.click(await screen.findByRole("option", { name: "50" }));

    expect(await screen.findByText("First23 Paged")).toBeInTheDocument();
    expect(requested).toContain("1/50");
  });

  it.each([
    ["PATIENT", accounts[0]],
    [
      "SYSADMIN",
      {
        id: "u3",
        firstName: "Carol",
        surname: "Root",
        email: "carol@test.com",
        userType: "SYSADMIN",
        state: "ACTIVE",
        createdAt: "2024-01-01T00:00:00Z",
      },
    ],
  ])(
    "SR-034 AC 5/6 (PRB-111): confirming the delete of a %s row sends the confirmation body and refreshes the list",
    async (_type, target) => {
      let listCalls = 0;
      const seen: { contentType: string | null; body: unknown }[] = [];
      server.use(
        http.get(`${BASE}/accounts`, () => {
          listCalls += 1;
          return HttpResponse.json({ items: [target], total: 1, page: 1, pageSize: 20 });
        }),
        http.delete(`${BASE}/accounts/${target.id}`, async ({ request }) => {
          seen.push({
            contentType: request.headers.get("content-type"),
            body: await request.json(),
          });
          return HttpResponse.json({ datasetId: "d1", message: "Account deleted." });
        })
      );

      renderPage(sysadminMe);
      await waitFor(() => {
        expect(screen.getByText(new RegExp(target.firstName))).toBeInTheDocument();
      });

      await userEvent.click(screen.getAllByRole("button", { name: /delete/i })[0]);
      await userEvent.click(await screen.findByRole("button", { name: /delete permanently/i }));

      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });
      expect(seen).toHaveLength(1);
      expect(seen[0].contentType).toMatch(/application\/json/);
      expect(seen[0].body).toEqual({
        confirmEmail: target.email,
        confirmAccountType: target.userType,
      });
      await waitFor(() => expect(listCalls).toBe(2));
    }
  );

  it("SR-034 AC 9: the refusal to deactivate the last active administrator is shown", async () => {
    const detail = "This is the only active system administrator. Nothing was changed.";
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json(accountsResponse)),
      http.post(`${BASE}/accounts/u1/deactivate`, () =>
        HttpResponse.json(
          {
            type: "https://medhub.example/errors/last-active-system-administrator",
            title: "Conflict",
            status: 409,
            detail,
            instance: "/api/v1/accounts/u1/deactivate",
            errors: [],
          },
          { status: 409, headers: { "content-type": "application/problem+json" } }
        )
      )
    );

    renderPage(sysadminMe);
    await waitFor(() => {
      expect(screen.getByText(/Alice/)).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /deactivate/i }));

    expect(await screen.findByText(detail)).toBeInTheDocument();
  });

  it("SR-034 AC 9: the refusal to delete the last active administrator is shown", async () => {
    const detail = "This is the only active system administrator. Nothing was changed.";
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json(accountsResponse)),
      http.delete(`${BASE}/accounts/u1`, () =>
        HttpResponse.json(
          {
            type: "https://medhub.example/errors/last-active-system-administrator",
            title: "Conflict",
            status: 409,
            detail,
            instance: "/api/v1/accounts/u1",
            errors: [],
          },
          { status: 409, headers: { "content-type": "application/problem+json" } }
        )
      )
    );

    renderPage(sysadminMe);
    await waitFor(() => {
      expect(screen.getByText(/Alice/)).toBeInTheDocument();
    });

    await userEvent.click(screen.getAllByRole("button", { name: /delete/i })[0]);
    await userEvent.click(await screen.findByRole("button", { name: /delete permanently/i }));

    expect(await screen.findByText(detail)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("SR-034.1: Deactivate disabled for acting sysadmin's own row", async () => {
    const selfAccount = {
      id: "sys-1",
      firstName: "System",
      surname: "Admin",
      email: "sys@test.com",
      userType: "SYSADMIN",
      state: "ACTIVE",
      createdAt: "2024-01-01T00:00:00Z",
    };

    const withSelf = { items: [selfAccount, ...accounts], total: 3, page: 1, pageSize: 20 };

    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json(withSelf))
    );

    renderPage(sysadminMe);

    await waitFor(() => {
      expect(screen.getByText(/sys@test.com/i)).toBeInTheDocument();
    });

    const rows = screen.getAllByRole("row");
    const selfRow = rows.find((row) => within(row).queryByText(/sys@test.com/i));
    expect(selfRow).toBeDefined();

    const deactivateBtn = within(selfRow!).getByRole("button", { name: /deactivate/i });
    expect(deactivateBtn).toBeDisabled();
  });

  it("SR-034 sysadmin-only: lifecycle actions absent for admin role", async () => {
    server.use(
      http.get(`${BASE}/accounts`, () => HttpResponse.json(accountsResponse))
    );

    renderPage(adminMe);

    await waitFor(() => {
      expect(screen.getByText(/Alice/)).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: /deactivate/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /delete/i })).not.toBeInTheDocument();
  });
});

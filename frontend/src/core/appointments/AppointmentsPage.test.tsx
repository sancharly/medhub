import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider as MuiThemeProvider } from "@mui/material/styles";
import { ConfirmProvider } from "../confirm/ConfirmProvider";
import { server } from "../../tests/setup";
import { AppointmentsPage } from "./AppointmentsPage";
import { theme } from "../theme/theme";

const BASE = "http://localhost/api/v1";

const patientMe = {
  id: "user-1",
  email: "p@test.com",
  userType: "PATIENT",
  state: "ACTIVE",
  clinicTimeZone: "Europe/Madrid",
};

const doctorMe = {
  id: "doc-1",
  email: "doc@test.com",
  userType: "DOCTOR",
  state: "ACTIVE",
  clinicTimeZone: "Europe/Madrid",
};

const pendingAppointment = {
  id: "appt-1",
  doctorId: "doc-1",
  patientId: "user-1",
  scheduledAt: "2025-03-15T10:00:00Z",
  state: "PENDING",
  createdAt: "2025-03-01T00:00:00Z",
};

const confirmedAppointment = {
  id: "appt-2",
  doctorId: "doc-1",
  patientId: "user-1",
  scheduledAt: "2025-04-01T14:00:00Z",
  state: "CONFIRMED",
  createdAt: "2025-03-01T00:00:00Z",
};

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <MuiThemeProvider theme={theme}>
      <QueryClientProvider client={client}>
        <ConfirmProvider>
          <MemoryRouter>
            <AppointmentsPage />
          </MemoryRouter>
        </ConfirmProvider>
      </QueryClientProvider>
    </MuiThemeProvider>
  );
}

describe("AppointmentsPage", () => {
  it("SR-035.4/5: patient sees Pending appointment with Confirm and Decline buttons", async () => {
    server.use(
      http.get(`${BASE}/me`, () => HttpResponse.json(patientMe)),
      http.get(`${BASE}/appointments`, () =>
        HttpResponse.json([pendingAppointment])
      )
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/doc-1/)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /confirm/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /decline/i })).toBeInTheDocument();
  });

  it("SR-035.5: patient confirming calls POST /appointments/{id}/confirm", async () => {
    const confirmSpy = vi.fn();

    server.use(
      http.get(`${BASE}/me`, () => HttpResponse.json(patientMe)),
      http.get(`${BASE}/appointments`, () =>
        HttpResponse.json([pendingAppointment])
      ),
      http.post(`${BASE}/appointments/appt-1/confirm`, () => {
        confirmSpy();
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /confirm/i })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /confirm/i }));

    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalled();
    });
  });

  it("SR-035.7: patient can decline a CONFIRMED appointment", async () => {
    server.use(
      http.get(`${BASE}/me`, () => HttpResponse.json(patientMe)),
      http.get(`${BASE}/appointments`, () =>
        HttpResponse.json([confirmedAppointment])
      )
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/doc-1/)).toBeInTheDocument();
    });

    expect(screen.getByRole("button", { name: /decline/i })).toBeInTheDocument();
  });

  it("SR-035.9: doctor sees state chip but no confirm/decline controls", async () => {
    server.use(
      http.get(`${BASE}/me`, () => HttpResponse.json(doctorMe)),
      http.get(`${BASE}/appointments`, () =>
        HttpResponse.json([pendingAppointment])
      )
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/PENDING/i)).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: /confirm/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /decline/i })).not.toBeInTheDocument();
  });

  it("SR-010.2: create form: missing fields shows error / blocked (doctor role)", async () => {
    server.use(
      http.get(`${BASE}/me`, () => HttpResponse.json(doctorMe)),
      http.get(`${BASE}/appointments`, () => HttpResponse.json([]))
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /schedule/i })).toBeInTheDocument();
    });

    const submitBtn = screen.getByRole("button", { name: /schedule/i });
    expect(submitBtn).toBeDisabled();
  });

  it("SR-035.9: patient does not see create appointment form", async () => {
    server.use(
      http.get(`${BASE}/me`, () => HttpResponse.json(patientMe)),
      http.get(`${BASE}/appointments`, () => HttpResponse.json([]))
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Appointments/)).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: /schedule/i })).not.toBeInTheDocument();
  });

  it("SR-011: renders exactly the server-returned appointments, no widening", async () => {
    const appts = [pendingAppointment, confirmedAppointment];
    server.use(
      http.get(`${BASE}/me`, () => HttpResponse.json(patientMe)),
      http.get(`${BASE}/appointments`, () => HttpResponse.json(appts))
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText(/doc-1/).length).toBeGreaterThan(0);
    });

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(appts.length);
  });

  it("SR-027.2: decline requires confirmation dialog", async () => {
    const declineSpy = vi.fn();

    server.use(
      http.get(`${BASE}/me`, () => HttpResponse.json(patientMe)),
      http.get(`${BASE}/appointments`, () =>
        HttpResponse.json([pendingAppointment])
      ),
      http.post(`${BASE}/appointments/appt-1/decline`, () => {
        declineSpy();
        return new HttpResponse(null, { status: 204 });
      })
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /decline/i })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /decline/i }));

    // Dialog should appear before any request
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(declineSpy).not.toHaveBeenCalled();
  });
});

// TASK-268 (PRB-117, SR-010 AC 1, SR-035 AC 2): the time typed is clinic time, whatever zone the
// browser is in. vitest.config.ts puts the browser in America/New_York, the clinic is Europe/Madrid.
describe("AppointmentsPage time zone", () => {
  async function schedule(typed: string) {
    let sent: { scheduledAt?: string } | undefined;
    server.use(
      http.get(`${BASE}/me`, () => HttpResponse.json(doctorMe)),
      http.get(`${BASE}/appointments`, () => HttpResponse.json([])),
      http.post(`${BASE}/appointments`, async ({ request }) => {
        sent = (await request.json()) as { scheduledAt?: string };
        return HttpResponse.json(pendingAppointment, { status: 201 });
      })
    );
    renderPage();
    await waitFor(() => expect(screen.getByLabelText(/Date & Time/)).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/Doctor ID/), { target: { value: "doc-1" } });
    fireEvent.change(screen.getByLabelText(/Patient ID/), { target: { value: "user-1" } });
    fireEvent.change(screen.getByLabelText(/Date & Time/), { target: { value: typed } });
    return () => sent;
  }

  it("SR-010.1: 09:30 typed in a New York browser is sent as 09:30 with the Madrid offset", async () => {
    const sent = await schedule("2031-05-16T09:30");
    await userEvent.click(screen.getByRole("button", { name: /^schedule$/i }));
    await waitFor(() => expect(sent()).toBeDefined());
    expect(sent()?.scheduledAt).toBe("2031-05-16T09:30:00+02:00");
  });

  it("SR-010.1: the form says the time is clinic time, naming the zone", async () => {
    await schedule("2031-05-16T09:30");
    expect(screen.getByText(/Europe\/Madrid/)).toBeInTheDocument();
  });

  it("SR-010.1: the offset follows the daylight-saving change of the date typed", async () => {
    const sent = await schedule("2031-01-10T09:30");
    await userEvent.click(screen.getByRole("button", { name: /^schedule$/i }));
    await waitFor(() => expect(sent()).toBeDefined());
    expect(sent()?.scheduledAt).toBe("2031-01-10T09:30:00+01:00");
  });

  it("SR-010.1: a time that does not exist in the clinic zone is not sent", async () => {
    const sent = await schedule("2031-03-30T02:30");
    expect(screen.getByRole("button", { name: /^schedule$/i })).toBeDisabled();
    expect(screen.getByText(/does not exist/i)).toBeInTheDocument();
    expect(sent()).toBeUndefined();
  });

  it("SR-010.1: a time that happens twice when the clocks go back is not sent, and the page says why", async () => {
    const sent = await schedule("2031-10-26T02:30");
    expect(screen.getByRole("button", { name: /^schedule$/i })).toBeDisabled();
    expect(screen.getByText(/happens twice/i)).toBeInTheDocument();
    expect(sent()).toBeUndefined();
  });

  it("SR-010.1: the hour either side of the repeated hour is sent with its own offset", async () => {
    const sent = await schedule("2031-10-26T03:30");
    await userEvent.click(screen.getByRole("button", { name: /^schedule$/i }));
    await waitFor(() => expect(sent()).toBeDefined());
    expect(sent()?.scheduledAt).toBe("2031-10-26T03:30:00+01:00");
  });

  it("SR-010.1: the list shows the clinic's clock time with the zone named, not the browser's", async () => {
    server.use(
      http.get(`${BASE}/me`, () => HttpResponse.json(patientMe)),
      http.get(`${BASE}/appointments`, () =>
        HttpResponse.json([{ ...pendingAppointment, scheduledAt: "2031-05-16T07:30:00Z" }])
      )
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getByText("Friday 16 May 2031 at 09:30 (Europe/Madrid)")).toBeInTheDocument()
    );
  });
});

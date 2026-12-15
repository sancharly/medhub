import { expect, test, type Page } from "@playwright/test";
import {
  BASE_URL,
  creds,
  expectNoPageErrors,
  goTo,
  signInThroughPage,
  signOut,
  watch,
} from "./helpers";
import { Api, createActiveAccount, mailTo, world, type Person, type World } from "./seed";

// TASK-111, SR-019 AC 1 (appointment scheduling, consent), SR-027 AC 2, AC 3 and AC 5, SR-008: a doctor
// schedules two appointments; the patient confirms one and declines the other (behind the confirmation); the
// confirmed one gives the doctor access to the patient's records, which the patient sees as a consent and
// revokes (behind the confirmation); the doctor is then refused, and the patient grants access again by name.
// One patient per browser run keeps the shared doctor's other patients out of it.

let kept: World;
let patient: Person;
test.beforeAll(async ({ browserName }) => {
  kept = await world(BASE_URL);
  const root = await Api.signedIn(BASE_URL, creds().sysadmin, creds().password);
  patient = await createActiveAccount(BASE_URL, root, "PATIENT", kept.tag, `${browserName}-appt`);
  await root.dispose();
});
test.describe.configure({ mode: "serial" });

const entriesUrl = () => `/patients/${patient.id}/clinical-entries`;
const item = (page: Page, day: RegExp) =>
  page.getByRole("listitem").filter({ hasText: patient.id }).filter({ hasText: day });

/** Fills the scheduling form as the doctor. */
async function schedule(page: Page, when: string) {
  await page.getByLabel("Doctor ID").fill(kept.doctor.id);
  await page.getByLabel("Patient ID").fill(patient.id);
  await page.getByLabel("Date & Time").fill(when);
  await page.getByRole("button", { name: "Schedule" }).click();
}

// The two appointments are told apart by their day. They are at noon, so a time zone does not move them to
// another day in the list (the time of day is checked by its own test, PRB-117).
const first = /14 May 2031/;
const second = /15 May 2031/;

test("the doctor schedules two appointments and sees them pending", async ({ page }) => {
  const seen = await watch(page);
  await signInThroughPage(page, kept.doctor);
  await goTo(page, "Appointments");
  await expect(page.getByRole("heading", { name: "Schedule Appointment" })).toBeVisible();
  await schedule(page, "2031-05-14T12:00");
  await expect(item(page, first)).toContainText("PENDING");
  await schedule(page, "2031-05-15T12:00");
  await expect(item(page, second)).toContainText("PENDING");
  // A doctor does not answer for the patient: no Confirm or Decline on the doctor's page.
  await expect(page.getByRole("button", { name: "Confirm" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Decline" })).toHaveCount(0);
  await signOut(page);
  await expectNoPageErrors(seen);
});

test("the patient confirms one appointment and declines the other behind the confirmation", async ({
  page,
}) => {
  const seen = await watch(page);
  await signInThroughPage(page, patient);
  await expect(page).toHaveURL(/\/appointments$/);
  // A patient does not schedule: the form is the doctor's.
  await expect(page.getByRole("heading", { name: "Schedule Appointment" })).toHaveCount(0);
  await expect(item(page, first)).toContainText("PENDING");
  await expect(item(page, second)).toContainText("PENDING");

  await item(page, first).getByRole("button", { name: "Confirm" }).click();
  await expect(item(page, first)).toContainText("CONFIRMED");

  // Decline asks first. Cancel leaves it pending; the focus starts on Cancel (SR-027 AC 5).
  await item(page, second).getByRole("button", { name: "Decline" }).click();
  const dialog = page.getByRole("dialog", { name: "Decline appointment" });
  await expect(dialog).toContainText("Are you sure");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(item(page, second)).toContainText("PENDING");
  await item(page, second).getByRole("button", { name: "Decline" }).click();
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(item(page, second)).toContainText("DECLINED");
  await expect(item(page, second).getByRole("button", { name: "Decline" })).toHaveCount(0);

  // The confirmed appointment is a consent grant the patient can see.
  await goTo(page, "Consent");
  await expect(page.getByRole("heading", { name: "My Consents" })).toBeVisible();
  await expect(page.getByText(`Doctor: ${kept.doctor.id}`)).toBeVisible();
  await expect(page.getByText(/^APPOINTMENT \(/)).toBeVisible();
  await signOut(page);
  await expectNoPageErrors(seen);
});

test("with the consent the doctor lists the patient and opens the records", async ({ page }) => {
  const seen = await watch(page);
  await signInThroughPage(page, kept.doctor);
  await expect(page).toHaveURL(/\/patients$/);
  await page.getByRole("button", { name: `${patient.firstName} ${patient.surname}` }).click();
  await expect(page).toHaveURL(new RegExp(`${patient.id}/clinical-entries$`));
  await expect(page.getByRole("heading", { name: "Clinical Entries" })).toBeVisible();
  await signOut(page);
  await expectNoPageErrors(seen);
});

test("the patient revokes the consent behind the confirmation and the doctor is refused", async ({
  page,
  browser,
}) => {
  const seen = await watch(page);
  await signInThroughPage(page, patient);
  await goTo(page, "Consent");
  await page.getByRole("button", { name: "Revoke" }).click();
  const dialog = page.getByRole("dialog", { name: "Revoke consent" });
  await expect(dialog).toContainText("The doctor will lose access");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(`Doctor: ${kept.doctor.id}`)).toBeVisible();
  await page.getByRole("button", { name: "Revoke" }).click();
  const revoked = page.waitForResponse(
    (r) => r.request().method() === "DELETE" && r.url().includes("/consents/")
  );
  await dialog.getByRole("button", { name: "Confirm" }).click();
  expect((await revoked).status()).toBe(204);
  await signOut(page);

  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE_URL });
  const doctorPage = await context.newPage();
  await signInThroughPage(doctorPage, kept.doctor);
  await expect(
    doctorPage.getByRole("button", { name: `${patient.firstName} ${patient.surname}` })
  ).toHaveCount(0);
  await doctorPage.goto(entriesUrl());
  await expect(
    doctorPage.getByText("Access denied. You do not have permission to view these records.")
  ).toBeVisible();
  await signOut(doctorPage);
  await context.close();
  await expectNoPageErrors(seen);
});

// PRB-118: after a revocation the page lists no grant that is not active, and says so when none is left.
test("a revoked consent is no longer listed as a grant (PRB-118)", async ({ page }) => {
  await signInThroughPage(page, patient);
  await goTo(page, "Consent");
  await expect(page.getByText("No active consent grants.")).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(0);
});

test("the patient grants the doctor access by name and the doctor is let in again", async ({
  page,
  browser,
}) => {
  const seen = await watch(page);
  await signInThroughPage(page, patient);
  await goTo(page, "Consent");
  await page.getByLabel("Doctor ID").fill(kept.doctor.id);
  await page.getByRole("button", { name: "Grant" }).click();
  await expect(page.getByText(`Doctor: ${kept.doctor.id}`)).toBeVisible();
  await signOut(page);

  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE_URL });
  const doctorPage = await context.newPage();
  await signInThroughPage(doctorPage, kept.doctor);
  await doctorPage.goto(entriesUrl());
  await expect(doctorPage.getByRole("heading", { name: "Clinical Entries" })).toBeVisible();
  await signOut(doctorPage);
  await context.close();
  await expectNoPageErrors(seen);
});

// PRB-118: grant, revoke, grant leaves one row, which is the one that gives access; granting the same doctor
// again adds none, and revoking the listed row is what ends the doctor's access (SR-008 AC 4, SR-036 AC 7).
test("grant, revoke and grant again list one row, and one revoke ends the access (PRB-118)", async ({
  page,
  browser,
}) => {
  const seen = await watch(page);
  const doctorRow = page.getByText(`Doctor: ${kept.doctor.id}`);
  const dialog = page.getByRole("dialog", { name: "Revoke consent" });
  await signInThroughPage(page, patient);
  await goTo(page, "Consent");
  await expect(doctorRow).toHaveCount(1);

  await page.getByRole("button", { name: "Revoke" }).click();
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("No active consent grants.")).toBeVisible();

  const grant = async () => {
    await page.getByLabel("Doctor ID").fill(kept.doctor.id);
    const granted = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/consents")
    );
    await page.getByRole("button", { name: "Grant" }).click();
    expect((await granted).status()).toBe(201);
  };
  await grant();
  await expect(doctorRow).toHaveCount(1);
  await grant();
  await expect(doctorRow).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Revoke" })).toHaveCount(1);

  await page.getByRole("button", { name: "Revoke" }).click();
  const revoked = page.waitForResponse(
    (r) => r.request().method() === "DELETE" && r.url().includes("/consents/")
  );
  await dialog.getByRole("button", { name: "Confirm" }).click();
  expect((await revoked).status()).toBe(204);
  await expect(page.getByText("No active consent grants.")).toBeVisible();
  await signOut(page);

  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE_URL });
  const doctorPage = await context.newPage();
  await signInThroughPage(doctorPage, kept.doctor);
  await doctorPage.goto(entriesUrl());
  await expect(
    doctorPage.getByText("Access denied. You do not have permission to view these records.")
  ).toBeVisible();
  await signOut(doctorPage);
  await context.close();
  await expectNoPageErrors(seen);
});

// PRB-117 (SR-010 AC 1, SR-035 AC 2): the time typed is clock time in the clinic's zone (CLINIC_TIME_ZONE, Europe/Madrid on
// the test stack), whatever the browser's zone. The browser here is in New York, so a time that followed the browser's
// zone would show 3:30 AM or be sent as 09:30 UTC. The list and the mail state the clinic's clock time and name the zone.
test.describe("the time of an appointment", () => {
  test.use({ timezoneId: "America/New_York" });
  test("is shown as it was typed, in the clinic's zone, in the list and in the mail (PRB-117)", async ({
    page,
  }) => {
    await signInThroughPage(page, kept.doctor);
    await goTo(page, "Appointments");
    await expect(page.getByLabel("Date & Time")).toBeVisible();
    await expect(page.getByText("Clinic time (Europe/Madrid)")).toBeVisible();
    await schedule(page, "2031-05-16T09:30");
    await expect(item(page, /16 May 2031/)).toContainText(
      "Friday 16 May 2031 at 09:30 (Europe/Madrid)",
      {
        timeout: 5000,
      }
    );
    // The notification mail to the patient states the same clock time and zone.
    const [, said] = await mailTo(
      patient.email,
      /scheduled for (Friday 16 May 2031 at [^\r\n]*?)\.\s/
    );
    expect(said).toBe("Friday 16 May 2031 at 09:30 (Europe/Madrid)");
  });
});

import { expect, test } from "@playwright/test";
import {
  BASE_URL,
  callFromPage,
  expectForbidden,
  creds,
  expectNoPageErrors,
  findAccountRow,
  goTo,
  navigationEntries,
  signInThroughPage,
  signOut,
  watch,
} from "./helpers";
import { Api, createAccount, createActiveAccount, world, type Person, type World } from "./seed";

// TASK-111, SR-019 AC 1 (profile, role-specific data and modules), SR-027 AC 2, AC 3 and AC 5, SR-034: each
// role signs in, lands on its own page, is offered only its own pages and sees its own profile; a call the
// role may not make is refused with 403 when the page itself makes it; an administrator manages accounts
// (deactivate, reactivate, delete with the confirmation) and groups (members and modules) on the page.

let kept: World;
test.beforeAll(async () => {
  kept = await world(BASE_URL);
});

const roles = [
  {
    key: "patient",
    landing: /\/appointments$/,
    heading: "Appointments",
    pages: ["Profile", "Appointments", "My records", "Consent"],
  },
  {
    key: "doctor",
    landing: /\/patients$/,
    heading: "Patients",
    pages: ["Profile", "Appointments", "Patients"],
  },
  {
    key: "admin",
    landing: /\/admin\/accounts$/,
    heading: "Account Management",
    pages: ["Profile", "Appointments", "Accounts"],
  },
  {
    key: "sysadmin",
    landing: /\/admin\/accounts$/,
    heading: "Account Management",
    pages: ["Profile", "Appointments", "Accounts", "Groups"],
  },
] as const;

for (const role of roles) {
  test(`the ${role.key} lands on its page, is offered its own pages and sees its own profile`, async ({
    page,
  }) => {
    const seen = await watch(page);
    const who: Person = kept[role.key];
    await signInThroughPage(page, who);
    await expect(page).toHaveURL(role.landing);
    await expect(page.getByRole("heading", { name: role.heading })).toBeVisible();
    expect(await navigationEntries(page)).toEqual(role.pages);

    await goTo(page, "Profile");
    await expect(page.getByRole("heading", { name: "My Profile" })).toBeVisible();
    await expect(page.getByText(who.firstName, { exact: true })).toBeVisible();
    await expect(page.getByText(who.surname, { exact: true })).toBeVisible();
    await expect(page.getByText(who.email, { exact: true })).toBeVisible();
    await expect(page.getByText(who.userType, { exact: true })).toBeVisible();

    // A page of another role is not shown: the route sends the person back to the profile.
    const other = {
      patient: "/patients",
      doctor: "/admin/accounts",
      admin: "/admin/groups",
      sysadmin: "/consent",
    }[role.key];
    await page.goto(other);
    await expect(page).toHaveURL(/\/profile$/);
    await signOut(page);
    await expectNoPageErrors(seen);
  });
}

test("a call the role may not make is refused with 403 when the page makes it", async ({
  page,
  browser,
}) => {
  const seen = await watch(page);
  await signInThroughPage(page, kept.patient);
  expectForbidden(await callFromPage(page, "GET", "/api/v1/accounts"));
  expectForbidden(
    await callFromPage(page, "POST", "/api/v1/appointments", {
      doctorId: kept.doctor.id,
      patientId: kept.patient.id,
      scheduledAt: "2031-01-01T10:00:00Z",
    })
  );
  expectForbidden(await callFromPage(page, "GET", "/api/v1/clinical-entries/patients"));
  await signOut(page);

  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE_URL });
  const doctorPage = await context.newPage();
  await signInThroughPage(doctorPage, kept.doctor);
  expectForbidden(await callFromPage(doctorPage, "GET", "/api/v1/groups"));
  expectForbidden(await callFromPage(doctorPage, "GET", "/api/v1/me/consents"));
  expectForbidden(
    await callFromPage(doctorPage, "POST", "/api/v1/consents", { doctorId: kept.doctor.id })
  );
  await signOut(doctorPage);
  await context.close();
  await expectNoPageErrors(seen);
});

// One account per browser run goes through the administrator's pages in turn: a group and a module, deactivation,
// reactivation, deletion. The tests share it, so they run in this order.
test.describe("a system administrator manages an account and a group on the pages", () => {
  test.describe.configure({ mode: "serial" });
  let member: Person;
  test.beforeAll(async ({ browserName }) => {
    const root = await Api.signedIn(BASE_URL, creds().sysadmin, creds().password);
    member = await createActiveAccount(
      BASE_URL,
      root,
      "PATIENT",
      kept.tag,
      `${browserName}-member`
    );
    await root.dispose();
  });

  const signInStatus = async () => {
    const api = await Api.open(BASE_URL);
    const response = await api.send("POST", "/auth/login", {
      data: { email: member.email, password: member.password },
    });
    await api.dispose();
    return response.status();
  };

  test("makes a group, adds a member by account id and gives it a module", async ({
    page,
    browserName,
  }) => {
    const seen = await watch(page);
    const asMember = await Api.signedIn(BASE_URL, member.email, member.password);
    const modules = async () =>
      (await asMember.json<{ modules: string[] }>("GET", "/me/modules")).modules;
    expect(await modules()).toEqual([]);

    const name = `UI group ${browserName} ${Date.now().toString(36)}`;
    await signInThroughPage(page, kept.sysadmin);
    await goTo(page, "Groups");
    await expect(page.getByRole("heading", { name: "Groups & Modules" })).toBeVisible();
    await page.getByLabel("Group Name").fill(name);
    await page.getByRole("button", { name: "Create Group" }).click();
    const group = page
      .locator("div")
      .filter({ has: page.getByRole("heading", { name, exact: true }) })
      .last();
    await expect(group.getByText("No members.")).toBeVisible();

    await group.getByLabel("Account ID or email").fill(member.id);
    await group.getByRole("button", { name: "Add member" }).click();
    await expect(group.getByText(`${member.firstName} ${member.surname}`)).toBeVisible();
    const toggle = group.getByRole("switch", { name: /^Toggle / });
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect.poll(modules).toEqual(["dicom-viewer"]);
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect.poll(modules).toEqual([]);
    await asMember.dispose();
    await expectNoPageErrors(seen);
  });

  test("deactivates the account, which then cannot sign in", async ({ page }) => {
    const seen = await watch(page);
    expect(await signInStatus()).toBe(200);
    await signInThroughPage(page, kept.sysadmin);
    const row = await findAccountRow(page, new RegExp(member.email));
    await expect(row).toContainText("ACTIVE");
    await row.getByRole("button", { name: "Deactivate" }).click();
    await expect(row).toContainText("DEACTIVATED");
    expect(await signInStatus()).toBe(401);
    await expectNoPageErrors(seen);
  });

  // PRB-115: "Reactivate" is offered on a DEACTIVATED row, and the account then signs in again.
  test("reactivates the deactivated account on the page (PRB-115)", async ({ page }) => {
    const seen = await watch(page);
    await signInThroughPage(page, kept.sysadmin);
    const row = await findAccountRow(page, new RegExp(member.email));
    await expect(row.getByRole("cell", { name: "DEACTIVATED", exact: true })).toBeVisible();
    await row.getByRole("button", { name: "Reactivate" }).click({ timeout: 5000 });
    // the state cell itself, not a substring that DEACTIVATED also contains
    await expect(row.getByRole("cell", { name: "ACTIVE", exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Reactivate" })).toBeHidden();
    expect(await signInStatus()).toBe(200);
    await expectNoPageErrors(seen);
  });

  // PRB-116: the Delete Account dialog is not the shared confirmation dialog and does not put the focus on Cancel
  // (SR-027 AC 5). Expected to fail until PRB-116 is corrected, then `test.fail` goes.
  test("opens the deletion confirmation with the focus on Cancel (PRB-116)", async ({ page }) => {
    test.fail(true, "PRB-116: the Delete Account dialog does not focus Cancel");
    await signInThroughPage(page, kept.sysadmin);
    const row = await findAccountRow(page, new RegExp(member.email));
    await row.getByRole("button", { name: "Delete" }).click();
    await expect(
      page.getByRole("dialog", { name: "Delete Account" }).getByRole("button", { name: "Cancel" })
    ).toBeFocused({ timeout: 3000 });
  });

  test("deletes the account with the confirmation, and the request carries what the API asks for", async ({
    page,
  }) => {
    const seen = await watch(page);
    // The account was reactivated on the page by the test above (PRB-115).
    expect(await signInStatus()).toBe(200);

    const sent: { body: string | null }[] = [];
    page.on("request", (request) => {
      if (request.method() === "DELETE") sent.push({ body: request.postData() });
    });
    await signInThroughPage(page, kept.sysadmin);
    const row = await findAccountRow(page, new RegExp(member.email));
    await row.getByRole("button", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete Account" });
    await expect(dialog).toContainText(member.email);
    await expect(dialog).toContainText("cannot be undone");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    expect(sent).toEqual([]);

    await row.getByRole("button", { name: "Delete" }).click();
    const deleted = page.waitForResponse((r) => r.request().method() === "DELETE");
    await dialog.getByRole("button", { name: "Delete permanently" }).click();
    expect((await deleted).status()).toBe(200);
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0].body ?? "{}")).toEqual({
      confirmEmail: member.email,
      confirmAccountType: "PATIENT",
    });
    // The erased account is renamed, so its row is found by the account id in the new address.
    await expect(await findAccountRow(page, new RegExp(`erased-${member.id}`))).toContainText(
      "DELETED"
    );
    expect(await signInStatus()).toBe(401);
    await expectNoPageErrors(seen);
  });
});

// PRB-112 (corrected by TASK-266): the Account Management page lists every account, 20 to a page, by surname. The
// test makes sure the stack holds more than 20 accounts, then makes one that sorts last, finds it on a later page
// and deactivates it there; the page keeps showing that page.
test("an account beyond the first 20 is found on a later page and deactivated there (PRB-112)", async ({
  page,
  browserName,
}) => {
  const seen = await watch(page);
  const root = await Api.signedIn(BASE_URL, creds().sysadmin, creds().password);
  let target: Person;
  try {
    const held = await root.json<{ total: number }>("GET", "/accounts?page_size=1");
    for (let n = held.total; n < 21; n += 1)
      await createAccount(root, "PATIENT", kept.tag, `${browserName}-filler${n}`);
    // "Zzzz…" sorts after every other surname the specs make
    target = await createActiveAccount(
      BASE_URL,
      root,
      "PATIENT",
      kept.tag,
      `${browserName}-page2`,
      `Zzzz${Date.now().toString(36)}`
    );
  } finally {
    await root.dispose();
  }

  await signInThroughPage(page, kept.sysadmin);
  await expect(page.getByRole("heading", { name: "Account Management" })).toBeVisible();
  await expect(page.getByText(/^1–20 of \d+$/)).toBeVisible();
  const onFirstPage = page.getByRole("row", { name: new RegExp(target.email) });
  await expect(onFirstPage).toBeHidden();

  const row = await findAccountRow(page, new RegExp(target.email));
  await expect(page.getByText(/^1–20 of \d+$/)).toBeHidden();
  await expect(row.getByRole("cell", { name: "ACTIVE", exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Deactivate" }).click();
  await expect(row.getByRole("cell", { name: "DEACTIVATED", exact: true })).toBeVisible();
  await expect(page.getByText(/^1–20 of \d+$/)).toBeHidden();
  await expectNoPageErrors(seen);
});

test("a member can be added by e-mail address, as the field says (PRB-114)", async ({
  page,
  browserName,
}) => {
  await signInThroughPage(page, kept.sysadmin);
  await goTo(page, "Groups");
  const name = `UI group by e-mail ${browserName} ${Date.now().toString(36)}`;
  await page.getByLabel("Group Name").fill(name);
  await page.getByRole("button", { name: "Create Group" }).click();
  const group = page
    .locator("div")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .last();
  await group.getByLabel("Account ID or email").fill(kept.doctor.email);
  await group.getByRole("button", { name: "Add member" }).click();
  await expect(group.getByText(`${kept.doctor.firstName} ${kept.doctor.surname}`)).toBeVisible({
    timeout: 5000,
  });
});

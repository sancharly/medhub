import { expect, test } from "@playwright/test";
import { BASE_URL, creds, expectNoPageErrors, signInThroughPage, signOut, watch } from "./helpers";
import { Api, createAccount, mailTo, newPassword, world, type World } from "./seed";

// TASK-111, SR-019 AC 1 (authentication), SR-027 AC 3 and AC 4: an administrator creates an account on the
// Account Management page, its owner activates it from the mailed link and signs in, changes the password,
// and signs out. Every step is done on the page, by its labels and messages, as a person would.

let kept: World;
test.beforeAll(async () => {
  kept = await world(BASE_URL);
});

test("create an account, activate it from the mailed link, sign in, change the password, sign out", async ({
  page,
  browser,
  browserName,
}) => {
  const seen = await watch(page);
  await signInThroughPage(page, kept.sysadmin);
  await expect(page).toHaveURL(/\/admin\/accounts$/);
  await expect(page.getByRole("heading", { name: "Account Management" })).toBeVisible();

  const email = `${kept.tag}-${browserName}-new@e2e.example.com`;
  await page.getByLabel("First name").fill("Nora");
  await page.getByLabel("Surname").fill("Newcomer");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("combobox", { name: "User Type" }).click();
  await page.getByRole("option", { name: "Doctor" }).click();
  await page.getByRole("button", { name: "Create Account" }).click();
  const row = page.getByRole("row", { name: new RegExp(email) });
  await expect(row).toContainText("DOCTOR");

  // The mail holds the activation link. When the worker read the account before it was committed it sends
  // none (PRB-113): the administrator then uses "Resend activation", as the guide says.
  const linkPattern = /(https?:\/\/\S+\/activation\/[A-Za-z0-9_-]+)/;
  let link: string;
  try {
    link = (await mailTo(email, linkPattern, 10_000))[1];
  } catch {
    await row.getByRole("button", { name: "Resend activation" }).click();
    await expect(page.getByText("Activation email resent.")).toBeVisible();
    link = (await mailTo(email, linkPattern))[1];
  }
  await signOut(page);

  // The owner opens the link. A weak password is refused with a message that names the rule, a mismatch is
  // caught before sending, and the right one leads to the sign-in page.
  const owner = await browser.newContext({ ignoreHTTPSErrors: true });
  const ownerPage = await owner.newPage();
  const ownerSeen = await watch(ownerPage);
  await ownerPage.goto(new URL(new URL(link).pathname, BASE_URL).toString());
  await expect(ownerPage.getByRole("heading", { name: "Activate account" })).toBeVisible();
  await ownerPage.getByLabel(/^Password/).fill("short");
  await ownerPage.getByLabel("Confirm password").fill("short");
  await ownerPage.getByRole("button", { name: "Set password" }).click();
  await expect(ownerPage.getByTestId("field-error")).toBeVisible();
  const password = newPassword();
  await ownerPage.getByLabel(/^Password/).fill(password);
  await ownerPage.getByLabel("Confirm password").fill(`${password}x`);
  await ownerPage.getByRole("button", { name: "Set password" }).click();
  await expect(ownerPage.getByText("Passwords do not match.")).toBeVisible();
  await ownerPage.getByLabel("Confirm password").fill(password);
  await ownerPage.getByRole("button", { name: "Set password" }).click();
  await expect(ownerPage).toHaveURL(/\/login\?activated=1/);

  // A link is good once: the page says it is no longer valid.
  await ownerPage.goto(new URL(new URL(link).pathname, BASE_URL).toString());
  await expect(ownerPage.getByText("This activation link is no longer valid.")).toBeVisible();

  // The new doctor signs in, lands on the patient list, changes the password and signs in with the new one.
  await signInThroughPage(ownerPage, { email, password });
  await expect(ownerPage).toHaveURL(/\/patients$/);
  await expect(ownerPage.getByRole("heading", { name: "Patients" })).toBeVisible();
  await ownerPage.goto("/password");
  const changed = newPassword();
  await ownerPage.getByLabel("Current password").fill(password);
  await ownerPage.getByLabel(/^New password/).fill(changed);
  await ownerPage.getByLabel("Confirm new password").fill(changed);
  await ownerPage.getByRole("button", { name: "Change password" }).click();
  await expect(ownerPage).toHaveURL(/\/profile$/);
  await signOut(ownerPage);
  await signInThroughPage(ownerPage, { email, password: changed });
  await expect(ownerPage).toHaveURL(/\/patients$/);
  await signOut(ownerPage);
  await expectNoPageErrors(seen);
  await expectNoPageErrors(ownerSeen);
  await owner.close();
});

test("a wrong password and an unknown address get the same message, and a page needs a session", async ({
  page,
}) => {
  const seen = await watch(page);
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/login/);

  for (const who of [
    { email: kept.patient.email, password: newPassword() },
    { email: `nobody-${kept.tag}@e2e.example.com`, password: newPassword() },
  ]) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(who.email);
    await page.getByLabel(/^Password/).fill(who.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Invalid email or password.")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  }

  // After the refusals the right password still works (one failed attempt does not lock the account).
  await signInThroughPage(page, kept.patient);
  await expect(page).toHaveURL(/\/appointments$/);
  await signOut(page);
  await page.goto("/appointments");
  await expect(page).toHaveURL(/\/login/);
  await expectNoPageErrors(seen);
});

// PRB-113: the activation mail is queued before the request commits, so a worker that is quicker finds no account
// and sends nothing. Accounts made one after the other mostly get their mail (the seed and the first test above
// fall back to "Resend activation" for the one in four that does not); accounts made at the same time seldom do.
// This test states the correct behaviour (every mail arrives, without a resend) and is expected to fail until
// PRB-113 is corrected, then the `test.fail` goes. It makes up to BURSTS bursts of BURST_SIZE accounts at the same
// time and fails at the first mail that does not come within 8 s. Measured on this stack (PRB-113): a burst of
// three loses no mail about once in six, so six bursts all lossless is about 1 in 40,000, and a run that loses a
// mail in the first burst (five times in six) makes three accounts. The accounts stay not activated. The test
// carries the tag @prb113 and runs in its own project, listed last (playwright.config.ts), so after the browsers, because
// it can make up to eighteen accounts and the account list shows 20 at most (PRB-112).
const BURSTS = 6;
const BURST_SIZE = 3;
test(
  "every activation mail arrives without a resend when accounts are made together (PRB-113)",
  { tag: "@prb113" },
  async () => {
    test.fail(
      true,
      "PRB-113: the activation mail is lost when the worker reads the account before the commit"
    );
    const first = creds();
    const root = await Api.signedIn(BASE_URL, first.sysadmin, first.password);
    try {
      for (let burst = 1; burst <= BURSTS; burst += 1) {
        const people = await Promise.all(
          Array.from({ length: BURST_SIZE }, (_, n) =>
            createAccount(root, "PATIENT", kept.tag, `burst${burst}-${n + 1}`)
          )
        );
        await Promise.all(
          people.map((person) =>
            mailTo(person.email, /\/activation\//, 8000).catch(() => {
              throw new Error(`burst ${burst} of ${BURSTS}: no activation mail to ${person.email}`);
            })
          )
        );
      }
    } finally {
      await root.dispose();
    }
  }
);

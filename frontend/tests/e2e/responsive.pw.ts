import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { BASE_URL, expectNoPageErrors, signInThroughPage, watch } from "./helpers";
import { world, type Person, type World } from "./seed";

// TASK-111, SR-020 AC 1 to AC 3 and SR-019 AC 2: the key pages of each role at a phone, a tablet and a desktop
// width. On every page: no horizontal scrolling; every control that is shown lies inside the viewport and is not
// covered by another element; and its target is large enough. SR-020 AC 3 gives no size, so the rule used is the
// WCAG 2.2 minimum target size (SC 2.5.8): 24 by 24 CSS pixels, or smaller when a 24-pixel circle centred on the
// control touches no other control. The layout hides what overflows, so a page that "does not scroll" is not
// enough: a control pushed out of the viewport is reported by its position.

const WIDTHS = [
  { name: "phone", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 900 },
] as const;
const MIN_TARGET = 24;
/** The patient's menu, in order, and the page each entry opens. */
const PATIENT_MENU = {
  Profile: /\/profile$/,
  Appointments: /\/appointments$/,
  "My records": /\/my-records$/,
  Consent: /\/consent$/,
} as const;

/** The account list the "account list fits" case judges, whatever the stack holds (Firefox lays its table
 *  out by every row on the page): a typical
 *  mix, one not yet activated account with a 30-letter surname that cannot be broken, one deactivated and three
 *  erased accounts (their address cannot be broken either). */
const ACCOUNT_LIST = (() => {
  const row = (
    n: number,
    email: string,
    userType: string,
    state: string,
    firstName: string | null,
    surname: string | null
  ) => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    email,
    userType,
    state,
    firstName,
    surname,
    dateOfBirth: null,
    createdAt: "2026-12-14T09:00:00Z",
  });
  const erased = (n: number) =>
    row(
      n,
      `erased-00000000-0000-4000-8000-${String(n).padStart(12, "0")}@deleted.invalid`,
      "PATIENT",
      "DELETED",
      null,
      null
    );
  return [
    row(1, "first-admin@clinic.example.com", "SYSADMIN", "ACTIVE", "First", "Administrator"),
    row(2, "maria.garcia@clinic.example.com", "DOCTOR", "ACTIVE", "Maria", "Garcia"),
    row(3, "john.smith@clinic.example.com", "DOCTOR", "ACTIVE", "John", "Smith"),
    row(4, "ana.lopez@mail.example.com", "PATIENT", "ACTIVE", "Ana", "Lopez"),
    row(5, "peter.jones@mail.example.com", "PATIENT", "ACTIVE", "Peter", "Jones"),
    row(6, "office@clinic.example.com", "ADMIN", "ACTIVE", "Front", "Office"),
    row(
      7,
      "lena.w@mail.example.com",
      "PATIENT",
      "INACTIVE",
      "Lena",
      "Wolfeschlegelsteinhausenberger"
    ),
    row(8, "new.patient@mail.example.com", "PATIENT", "INACTIVE", "New", "Patient"),
    row(9, "old.doctor@clinic.example.com", "DOCTOR", "DEACTIVATED", "Old", "Doctor"),
    erased(10),
    erased(11),
    erased(12),
  ];
})();

let kept: World;
test.beforeAll(async () => {
  kept = await world(BASE_URL);
});

interface Finding {
  page: string;
  problem: string;
  control: string;
}

/** Looks at the page as it is now (or at `scope` only) and returns what breaks SR-020. */
async function inspect(page: Page, where: string, scope = "body"): Promise<Finding[]> {
  return page.evaluate(
    ({ where, min, scope }) => {
      const found: { page: string; problem: string; control: string }[] = [];
      const width = window.innerWidth;
      const root = document.documentElement;
      if (root.scrollWidth > width || document.body.scrollWidth > width)
        found.push({
          page: where,
          problem: `horizontal scrolling: page ${Math.max(root.scrollWidth, document.body.scrollWidth)} > ${width}`,
          control: "document",
        });
      const selector =
        'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="switch"], [role="checkbox"], [role="combobox"], [role="tab"], [role="menuitem"]';
      const targets: { element: HTMLElement; rect: DOMRect; control: string }[] = [];
      for (const container of document.querySelectorAll(scope))
        for (const element of container.querySelectorAll<HTMLElement>(selector)) {
          const style = getComputedStyle(element);
          const box = element.getBoundingClientRect();
          if (
            style.visibility === "hidden" ||
            style.display === "none" ||
            box.width === 0 ||
            box.height === 0 ||
            element.closest('[aria-hidden="true"]')
          )
            continue;
          // A switch is drawn by the span around its input: judge what the person sees.
          const shown =
            element.tagName === "INPUT" && (element as HTMLInputElement).type === "checkbox"
              ? (element.closest("span") ?? element)
              : element;
          const rect = shown.getBoundingClientRect();
          const name =
            element.getAttribute("aria-label") ||
            element.innerText?.trim().slice(0, 40) ||
            (element as HTMLInputElement).placeholder ||
            element.tagName.toLowerCase();
          targets.push({
            element: shown,
            rect,
            control: `${element.tagName.toLowerCase()} "${name}" at ${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(rect.height)}`,
          });
        }
      const touchesCircle = (cx: number, cy: number, r: number, box: DOMRect) => {
        const dx = Math.max(box.left - cx, 0, cx - box.right);
        const dy = Math.max(box.top - cy, 0, cy - box.bottom);
        return dx * dx + dy * dy < r * r;
      };
      const small = targets.filter((t) => Math.min(t.rect.width, t.rect.height) < min);
      for (const t of targets) {
        const { rect, control, element } = t;
        if (rect.left < -0.5 || rect.right > width + 0.5)
          found.push({ page: where, problem: "outside the viewport", control });
        const x = Math.min(Math.max(rect.left + rect.width / 2, 0), width - 1);
        const y = Math.min(Math.max(rect.top + rect.height / 2, 0), window.innerHeight - 1);
        if (rect.top >= 0 && rect.bottom <= window.innerHeight) {
          const top = document.elementFromPoint(x, y);
          if (
            top &&
            !element.contains(top) &&
            !top.contains(element) &&
            !element.closest("label")?.contains(top)
          )
            found.push({ page: where, problem: "covered by another element", control });
        }
      }
      for (const t of small) {
        const cx = t.rect.left + t.rect.width / 2;
        const cy = t.rect.top + t.rect.height / 2;
        const near = targets.some(
          (o) =>
            o !== t &&
            !o.element.contains(t.element) &&
            !t.element.contains(o.element) &&
            (touchesCircle(cx, cy, min / 2, o.rect) ||
              (small.includes(o) &&
                Math.hypot(
                  cx - (o.rect.left + o.rect.width / 2),
                  cy - (o.rect.top + o.rect.height / 2)
                ) < min))
        );
        if (near)
          found.push({
            page: where,
            problem: `smaller than ${min}px and close to another control`,
            control: t.control,
          });
      }
      return found;
    },
    { where, min: MIN_TARGET, scope }
  );
}

/** The findings without their positions and repeats, which is what a reader needs. */
const summary = (findings: Finding[]) => [
  ...new Set(
    findings.map((f) => `${f.page}: ${f.problem}: ${f.control.replace(/ at -?\d+,-?\d+.*/, "")}`)
  ),
];

/** Visits each path, waits for it to settle and collects the findings. */
async function visit(
  page: Page,
  paths: { path: string; ready: string; cell?: RegExp }[],
  label: string
) {
  const findings: Finding[] = [];
  for (const { path, ready, cell } of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: ready }).first()).toBeVisible();
    // A list is judged once its rows are on the page, and with the fonts in place: the width of a table in
    // Firefox changes with both.
    if (cell) await expect(page.getByRole("cell", { name: cell }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    findings.push(...(await inspect(page, `${label} ${path}`)));
  }
  return findings;
}

for (const size of WIDTHS) {
  test.describe(`${size.name} (${size.width} px)`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test("the sign-in page fits", async ({ page }) => {
      const seen = await watch(page);
      await page.goto("/login");
      await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
      expect(await inspect(page, "/login")).toEqual([]);
      await expectNoPageErrors(seen);
    });

    const people: { who: () => Person; label: string; pages: { path: string; ready: string }[] }[] =
      [
        {
          who: () => kept.patient,
          label: "patient",
          pages: [
            { path: "/profile", ready: "My Profile" },
            { path: "/appointments", ready: "Appointments" },
            { path: "/consent", ready: "My Consents" },
          ],
        },
        {
          who: () => kept.doctor,
          label: "doctor",
          pages: [
            { path: "/patients", ready: "Patients" },
            { path: "/appointments", ready: "Appointments" },
          ],
        },
        {
          who: () => kept.sysadmin,
          label: "system administrator",
          pages: [{ path: "/admin/groups", ready: "Groups & Modules" }],
        },
      ];

    for (const person of people) {
      test(`the pages of the ${person.label} fit`, async ({ page }) => {
        const seen = await watch(page);
        await signInThroughPage(page, person.who());
        const findings = await visit(page, person.pages, person.label);
        // On the phone and the tablet the navigation is behind the menu button, which must be there.
        if (size.width < 900) {
          await expect(page.getByRole("button", { name: "open navigation" })).toBeVisible();
          findings.push(...(await inspect(page, `${person.label} with the menu closed`)));
        }
        expect(summary(findings)).toEqual([]);
        await expectNoPageErrors(seen);
      });
    }

    // PRB-120 (corrected by TASK-269): the account list fits at every width, with the row buttons inside the viewport.
    // The fixed list below holds an unbreakable 30-letter surname and three erased accounts. The erased address
    // `erased-<uuid>@deleted.invalid` cannot be broken at a hyphen or a space, and it is that address which
    // widened the table in Firefox at 1280 px (the surname alone fits); at 375 and 768 px the Actions column
    // lay outside the viewport on every engine.
    test("the account list fits", async ({ page }) => {
      // The list the page shows is fixed, so every engine and every run judges the same table.
      await page.route(/\/api\/v1\/accounts(\?.*)?$/, (route) =>
        route.request().method() === "GET"
          ? route.fulfill({
              json: { items: ACCOUNT_LIST, total: ACCOUNT_LIST.length, page: 1, pageSize: 20 },
            })
          : route.fallback()
      );
      const seen = await watch(page);
      await signInThroughPage(page, kept.sysadmin);
      const findings = await visit(
        page,
        [
          {
            path: "/admin/accounts",
            ready: "Account Management",
            cell: /erased-.*@deleted\.invalid/,
          },
        ],
        "system administrator"
      );
      expect(summary(findings)).toEqual([]);
      // The buttons are not only inside the viewport, they can be pressed: Delete of the row with the long
      // surname opens its confirmation, and Cancel closes it without a request.
      const deletes: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "DELETE") deletes.push(request.url());
      });
      const long = page.getByRole("row", { name: /Wolfeschlegelsteinhausenberger/ });
      await long.getByRole("button", { name: "Delete" }).click();
      const dialog = page.getByRole("dialog", { name: "Delete Account" });
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      expect(deletes).toEqual([]);
      await expectNoPageErrors(seen);
    });

    // PRB-121 (SR-020 AC 3): every entry of the open menu is shown below the header and can be pressed, the first
    // one included, and it opens its page.
    test("the open menu offers every entry", async ({ page }) => {
      test.skip(size.width >= 900, "the desktop layout shows the navigation without a menu button");
      const seen = await watch(page);
      await signInThroughPage(page, kept.patient);
      const menu = page.getByRole("button", { name: "open navigation" });
      await menu.click();
      await expect(page.getByRole("button", { name: "Profile" })).toBeVisible();
      await page.waitForTimeout(400);
      expect(summary(await inspect(page, "menu open", ".MuiDrawer-paper"))).toEqual([]);
      const entries = (
        await page.locator(".MuiDrawer-paper").getByRole("button").allInnerTexts()
      ).map((name) => name.trim());
      expect(entries).toEqual(Object.keys(PATIENT_MENU));
      for (const label of entries) {
        if (!(await page.locator(".MuiDrawer-paper").isVisible())) await menu.click();
        await page.getByRole("button", { name: label, exact: true }).click({ timeout: 3000 });
        await expect(page).toHaveURL(PATIENT_MENU[label as keyof typeof PATIENT_MENU]);
        await expect(page.locator(".MuiDrawer-paper")).toBeHidden();
      }
      await expectNoPageErrors(seen);
    });

    // SR-020 AC 2: a workflow can be carried out at this width, not only drawn: the doctor opens a patient from
    // the list and adds a clinical entry.
    test("the doctor adds a clinical entry", async ({ page, browserName }) => {
      const seen = await watch(page);
      await signInThroughPage(page, kept.doctor);
      await page
        .getByRole("button", { name: `${kept.patient.firstName} ${kept.patient.surname}` })
        .click();
      await expect(page.getByRole("heading", { name: "Clinical Entries" })).toBeVisible();
      const description = `Entry at ${size.width} px in ${browserName} (${randomBytes(3).toString("hex")})`;
      await page.getByLabel("Description").fill(description);
      await page.getByLabel("Date").fill("2026-12-02");
      await page.getByLabel("Time").fill("10:30");
      await page.getByRole("button", { name: "Add Entry" }).click();
      await expect(page.getByRole("listitem").filter({ hasText: description })).toBeVisible();
      await expectNoPageErrors(seen);
    });

    test("the clinical entries and the viewer of a patient fit", async ({ page }) => {
      const seen = await watch(page);
      await signInThroughPage(page, kept.doctor);
      const findings = await visit(
        page,
        [{ path: `/patients/${kept.patient.id}/clinical-entries`, ready: "Clinical Entries" }],
        "doctor"
      );
      await page.getByRole("link", { name: "Open in viewer" }).first().click();
      await expect(page.getByLabel("Image state")).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(500);
      findings.push(...(await inspect(page, "doctor viewer")));
      expect(summary(findings)).toEqual([]);
      await expectNoPageErrors(seen);
    });
  });
}

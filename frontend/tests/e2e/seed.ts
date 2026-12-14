import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { request, type APIRequestContext } from "@playwright/test";
import { DIR, REFERENCE_DIR, creds } from "./helpers";

// TASK-111: the data of a spec, made through the API of the started stack. The first system administrator
// (T246_DIR/creds.json) comes from the host command of TASK-115 (bootstrap-admin.py); every other account is
// created by it through the API, activated with the link the stack mails to the mail sink (mail-sink.py,
// T111_MAIL_DIR), and given a password generated for the run. Nothing here is a real credential.

export const MAIL_DIR = process.env.T111_MAIL_DIR ?? "";

export type Role = "PATIENT" | "DOCTOR" | "ADMIN" | "SYSADMIN";

export interface Person {
  id: string;
  email: string;
  password: string;
  firstName: string;
  surname: string;
  userType: Role;
}

/** A password that meets the policy (length, case, digit, special character), different on each call. */
export const newPassword = () => `Pw1!${randomBytes(12).toString("hex")}`;

/** An API session of one account: cookies kept, the CSRF header added to every call. */
export class Api {
  private constructor(
    private readonly context: APIRequestContext,
    private readonly prefix = "/api/v1"
  ) {}

  static async open(baseURL: string): Promise<Api> {
    return new Api(await request.newContext({ baseURL, ignoreHTTPSErrors: true }));
  }

  static async signedIn(baseURL: string, email: string, password: string): Promise<Api> {
    const api = await Api.open(baseURL);
    const response = await api.context.post(`${api.prefix}/auth/login`, {
      data: { email, password },
    });
    if (!response.ok()) throw new Error(`sign-in of ${email} answered ${response.status()}`);
    return api;
  }

  private async csrf(): Promise<Record<string, string>> {
    const cookies = (await this.context.storageState()).cookies;
    return { "X-CSRF-Token": cookies.find((c) => c.name === "medhub_csrf")?.value ?? "" };
  }

  async send(method: "GET" | "POST" | "PUT" | "DELETE", path: string, options: object = {}) {
    return this.context.fetch(`${this.prefix}${path}`, {
      method,
      headers: await this.csrf(),
      ...options,
    });
  }

  /** Sends the call and returns its JSON body; any answer other than 2xx is an error naming the call. */
  async json<T = Record<string, unknown>>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    data?: unknown
  ): Promise<T> {
    const response = await this.send(method, path, data === undefined ? {} : { data });
    if (!response.ok()) throw new Error(`${method} ${path} answered ${response.status()}`);
    return response.status() === 204 ? ({} as T) : ((await response.json()) as T);
  }

  async dispose(): Promise<void> {
    await this.context.dispose();
  }
}

/** The text of the newest mail to `email` that holds `pattern`, waiting for it up to `timeoutMs`. */
export async function mailTo(
  email: string,
  pattern: RegExp,
  timeoutMs = 60_000
): Promise<RegExpExecArray> {
  if (!MAIL_DIR) throw new Error("T111_MAIL_DIR names the directory the mail sink writes to");
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    for (const file of readdirSync(MAIL_DIR)
      .filter((name) => name.endsWith(".eml"))
      .sort()
      .reverse()) {
      const text = readableBody(readFileSync(join(MAIL_DIR, file), "utf8"));
      if (!new RegExp(`^To:.*${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "im").test(text))
        continue;
      const found = pattern.exec(text);
      if (found) return found;
    }
    if (Date.now() > deadline) throw new Error(`no mail to ${email} matching ${pattern} arrived`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** The message with its body decoded when it was sent quoted-printable or base64. */
function readableBody(raw: string): string {
  const split = raw.search(/\r?\n\r?\n/);
  const head = raw.slice(0, split);
  const body = raw.slice(split);
  const encoding = /^Content-Transfer-Encoding:\s*(\S+)/im.exec(head)?.[1]?.toLowerCase();
  if (encoding === "base64")
    return head + "\n\n" + Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
  if (encoding === "quoted-printable")
    return (
      head +
      body
        .replace(/=\r?\n/g, "")
        .replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    );
  return raw;
}

/** The activation token mailed to `email` (the last segment of the link in the mail). */
export async function activationToken(email: string, timeoutMs = 60_000): Promise<string> {
  return (await mailTo(email, /\/activation\/([A-Za-z0-9_-]+)/, timeoutMs))[1];
}

/**
 * The activation token of a new account. The API queues the mail before it commits the account, so the worker
 * can read first, find no account and drop the mail (PRB-113). The administrator's remedy is the resend
 * (SR-033 AC 7); it is used here when no mail came in 10 seconds.
 */
async function activationTokenOf(by: Api, accountId: string, email: string): Promise<string> {
  try {
    return await activationToken(email, 10_000);
  } catch {
    await by.json("POST", `/accounts/${accountId}/resend-activation`);
    return activationToken(email);
  }
}

/** Makes an account through the API and leaves it not activated. */
export async function createAccount(
  by: Api,
  userType: Role,
  tag: string,
  label: string
): Promise<Person> {
  const unique = randomBytes(2).toString("hex");
  const person = {
    email: `${tag}-${label}-${unique}@e2e.example.com`,
    password: newPassword(),
    firstName: `${label[0].toUpperCase()}${label.slice(1)}-${unique}`,
    surname: `Tag${tag}`,
    userType,
  };
  const created = await by.json<{ id: string }>("POST", "/accounts", {
    email: person.email,
    userType,
    firstName: person.firstName,
    surname: person.surname,
  });
  return { ...person, id: created.id };
}

/** Creates an account as `by`, activates it from its mail and returns it with its generated password. */
export async function createActiveAccount(
  baseURL: string,
  by: Api,
  userType: Role,
  tag: string,
  label: string
): Promise<Person> {
  const person = await createAccount(by, userType, tag, label);
  const token = await activationTokenOf(by, person.id, person.email);
  const anonymous = await Api.open(baseURL);
  try {
    await anonymous.json("POST", `/activation/${token}`, {
      accountId: person.id,
      password: person.password,
      confirmPassword: person.password,
    });
  } finally {
    await anonymous.dispose();
  }
  return person;
}

export interface Study {
  entryId: string;
  attachmentId: string;
  description: string;
}

export interface World {
  tag: string;
  /** The first system administrator the world was made by: a world of another stack is not reused. */
  madeBy: string;
  sysadmin: Person;
  admin: Person;
  doctor: Person;
  patient: Person;
  /** One entry of the patient, written by the doctor, with the reference CT attached. */
  study: Study;
}

export const REFERENCE_OBJECT = join(REFERENCE_DIR, "fixtures", "ct-evle.dcm");

/** The patient grants the doctor access, the doctor writes one clinical entry and attaches the CT of the
 *  reference set to it. */
async function seedStudy(baseURL: string, doctor: Person, patient: Person): Promise<Study> {
  const description = "Chest CT, follow-up";
  const asPatient = await Api.signedIn(baseURL, patient.email, patient.password);
  const asDoctor = await Api.signedIn(baseURL, doctor.email, doctor.password);
  try {
    await asPatient.json("POST", "/consents", { doctorId: doctor.id });
    const entry = await asDoctor.json<{ id: string }>(
      "POST",
      `/patients/${patient.id}/clinical-entries`,
      { occurredAt: "2026-11-29T10:00:00Z", description }
    );
    const upload = await asDoctor.send("POST", `/clinical-entries/${entry.id}/attachments`, {
      multipart: {
        file: {
          name: "ct-evle.dcm",
          mimeType: "application/dicom",
          buffer: readFileSync(REFERENCE_OBJECT),
        },
      },
    });
    if (!upload.ok()) throw new Error(`upload answered ${upload.status()}`);
    return {
      entryId: entry.id,
      attachmentId: ((await upload.json()) as { id: string }).id,
      description,
    };
  } finally {
    await asPatient.dispose();
    await asDoctor.dispose();
  }
}

/**
 * The world of the run: a system administrator, an administrator, a doctor and a patient, all active, a group
 * that gives the doctor and the patient the DICOM viewer, and one study. It is made once per stack and kept in
 * T246_DIR/world.json (outside the repository), so the specs share it and the stack holds few accounts: the
 * Account Management page lists the first 20 accounts only (PRB-112). A spec that changes the state of an
 * account makes its own (`createActiveAccount`).
 */
export async function world(baseURL: string): Promise<World> {
  const file = join(DIR, "world.json");
  const first = creds();
  try {
    const kept = JSON.parse(readFileSync(file, "utf8")) as World;
    if (kept.madeBy === first.sysadmin) return kept;
  } catch {
    // none yet
  }
  const tag = `${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
  const root = await Api.signedIn(baseURL, first.sysadmin, first.password);
  try {
    const sysadmin = await createActiveAccount(baseURL, root, "SYSADMIN", tag, "sysadmin");
    const admin = await createActiveAccount(baseURL, root, "ADMIN", tag, "admin");
    const doctor = await createActiveAccount(baseURL, root, "DOCTOR", tag, "doctor");
    const patient = await createActiveAccount(baseURL, root, "PATIENT", tag, "patient");
    const group = await root.json<{ id: string }>("POST", "/groups", { name: `E2E ${tag}` });
    for (const person of [doctor, patient])
      await root.json("POST", `/groups/${group.id}/members`, { accountId: person.id });
    await root.json("PUT", `/groups/${group.id}/modules/dicom-viewer`, { enabled: true });
    const study = await seedStudy(baseURL, doctor, patient);
    const made: World = {
      tag,
      madeBy: first.sysadmin,
      sysadmin,
      admin,
      doctor,
      patient,
      study,
    };
    writeFileSync(file, JSON.stringify(made), { mode: 0o600 });
    return made;
  } finally {
    await root.dispose();
  }
}

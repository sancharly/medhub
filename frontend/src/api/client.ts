import { withCsrf } from "./csrf";
import type {
  LoginRequest,
  LoginResponse,
  MeResponse,
  ChangePasswordRequest,
  ExtendSessionResponse,
  PatientSummary,
  ClinicalEntry,
  CreateClinicalEntryRequest,
  Attachment,
  Appointment,
  CreateAppointmentRequest,
  ConsentGrant,
  AccountSummary,
  CreateAccountRequest,
  DeleteConfirmationRequest,
  Group,
  InstalledModule,
  ActivationTokenStatus,
  AddMemberRequest,
} from "./generated/types";
import type { ProblemError } from "./problem";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export class AuthError extends Error {
  constructor(public readonly problem: ProblemError) {
    super(problem.title);
    this.name = "AuthError";
  }
}

export class ApiError extends Error {
  /** `status` is the HTTP status of the response, which a problem body may leave out or get wrong. */
  constructor(
    public readonly problem: ProblemError,
    public readonly status?: number
  ) {
    super(problem.title);
    this.name = "ApiError";
  }
}

export class ApiClient {
  private readonly baseUrl = "/api/v1";

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    responseType: "json" | "arrayBuffer" = "json"
  ): Promise<T> {
    const isForm = body instanceof FormData;
    const headers: HeadersInit = {};
    // A FormData body gets its multipart Content-Type (with boundary) from the browser.
    if (body !== undefined && !isForm) {
      (headers as Record<string, string>)["Content-Type"] = "application/json";
    }

    const finalHeaders = MUTATING_METHODS.has(method)
      ? withCsrf(headers)
      : new Headers(headers);

    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      credentials: "include",
      headers: finalHeaders,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });

    if (!response.ok) {
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/problem+json")) {
        const problem: ProblemError = await response.json();
        if (
          response.status === 401 &&
          problem.type.endsWith("/errors/unauthenticated")
        ) {
          throw new AuthError(problem);
        }
        throw new ApiError(problem, response.status);
      }
      throw new ApiError({
        type: "/errors/unknown",
        title: response.statusText || "Unknown error",
        status: response.status,

      });
    }

    if (responseType === "arrayBuffer") return (await response.arrayBuffer()) as unknown as T;

    if (response.status === 204 || response.headers.get("content-length") === "0") {
      return undefined as unknown as T;
    }

    const text = await response.text();
    if (!text) return undefined as unknown as T;
    return JSON.parse(text) as T;
  }

  login(data: LoginRequest): Promise<LoginResponse> {
    return this.request<LoginResponse>("POST", "/auth/login", data);
  }

  me(): Promise<MeResponse> {
    return this.request<MeResponse>("GET", "/me");
  }

  changePassword(data: ChangePasswordRequest): Promise<void> {
    return this.request<void>("POST", "/auth/password", data);
  }

  extendSession(): Promise<ExtendSessionResponse> {
    return this.request<ExtendSessionResponse>("POST", "/auth/session/extend");
  }

  logout(): Promise<void> {
    return this.request<void>("POST", "/auth/logout");
  }

  getActivation(token: string): Promise<ActivationTokenStatus> {
    return this.request<ActivationTokenStatus>("GET", `/activation/${token}`);
  }

  activate(token: string, accountId: string, password: string, confirmPassword: string): Promise<void> {
    return this.request<void>("POST", `/activation/${token}`, { accountId, password, confirmPassword });
  }

  // Patients
  listPatients(): Promise<PatientSummary[]> {
    return this.request<PatientSummary[]>("GET", "/clinical-entries/patients");
  }

  // Clinical entries
  listClinicalEntries(patientId: string): Promise<ClinicalEntry[]> {
    return this.request<ClinicalEntry[]>("GET", `/patients/${patientId}/clinical-entries`);
  }

  createClinicalEntry(patientId: string, data: CreateClinicalEntryRequest): Promise<ClinicalEntry> {
    return this.request<ClinicalEntry>("POST", `/patients/${patientId}/clinical-entries`, data);
  }

  uploadAttachment(entryId: string, file: File): Promise<Attachment> {
    const formData = new FormData();
    formData.append("file", file);
    return this.request<Attachment>("POST", `/clinical-entries/${entryId}/attachments`, formData);
  }

  listAttachments(entryId: string): Promise<Attachment[]> {
    return this.request<Attachment[]>("GET", `/clinical-entries/${entryId}/attachments`);
  }

  /** The attachments of all of a patient's clinical entries, in one request (PRB-125). */
  listPatientAttachments(patientId: string): Promise<Attachment[]> {
    return this.request<Attachment[]>("GET", `/patients/${patientId}/attachments`);
  }

  getAttachmentUrl(attachmentId: string): string {
    return `${this.baseUrl}/attachments/${attachmentId}`;
  }

  /**
   * The stored DICOM object of an attachment, byte for byte, from the DICOM module endpoint (SR-017
   * AC 8, AC 11). Module routers are not part of `openapi.json`, so this method has no generated type.
   */
  getDicomStudy(attachmentId: string): Promise<ArrayBuffer> {
    return this.request<ArrayBuffer>(
      "GET",
      `/modules/dicom-viewer/studies/${encodeURIComponent(attachmentId)}`,
      undefined,
      "arrayBuffer"
    );
  }

  listMyModules(): Promise<string[]> {
    return this.request<{ modules: string[] }>("GET", "/me/modules").then((r) => r.modules);
  }

  // Appointments
  listAppointments(): Promise<Appointment[]> {
    return this.request<Appointment[]>("GET", "/appointments");
  }

  createAppointment(data: CreateAppointmentRequest): Promise<Appointment> {
    return this.request<Appointment>("POST", "/appointments", data);
  }

  confirmAppointment(id: string): Promise<void> {
    return this.request<void>("POST", `/appointments/${id}/confirm`);
  }

  declineAppointment(id: string): Promise<void> {
    return this.request<void>("POST", `/appointments/${id}/decline`);
  }

  // Consents
  listMyConsents(): Promise<ConsentGrant[]> {
    return this.request<ConsentGrant[]>("GET", "/me/consents");
  }

  grantConsent(data: { doctorId: string }): Promise<ConsentGrant> {
    return this.request<ConsentGrant>("POST", "/consents", data);
  }

  revokeConsent(grantId: string): Promise<void> {
    return this.request<void>("DELETE", `/consents/${grantId}`);
  }

  // Accounts
  // One page of the accounts, by name; `page` counts from 1 (SR-034, PRB-112)
  listAccounts(
    page: number,
    pageSize: number
  ): Promise<{ items: AccountSummary[]; total: number }> {
    return this.request<{ items: AccountSummary[]; total: number }>(
      "GET",
      `/accounts?page=${page}&page_size=${pageSize}`
    );
  }

  createAccount(data: CreateAccountRequest): Promise<AccountSummary> {
    return this.request<AccountSummary>("POST", "/accounts", data);
  }

  deactivateAccount(id: string): Promise<void> {
    return this.request<void>("POST", `/accounts/${id}/deactivate`);
  }

  reactivateAccount(id: string): Promise<void> {
    return this.request<void>("POST", `/accounts/${id}/reactivate`);
  }

  deleteAccount(id: string, confirmation: DeleteConfirmationRequest): Promise<void> {
    return this.request<void>("DELETE", `/accounts/${id}`, confirmation);
  }

  resendActivation(id: string): Promise<void> {
    return this.request<void>("POST", `/accounts/${id}/resend-activation`);
  }

  // Groups
  listGroups(): Promise<Group[]> {
    return this.request<Group[]>("GET", "/groups");
  }

  createGroup(data: { name: string }): Promise<Group> {
    return this.request<Group>("POST", "/groups", data);
  }

  addGroupMember(groupId: string, member: AddMemberRequest): Promise<void> {
    return this.request<void>("POST", `/groups/${groupId}/members`, member);
  }

  removeGroupMember(groupId: string, accountId: string): Promise<void> {
    return this.request<void>("DELETE", `/groups/${groupId}/members/${accountId}`);
  }

  async listInstalledModules(): Promise<InstalledModule[]> {
    const response = await this.request<{ items: InstalledModule[] }>("GET", "/modules");
    return response.items;
  }

  setGroupModuleEnabled(groupId: string, moduleKey: string, enabled: boolean): Promise<void> {
    return this.request<void>("PUT", `/groups/${groupId}/modules/${moduleKey}`, { enabled });
  }
}

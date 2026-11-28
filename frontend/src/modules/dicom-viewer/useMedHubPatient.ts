import { useQuery } from "@tanstack/react-query";
import { ApiError, apiClient } from "../../api";
import { useMe } from "../../auth/useMe";

export interface MedHubPatient {
  /**
   * `pending`: the entry's attachment list has not answered; `failed`: it failed temporarily (a server
   * error, the network); `missing`: it answered without the opened attachment, or with 403 or 404 (the
   * entry is not there for this user, so the attachment is not in it); `verified`: the attachment is in it.
   */
  verification: "pending" | "failed" | "missing" | "verified";
  /** The server-derived patient of the attachment; only when `verified`, never from the route. */
  patientId: string | null;
  /** The patient's name, or `null` when it cannot be resolved ("unknown"). */
  name: string | null;
  /** The name is still being resolved. */
  nameLoading: boolean;
}

function fullName(firstName: string | null, surname: string | null): string | null {
  return [firstName, surname].filter(Boolean).join(" ") || null;
}

/**
 * The MedHub patient whose clinical entry holds the opened attachment (SR-017 AC 12, RISK-002). The
 * `patientId` is the one the server returns for that attachment in its entry's list, and the name is
 * the signed-in patient's own (`me`) or, for a doctor, the one of the consented patients list. Nothing
 * is taken from the URL but the two ids, and a name that cannot be resolved stays `null`: no guess.
 * Like the study, nothing stays in the query cache once the viewer is left.
 */
export function useMedHubPatient(entryId: string, attachmentId: string): MedHubPatient {
  const attachments = useQuery({
    queryKey: ["dicomViewerAttachments", entryId],
    queryFn: () => apiClient.listAttachments(entryId),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });
  const me = useMe();

  const patientId = attachments.data?.find((one) => one.id === attachmentId)?.patientId ?? null;
  const isDoctor = me.data?.userType === "DOCTOR";
  const patients = useQuery({
    queryKey: ["dicomViewerPatients"],
    queryFn: () => apiClient.listPatients(),
    enabled: patientId !== null && isDoctor,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });

  let verification: MedHubPatient["verification"] = "pending";
  if (attachments.isError) {
    const status = attachments.error instanceof ApiError ? attachments.error.problem.status : 0;
    verification = status === 403 || status === 404 ? "missing" : "failed";
  } else if (attachments.data) verification = patientId ? "verified" : "missing";

  let name: string | null = null;
  if (patientId && me.data?.userType === "PATIENT" && me.data.id === patientId) {
    name = fullName(me.data.firstName, me.data.surname);
  } else if (patientId && isDoctor) {
    const patient = patients.data?.find((one) => one.id === patientId);
    name = patient ? fullName(patient.firstName, patient.surname) : null;
  }
  const nameLoading = patientId !== null && (me.isPending || (isDoctor && patients.isPending));
  return { verification, patientId, name, nameLoading };
}

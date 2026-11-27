import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../../api";

/**
 * The whole DICOM object of one attachment, from the module endpoint only (SR-017 AC 11). `gcTime: 0`
 * drops the bytes from the query cache as soon as the viewer unmounts (RISK-001).
 */
export function useStudy(attachmentId: string) {
  return useQuery({
    queryKey: ["dicomStudy", attachmentId],
    queryFn: () => apiClient.getDicomStudy(attachmentId),
    gcTime: 0,
    staleTime: Infinity,
  });
}

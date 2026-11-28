import { useEffect, useMemo, useState } from "react";
import { Link as RouterLink, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import CircularProgress from "@mui/material/CircularProgress";
import { ApiError, AuthError } from "../../api";
import { queryKeys } from "../../api/queryKeys";
import {
  DecodeError,
  IdentityUnreadableError,
  NoWebGlError,
  StudyNotInEntryError,
  UnsupportedTransferSyntaxError,
} from "./errors";
import { everyFrameIsComplete } from "./everyFrameComplete";
import { readTransferSyntax } from "./readTransferSyntax";
import { isAllowedTransferSyntax } from "./transferSyntaxes";
import { useMedHubPatient } from "./useMedHubPatient";
import { useStudy } from "./useStudy";
import { Viewport } from "./Viewport";

function problemStatus(error: unknown): number | undefined {
  if (error instanceof ApiError || error instanceof AuthError) return error.problem.status;
  return undefined;
}

/** The text shown instead of an image; the same surfaces as ADR-0025 decision 4 and SR-017 AC 5. */
function messageFor(error: unknown): string {
  if (error instanceof UnsupportedTransferSyntaxError) {
    return `This study's encoding (${error.uid ?? "not declared"}) cannot be shown here`;
  }
  if (error instanceof NoWebGlError) return "This browser cannot display images";
  if (error instanceof DecodeError) return "The image could not be decoded";
  if (error instanceof IdentityUnreadableError)
    return "The identity of this study could not be read";
  if (error instanceof StudyNotInEntryError) return "This study was not found in this entry";
  switch (problemStatus(error)) {
    case 401:
      return "Your session has ended. Sign in again.";
    case 403:
      return "You do not have access to this study";
    case 404:
      return "This study was not found";
    case 400:
      return (error as ApiError).problem.detail ?? (error as ApiError).problem.title;
  }
  return "The study could not be loaded";
}

/**
 * "Back to the entry". With the attachment verified in its entry's list the target is that
 * patient's entries page, with the patient the server named (never one from the URL or the router
 * state). Otherwise the entry page needs a patient id the module route does not carry: in-app
 * history goes back to the page the user came from, and opened from a bookmark or a new tab, where
 * going back would leave the application, the profile is offered instead (QA-R1-8 of TASK-102).
 */
function BackToEntry({ patientId }: { patientId: string | null }) {
  const navigate = useNavigate();
  const cameFromInApp = useLocation().key !== "default";
  if (patientId) {
    return (
      <Link
        component={RouterLink}
        to={`/patients/${encodeURIComponent(patientId)}/clinical-entries`}
      >
        Back to the entry
      </Link>
    );
  }
  if (cameFromInApp) return <Button onClick={() => navigate(-1)}>Back to the entry</Button>;
  return (
    <Link component={RouterLink} to="/profile">
      Back to your profile
    </Link>
  );
}

function Refusal({ error, patientId }: { error: unknown; patientId: string | null }) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-start" }}>
      <Alert severity="error">{messageFor(error)}</Alert>
      <BackToEntry patientId={patientId} />
    </Box>
  );
}

function Study({ entryId, attachmentId }: { entryId: string; attachmentId: string }) {
  const queryClient = useQueryClient();
  const study = useStudy(attachmentId);
  const medhub = useMedHubPatient(entryId, attachmentId);
  const [renderError, setRenderError] = useState<unknown>(null);

  // A 401 goes through the existing sign-in path: `RequireAuth` redirects once `me` fails with 401.
  const unauthenticated = problemStatus(study.error) === 401;
  useEffect(() => {
    if (unauthenticated) void queryClient.invalidateQueries({ queryKey: queryKeys.me });
  }, [unauthenticated, queryClient]);

  // The allow-list is checked before the object reaches the loader (RISK-003).
  const refusal = useMemo(() => {
    if (!study.data) return null;
    const uid = readTransferSyntax(study.data);
    if (uid === null || !isAllowedTransferSyntax(uid))
      return new UnsupportedTransferSyntaxError(uid);
    // A truncated codestream would decode to a partly black image without an error.
    return everyFrameIsComplete(study.data, uid) ? null : new DecodeError();
  }, [study.data]);

  const { patientId } = medhub;
  if (study.error) return <Refusal error={study.error} patientId={patientId} />;
  if (refusal) return <Refusal error={refusal} patientId={patientId} />;
  if (renderError) return <Refusal error={renderError} patientId={patientId} />;
  // An attachment the server does not list in this entry is not shown: its patient is unverified.
  if (medhub.verification === "missing") {
    return <Refusal error={new StudyNotInEntryError()} patientId={null} />;
  }
  if (!study.data || medhub.verification === "pending") {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: 4 }}>
        <CircularProgress aria-label="Loading" />
      </Box>
    );
  }
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <Box sx={{ alignSelf: "flex-start" }}>
        <BackToEntry patientId={patientId} />
      </Box>
      <Viewport
        bytes={study.data}
        medhub={{
          name: medhub.name,
          loading: medhub.nameLoading,
          unchecked: medhub.verification === "failed",
        }}
        onError={setRenderError}
      />
    </Box>
  );
}

/** The lazy page of the route `entries/:entryId/studies/:attachmentId` (TASK-102). */
export default function ViewerPage() {
  const { entryId = "", attachmentId = "" } = useParams();
  // A new attachment is a new `Study`: the previous viewport, its identity panel and its MedHub
  // patient are unmounted, and Cornerstone is purged, first (SR-017 AC 12).
  return <Study key={`${entryId}/${attachmentId}`} entryId={entryId} attachmentId={attachmentId} />;
}
